// Gemini agent loop on Google's Interactions API: streaming text + function calling.
import { GoogleGenAI } from "@google/genai";
import type { RunOpts, RunResult } from "./types";

// gemini-4-hydrogen: newest general model on the free tier. Falls back when busy.
export const GEMINI_DEFAULT = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const FALLBACKS = (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.5-flash-lite").split(",").map((s) => s.trim()).filter(Boolean);
const FIRST_OUTPUT_MS = Number(process.env.GEMINI_FIRST_TEXT_MS || 5000);
const COOLDOWN_MS = 60_000, MAX_COOLDOWN_MS = 15 * 60_000;
const failures = new Map<string, number>(); // in a row, per model
const cooldown = new Map<string, number>();
const noThinking = new Set<string>();

export const geminiAvailable = () => !!process.env.GEMINI_API_KEY;
export const geminiState = { lastModel: GEMINI_DEFAULT };

let ai: GoogleGenAI | null = null;
const client = () => (ai ||= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { retryOptions: { attempts: 1 } } as any }));

export class ProviderError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

type Step = Record<string, any>;
const toSteps = (messages: RunOpts["messages"]): Step[] => messages.map((m) =>
  m.role === "user"
    ? { type: "user_input", content: [{ type: "text", text: m.content }] }
    : { type: "model_output", content: [{ type: "text", text: m.content }] });

export async function geminiRun({ system, messages, tools = [], effort = "low", model, onText = () => {}, execute, maxSteps = 6 }: RunOpts): Promise<RunResult> {
  const input = toSteps(messages);
  const fnTools = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters }));

  // Pick a model for the first turn, falling back if the preferred one is busy.
  const preferred = model || GEMINI_DEFAULT;
  const chain = [...new Set([preferred, ...FALLBACKS])];
  let candidates = chain.filter((m) => (cooldown.get(m) || 0) <= Date.now());
  if (!candidates.length) candidates = chain.slice(-1);

  let chosen: string | null = null, first: { steps: Step[]; text: string } | null = null, lastErr: unknown = null;
  for (const [i, m] of candidates.entries()) {
    let started = false;
    const isLast = i === candidates.length - 1; // nothing left to fall back to: wait longer
    try {
      first = await turn({ model: m, input, system, fnTools, effort, onText, onStart: () => (started = true), deadline: Date.now() + (isLast ? 25000 : FIRST_OUTPUT_MS) });
      chosen = m;
      failures.delete(m);
      break;
    } catch (err: any) {
      lastErr = err;
      if (started || !(transient(err) || modelDenied(err))) throw err;
      // Each failure in a row doubles the wait, so customers don't keep paying for a model that stays slow.
      const n = failures.get(m) || 0;
      failures.set(m, n + 1);
      cooldown.set(m, Date.now() + Math.min(COOLDOWN_MS * 2 ** n, MAX_COOLDOWN_MS));
      console.warn(`[beyond] ${m} unavailable (${err.status || "timeout"}): ${err.message}. Trying next model.`);
    }
  }
  if (!chosen || !first) throw lastErr;
  geminiState.lastModel = chosen;

  let { steps, text } = first;
  let all = text;
  for (let i = 0; i <= maxSteps; i++) {
    const calls = steps.filter((s) => s.type === "function_call");
    if (!calls.length || !execute) break;
    const last = i === maxSteps;
    input.push(...steps);
    for (const c of calls) {
      let result: unknown, isError = false;
      if (last) { result = { error: "Tool budget used up." }; isError = true; }
      else {
        try { result = await execute({ id: c.id, name: c.name, args: c.arguments || {} }); }
        catch (e: any) { result = { error: e.message }; isError = true; }
      }
      input.push({ type: "function_result", call_id: c.id, name: c.name, result: typeof result === "string" ? result : JSON.stringify(result), ...(isError ? { is_error: true } : {}) });
    }
    if (last) input.push({ type: "user_input", content: [{ type: "text", text: "(System: no more tool calls are available. Write your final answer now using what you already found.)" }] });
    if (all && !/\s$/.test(all)) { onText("\n\n"); all += "\n\n"; }
    ({ steps, text } = await turn({ model: chosen, input, system, fnTools: last ? [] : fnTools, effort, onText, deadline: Date.now() + 45000 }));
    all += text;
  }
  return { text: all.trim(), model: chosen };
}

type TurnOpts = { model: string; input: Step[]; system: string; fnTools: Step[]; effort: string; onText: (d: string) => void; onStart?: () => void; deadline: number };
async function turn(o: TurnOpts): Promise<{ steps: Step[]; text: string }> {
  const { model, input, system, fnTools, effort, onText, onStart = () => {}, deadline } = o;
  const req: Record<string, any> = { model, input, system_instruction: system, store: false, stream: true, generation_config: { max_output_tokens: 2048 } };
  if (fnTools.length) req.tools = fnTools;
  if (!noThinking.has(model)) req.generation_config.thinking_level = effort || "low";

  let stream: any;
  try { stream = await withTimeout((client() as any).interactions.create(req), deadline); }
  catch (err) {
    const e = wrap(err);
    if (e.status === 400 && /thinking/i.test(e.message) && !noThinking.has(model)) {
      noThinking.add(model);
      return turn(o);
    }
    throw e;
  }

  const it = stream[Symbol.asyncIterator]();
  const steps: Step[] = [];
  let text = "", started = false;
  try {
    for (;;) {
      const { value: ev, done } = await (started ? it.next() : withTimeout(it.next(), deadline));
      if (done) break;
      if (ev.event_type === "step.start") {
        steps[ev.index] = structuredClone(ev.step);
        if (ev.step.type === "function_call" && !started) { started = true; onStart(); }
      } else if (ev.event_type === "step.delta") {
        const st = (steps[ev.index] ||= { type: "model_output" });
        const d = ev.delta;
        if (d.type === "text") {
          if (!started) { started = true; onStart(); }
          text += d.text;
          st.content = [{ type: "text", text: (st.content?.[0]?.text || "") + d.text }];
          onText(d.text);
        } else if (d.type === "arguments_delta") st._args = (st._args || "") + (d.arguments || "");
        else if (d.signature) st.signature = (st.signature || "") + d.signature;
      } else if (ev.event_type === "error") {
        throw new ProviderError(ev.error?.message || "Gemini stream error", Number(ev.error?.code) || 503);
      }
    }
  } catch (err) {
    it.return?.().catch(() => {});
    throw err instanceof ProviderError ? err : wrap(err);
  }
  for (const st of steps) {
    if (st?._args !== undefined) {
      try { st.arguments = JSON.parse(st._args || "{}"); } catch { st.arguments = {}; }
      delete st._args;
    }
  }
  return { steps: steps.filter(Boolean), text };
}

function withTimeout<T>(promise: Promise<T>, deadline: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new ProviderError("No reply in time", 504)), Math.max(0, deadline - Date.now())); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}
export const transient = (e: any) => [429, 500, 502, 503, 504].includes(e?.status) || /high demand|overloaded|unavailable/i.test(e?.message || "");

/** The key itself is bad, so no model will work. */
export const keyRejected = (e: any) => e?.status === 401 || /api.key.(not valid|invalid|expired)|api_key_invalid|reported as leaked/i.test(e?.message || "");
/** Only this model is off limits (no access, or it doesn't exist): another one may still answer. */
const modelDenied = (e: any) => [403, 404].includes(e?.status) && !keyRejected(e);

function wrap(err: any) {
  const status = Number(err?.status ?? err?.statusCode) || 0;
  let message = err?.message || String(err);
  try {
    const body = typeof err?.body === "string" ? JSON.parse(err.body) : err?.body;
    const first = Array.isArray(body) ? body[0] : body;
    if (first?.error?.message) message = first.error.message;
  } catch {}
  return new ProviderError(message, status);
}
