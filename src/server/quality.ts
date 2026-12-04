// Quality: regression tests, simulated customers, AI judge, suggestions with test-before-apply.
import { and, desc, eq, notInArray } from "drizzle-orm";
import * as AI from "./ai";
import { handle } from "./engine";
import { newConversation, snapshotAgent } from "./models";
import { addSource } from "./knowledge";
import { db, T, patchAgent, withSources, type Agent, type Suggestion, type TestRun } from "./repo";
import { newId, now, errMsg } from "./util";
import type { AgentTest, TestResult, TestTurn, ToolTrace, SuggestionPayload } from "./types";

async function ask(agent: Agent, conv: ReturnType<typeof newConversation>, text: string) {
  let reply = "";
  await handle({ agent, conv, text, test: true, emit: (ev, d) => { if (ev === "delta") reply += d.text; } });
  const last = conv.messages.filter((m) => m.role === "assistant").pop();
  return { reply: reply.trim(), tools: (last?.trace?.tools || []) as ToolTrace[] };
}

async function judge({ transcript, expected }: { transcript: string; expected: string }) {
  try {
    return await AI.completeJson<{ pass: boolean; reason: string }>({
      system: "You grade a customer-support AI agent. Decide if the agent's behaviour meets the expectation. Be strict about facts and required actions, lenient about wording.",
      prompt: `Expectation:\n${expected}\n\nTranscript:\n${transcript}\n\nReturn {"pass": true|false, "reason": "one sentence"}.`,
    });
  } catch (e) {
    return { pass: false, reason: `Judge unavailable: ${errMsg(e)}` };
  }
}

const fmt = (turns: TestTurn[]) => turns.map((t) => `${t.role === "user" ? "Customer" : "Agent"}: ${t.text}${t.tools?.length ? `\n  (tools: ${t.tools.map((x) => x.tool).join(", ")})` : ""}`).join("\n");

export async function runTest(agent: Agent, test: AgentTest): Promise<TestResult> {
  const conv = { ...newConversation(agent, "test"), ephemeral: true };
  const turns: TestTurn[] = [];
  if (test.kind === "simulation") {
    let next: string | null = test.opening || null;
    for (let i = 0; i < (test.maxTurns || 4); i++) {
      if (!next) {
        next = (await AI.complete({
          system: `You are role-playing a customer talking to a company's support chat. Persona: ${test.persona || "a typical customer"}. Your goal: ${test.goal}. Write ONLY the customer's next message (1-2 sentences). If your goal is achieved or clearly impossible, reply exactly DONE.`,
          prompt: turns.length ? fmt(turns) : "(Start the conversation.)",
        })).trim();
      }
      if (/^DONE\b/i.test(next)) break;
      turns.push({ role: "user", text: next });
      const r = await ask(agent, conv, next);
      turns.push({ role: "agent", text: r.reply, tools: r.tools });
      next = null;
    }
  } else {
    turns.push({ role: "user", text: test.question });
    const r = await ask(agent, conv, test.question);
    turns.push({ role: "agent", text: r.reply, tools: r.tools });
  }
  const transcript = fmt(turns);
  const verdict = test.expected ? await judge({ transcript, expected: test.expected }) : { pass: true, reason: "No expectation set" };
  return { testId: test.id, name: test.name || test.question || test.goal, pass: !!verdict.pass, reason: verdict.reason, turns };
}

export async function runSuite(agent: Agent, { label = "Manual run", testIds, onProgress = async () => {} }: { label?: string; testIds?: string[]; onProgress?: (p: { done: number; total: number; name: string }) => Promise<void> | void } = {}): Promise<TestRun> {
  const tests = agent.tests.filter((t) => !testIds || testIds.includes(t.id));
  const results: TestResult[] = [];
  for (const [i, t] of tests.entries()) {
    await onProgress({ done: i, total: tests.length, name: t.name || t.question || t.goal });
    try { results.push(await runTest(agent, t)); }
    catch (e) { results.push({ testId: t.id, name: t.name || t.question || t.goal, pass: false, error: true, reason: `Couldn't run: ${errMsg(e)}`, turns: [] }); }
  }
  const run: TestRun = { id: newId("run"), agentId: agent.id, workspaceId: agent.workspaceId, label: String(label).slice(0, 200), at: now(), passed: results.filter((r) => r.pass).length, total: results.length, results };
  if (!agent._virtual) {
    await db().insert(T.testRuns).values(run);
    const keep = (await db().select({ id: T.testRuns.id }).from(T.testRuns).where(eq(T.testRuns.agentId, agent.id)).orderBy(desc(T.testRuns.at)).limit(50)).map((r) => r.id);
    if (keep.length >= 50) await db().delete(T.testRuns).where(and(eq(T.testRuns.agentId, agent.id), notInArray(T.testRuns.id, keep)));
  }
  return run;
}

// ---------- suggestions (from Backstage or scheduled audits) ----------
export async function createSuggestion({ workspaceId, agentId, kind, title, rationale, payload, source }: { workspaceId: string; agentId: string; kind: string; title: string; rationale?: string; payload: SuggestionPayload; source?: string }) {
  const t = String(title).slice(0, 160);
  const [dup] = await db().select().from(T.suggestions).where(and(eq(T.suggestions.agentId, agentId), eq(T.suggestions.status, "pending"), eq(T.suggestions.title, t)));
  if (dup) return dup;
  const s: Suggestion = { id: newId("sug"), workspaceId, agentId, kind, title: t, rationale: String(rationale || "").slice(0, 1500), payload, source: source || "backstage", status: "pending", test: null, appliedAt: null, appliedBy: null, rejectedAt: null, createdAt: now() };
  await db().insert(T.suggestions).values(s);
  return s;
}

async function applyTo(agent: Agent, s: Suggestion) {
  const p = s.payload || {};
  if (s.kind === "qa") await addSource(agent, { type: "qa", title: String(p.question).slice(0, 140), question: p.question!, answer: p.answer! });
  else if (s.kind === "instructions") await patchAgent(agent, { instructions: p.instructions! });
  else if (s.kind === "procedure") {
    const procs = [...agent.procedures];
    const i = procs.findIndex((x) => x.name === p.name);
    const proc = { id: i >= 0 ? procs[i].id : newId("prc"), name: p.name!, trigger: p.trigger!, steps: p.steps!, enabled: true };
    if (i >= 0) procs[i] = proc; else procs.push(proc);
    await patchAgent(agent, { procedures: procs });
  } else throw new Error(`Unknown suggestion kind ${s.kind}`);
}

export async function testSuggestion(agent: Agent, s: Suggestion) {
  await withSources(agent);
  const virtual: Agent = { ...structuredClone({ ...agent, sources: undefined }), sources: [...agent.sources!], _virtual: true };
  await applyTo(virtual, s);
  const before = await runSuite(agent, { label: "Before suggestion" });
  const after = await runSuite(virtual, { label: `With suggestion: ${s.title}` });
  const test = { before: { passed: before.passed, total: before.total }, after: { passed: after.passed, total: after.total }, at: now(), results: after.results.map((r) => ({ name: r.name, pass: r.pass, reason: r.reason })) };
  s.test = test;
  await db().update(T.suggestions).set({ test }).where(eq(T.suggestions.id, s.id));
  return test;
}

export async function applySuggestion(agent: Agent, s: Suggestion, userId: string) {
  await snapshotAgent(agent, `Before: ${s.title}`, userId);
  await applyTo(agent, s);
  await patchAgent(agent, { updatedAt: now() });
  Object.assign(s, { status: "applied", appliedAt: now(), appliedBy: userId });
  await db().update(T.suggestions).set({ status: s.status, appliedAt: s.appliedAt, appliedBy: s.appliedBy }).where(eq(T.suggestions.id, s.id));
}
