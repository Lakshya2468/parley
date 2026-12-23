// Provider selection + a common interface over Gemini and Claude.
import { env } from "../env";
import { geminiRun, geminiAvailable, GEMINI_DEFAULT, geminiState, transient as geminiTransient, keyRejected } from "./gemini";
import { claudeRun, claudeAvailable, CLAUDE_DEFAULT, claudeErrorKind, pauseClaude } from "./claude";
import type { ChatMessage, RunOpts, ToolDef, ToolCall } from "./types";

export type { ChatMessage, ToolDef, ToolCall };
// A rejected key pauses Gemini briefly, then it is tried again, so one bad reply can't switch it off until a restart.
const RETRY_MS = 60_000;
const KEY_REJECTED = "Google rejected the Gemini key. Check GEMINI_API_KEY.";
let geminiPausedUntil = 0;
const geminiRejected = () => (geminiPausedUntil > Date.now() ? KEY_REJECTED : null);

export function providers() {
  return {
    gemini: { available: geminiAvailable() && !geminiRejected(), defaultModel: GEMINI_DEFAULT, reason: geminiRejected() },
    claude: { available: claudeAvailable(), defaultModel: CLAUDE_DEFAULT },
  };
}

type AgentLike = { provider?: string; model?: string; effort?: string } | null | undefined;

// Which provider serves an agent (or the workspace default when agent is null).
export function resolveProvider(agent: AgentLike): "gemini" | "claude" | null {
  const p = providers();
  const want = (agent?.provider && agent.provider !== "auto" ? agent.provider : (env("PROVIDER") || "")).toLowerCase();
  if ((want === "gemini" || want === "claude") && p[want].available) return want;
  if (process.env.ANTHROPIC_API_KEY && p.claude.available) return "claude";
  if (p.gemini.available) return "gemini";
  if (p.claude.available) return "claude";
  return null;
}

export function status(agent: AgentLike) {
  const provider = resolveProvider(agent);
  if (!provider) return { live: false, provider: null, model: null, reason: geminiRejected() || "No API key found. Set GEMINI_API_KEY or ANTHROPIC_API_KEY in your environment." };
  const model = provider === "gemini" ? (agent?.model || geminiState.lastModel) : (agent?.model || CLAUDE_DEFAULT);
  return { live: true, provider, model, reason: null };
}

export class AiError extends Error {
  constructor(public kind: "unavailable" | "auth" | "busy" | "error", message: string) { super(message); }
}

/** Full agent loop. Throws AiError with kind: "unavailable" | "auth" | "busy" | "error". */
export async function run({ agent, ...rest }: Omit<RunOpts, "effort" | "model"> & { agent: AgentLike }) {
  const provider = resolveProvider(agent);
  if (!provider) throw new AiError("unavailable", "No AI provider configured");
  const opts: RunOpts = { ...rest, effort: agent?.effort || "low", model: agent?.model || undefined };
  try {
    const r = provider === "gemini" ? await geminiRun(opts) : await claudeRun(opts);
    return { ...r, provider };
  } catch (err: any) {
    if (provider === "gemini") {
      if (keyRejected(err)) {
        geminiPausedUntil = Date.now() + RETRY_MS;
        throw new AiError("auth", KEY_REJECTED);
      }
      // Every model refused: "auth" makes the engine answer from the knowledge base. No pause, so the next message tries again.
      if (err.status === 403) throw new AiError("auth", err.message);
      throw new AiError(geminiTransient(err) ? "busy" : "error", err.message);
    }
    const kind = claudeErrorKind(err);
    if (kind === "auth") pauseClaude(RETRY_MS);
    throw new AiError(kind, err.message);
  }
}

/** One-shot completion (no tools). Returns text. */
export async function complete({ system, prompt, agent = null, effort = "low" }: { system: string; prompt: string; agent?: AgentLike; effort?: string }) {
  const r = await run({ agent: agent ? { ...agent, effort } : { provider: "auto", effort }, system, messages: [{ role: "user", content: prompt }], tools: [] });
  return r.text;
}

/** One-shot completion that must return JSON. */
export async function completeJson<T = any>(opts: { system: string; prompt: string; agent?: AgentLike; effort?: string }): Promise<T> {
  const t = await complete({ ...opts, system: opts.system + "\n\nRespond with a single JSON value only, no prose, no code fences." });
  const m = t.match(/[\[{][\s\S]*[\]}]/);
  if (!m) throw new Error("Model did not return JSON");
  return JSON.parse(m[0]);
}
