// Provider selection + a common interface over Gemini and Claude.
import { geminiRun, geminiAvailable, GEMINI_DEFAULT, lastGeminiModel, transient as geminiTransient } from "./gemini.js";
import { claudeRun, claudeAvailable, claudeReady, CLAUDE_DEFAULT, claudeErrorKind, markClaudeUnavailable } from "./claude.js";

export const ready = claudeReady;
let geminiRejected = null;

export function providers() {
  return {
    gemini: { available: geminiAvailable() && !geminiRejected, defaultModel: GEMINI_DEFAULT, reason: geminiRejected },
    claude: { available: claudeAvailable(), defaultModel: CLAUDE_DEFAULT },
  };
}

// Which provider serves an agent (or the workspace default when agent is null).
export function resolveProvider(agent) {
  const p = providers();
  const want = agent?.provider && agent.provider !== "auto" ? agent.provider : (process.env.PARLEY_PROVIDER || "").toLowerCase();
  if (want && p[want]?.available) return want;
  if (process.env.ANTHROPIC_API_KEY && p.claude.available) return "claude";
  if (p.gemini.available) return "gemini";
  if (p.claude.available) return "claude";
  return null;
}

export function status(agent) {
  const provider = resolveProvider(agent);
  if (!provider) return { live: false, provider: null, model: null, reason: geminiRejected || "No API key found. Set GEMINI_API_KEY or ANTHROPIC_API_KEY in parley/.env and restart." };
  const model = provider === "gemini" ? (agent?.model || lastGeminiModel) : (agent?.model || CLAUDE_DEFAULT);
  return { live: true, provider, model, reason: null };
}

/** Full agent loop. Throws AiError with kind: "unavailable" | "auth" | "busy" | "error". */
export async function run({ agent, system, messages, tools, onText, execute, maxSteps }) {
  const provider = resolveProvider(agent);
  if (!provider) throw new AiError("unavailable", "No AI provider configured");
  const opts = { system, messages, tools, effort: agent?.effort || "low", model: agent?.model || undefined, onText, execute, maxSteps };
  try {
    const r = provider === "gemini" ? await geminiRun(opts) : await claudeRun(opts);
    return { ...r, provider };
  } catch (err) {
    if (provider === "gemini") {
      if ([401, 403].includes(err.status) || /api key not valid|api_key_invalid/i.test(err.message)) {
        geminiRejected = "Google rejected the Gemini key. Check GEMINI_API_KEY and restart.";
        throw new AiError("auth", geminiRejected);
      }
      throw new AiError(geminiTransient(err) ? "busy" : "error", err.message);
    }
    const kind = claudeErrorKind(err);
    if (kind === "auth") markClaudeUnavailable(err.message);
    throw new AiError(kind, err.message);
  }
}

export class AiError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

/** One-shot completion (no tools). Returns text. */
export async function complete({ system, prompt, agent = null, effort = "low" }) {
  const r = await run({ agent: agent ? { ...agent, effort } : { provider: "auto", effort }, system, messages: [{ role: "user", content: prompt }], tools: [] });
  return r.text;
}

/** One-shot completion that must return JSON. */
export async function completeJson({ system, prompt, agent = null, effort = "low" }) {
  const t = await complete({ system: system + "\n\nRespond with a single JSON value only, no prose, no code fences.", prompt, agent, effort });
  const m = t.match(/[\[{][\s\S]*[\]}]/);
  if (!m) throw new Error("Model did not return JSON");
  return JSON.parse(m[0]);
}
