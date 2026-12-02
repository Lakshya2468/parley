// Claude agent loop: streaming manual tool loop on the Messages API.
import Anthropic from "@anthropic-ai/sdk";

export const CLAUDE_DEFAULT = process.env.PARLEY_MODEL || "claude-opus-5-5";

let client = null;
let unavailable = null;
try { client = new Anthropic(); } catch { unavailable = "no credentials"; }

// Check credentials once at startup (listing models costs no tokens).
export const claudeReady = client
  ? client.models.list({ limit: 1 }).then(() => {}, (err) => { if (!(err instanceof Anthropic.APIConnectionError)) unavailable = err.message; })
  : Promise.resolve();
export const claudeAvailable = () => !!client && !unavailable;
export const markClaudeUnavailable = (why) => (unavailable = why);

// Minimal JSON-schema check for tool inputs (eager input streaming means the API doesn't validate).
function validate(schema, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return "input must be an object";
  for (const k of schema.required || []) if (args[k] === undefined || args[k] === null || args[k] === "") return `missing "${k}"`;
  for (const [k, v] of Object.entries(args)) {
    const t = schema.properties?.[k]?.type;
    if (!t) continue;
    const ok = t === "array" ? Array.isArray(v) : t === "integer" ? Number.isInteger(v) : t === "number" ? typeof v === "number" : typeof v === t;
    if (!ok) return `"${k}" should be ${t}`;
  }
  return null;
}

export async function claudeRun({ system, messages, tools = [], effort = "low", model, onText = () => {}, execute, maxSteps = 6 }) {
  const msgs = messages.map((m) => ({ role: m.role, content: m.content }));
  const toolDefs = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters, eager_input_streaming: true }));
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  const useModel = model || CLAUDE_DEFAULT;
  let all = "";

  for (let step = 0; step <= maxSteps + 1; step++) {
    const final = step === maxSteps + 1; // tool budget spent: one last turn to answer
    const stream = client.beta.messages.stream({
      model: useModel,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // if a safety classifier declines, the API retries on a suitable model
      output_config: { effort },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: msgs,
      ...(toolDefs.length ? { tools: toolDefs, ...(final ? { tool_choice: { type: "none" } } : {}) } : {}),
    });
    stream.on("text", (d) => { all += d; onText(d); });
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") {
      if (!all) { const t = "Sorry, I can't help with that one. Is there something else I can do for you?"; onText(t); all = t; }
      break;
    }
    const uses = message.content.filter((b) => b.type === "tool_use");
    if (!uses.length || !execute || final) break;
    if (message.stop_reason === "max_tokens") break; // never run a truncated tool call

    msgs.push({ role: "assistant", content: message.content });
    const results = [];
    for (const u of uses) {
      if (step === maxSteps) { results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: "Tool budget used up. Write your final answer now using what you already found." }); continue; }
      const problem = byName[u.name] ? validate(byName[u.name].parameters, u.input) : "unknown tool";
      if (problem) { results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: `Invalid input: ${problem}` }); continue; }
      try {
        const r = await execute({ id: u.id, name: u.name, args: u.input });
        results.push({ type: "tool_result", tool_use_id: u.id, content: typeof r === "string" ? r : JSON.stringify(r) });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: e.message });
      }
    }
    msgs.push({ role: "user", content: results });
    if (all && !/\s$/.test(all)) { onText("\n\n"); all += "\n\n"; }
  }
  return { text: all.trim(), model: useModel };
}

export function claudeErrorKind(err) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return "auth";
  if (err instanceof Anthropic.RateLimitError) return "busy";
  if (err instanceof Anthropic.APIError || err instanceof Anthropic.APIConnectionError) return (err.status >= 500 || !err.status) ? "busy" : "error";
  if (/authentication method|api key|credentials/i.test(String(err?.message))) return "auth";
  return "error";
}
