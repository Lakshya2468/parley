// Quality: regression tests, simulated customers, AI judge, suggestions with test-before-apply.
import * as S from "./store.js";
import * as AI from "./ai/index.js";
import { handle } from "./engine.js";
import { newConversation, snapshotAgent } from "./models.js";
import { addSource } from "./knowledge.js";

async function ask(agent, conv, text) {
  let reply = "";
  const ui = [];
  await handle({ agent, conv, text, test: true, emit: (ev, d) => { if (ev === "delta") reply += d.text; if (ev === "ui") ui.push(d.block); } });
  const last = conv.messages.filter((m) => m.role === "assistant").pop();
  return { reply: reply.trim(), ui, tools: last?.trace?.tools || [] };
}

async function judge({ transcript, expected }) {
  try {
    return await AI.completeJson({
      system: "You grade a customer-support AI agent. Decide if the agent's behaviour meets the expectation. Be strict about facts and required actions, lenient about wording.",
      prompt: `Expectation:\n${expected}\n\nTranscript:\n${transcript}\n\nReturn {"pass": true|false, "reason": "one sentence"}.`,
    });
  } catch (e) {
    return { pass: false, reason: `Judge unavailable: ${e.message}` };
  }
}

const fmt = (turns) => turns.map((t) => `${t.role === "user" ? "Customer" : "Agent"}: ${t.text}${t.tools?.length ? `\n  (tools: ${t.tools.map((x) => x.tool).join(", ")})` : ""}`).join("\n");

export async function runTest(agent, test) {
  const conv = newConversation(agent, "test");
  const turns = [];
  if (test.kind === "simulation") {
    let next = test.opening || null;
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

export async function runSuite(agent, { label = "Manual run", testIds, onProgress = () => {} } = {}) {
  const tests = agent.tests.filter((t) => !testIds || testIds.includes(t.id));
  const results = [];
  for (const [i, t] of tests.entries()) {
    onProgress({ done: i, total: tests.length, name: t.name || t.question || t.goal });
    try { results.push(await runTest(agent, t)); }
    catch (e) { results.push({ testId: t.id, name: t.name || t.question || t.goal, pass: false, error: true, reason: `Couldn't run: ${e.message}`, turns: [] }); }
  }
  const run = { id: S.newId("run"), agentId: agent.id, workspaceId: agent.workspaceId, label, at: S.now(), passed: results.filter((r) => r.pass).length, total: results.length, results };
  if (!agent._virtual) { S.insert("testRuns", run); S.cap("testRuns", 500); }
  return run;
}

// ---------- suggestions (from Backstage or scheduled audits) ----------
export function createSuggestion({ workspaceId, agentId, kind, title, rationale, payload, source }) {
  const dup = S.one("suggestions", (s) => s.agentId === agentId && s.status === "pending" && s.title === title);
  if (dup) return dup;
  return S.insert("suggestions", { id: S.newId("sug"), workspaceId, agentId, kind, title: String(title).slice(0, 160), rationale: String(rationale || "").slice(0, 1500), payload, source: source || "backstage", status: "pending", test: null, createdAt: S.now() });
}

function applyTo(agent, s) {
  const p = s.payload || {};
  if (s.kind === "qa") addSource(agent, { type: "qa", title: p.question.slice(0, 140), question: p.question, answer: p.answer, chars: p.question.length + p.answer.length });
  else if (s.kind === "instructions") agent.instructions = p.instructions;
  else if (s.kind === "procedure") {
    const i = agent.procedures.findIndex((x) => x.name === p.name);
    const proc = { id: i >= 0 ? agent.procedures[i].id : S.newId("prc"), name: p.name, trigger: p.trigger, steps: p.steps, enabled: true };
    if (i >= 0) agent.procedures[i] = proc; else agent.procedures.push(proc);
  } else throw new Error(`Unknown suggestion kind ${s.kind}`);
}

export async function testSuggestion(agent, s) {
  const virtual = structuredClone(agent);
  virtual._virtual = true;
  virtual.sources = [...agent.sources];
  applyTo(virtual, s);
  const before = await runSuite(agent, { label: "Before suggestion" });
  const after = await runSuite(virtual, { label: `With suggestion: ${s.title}` });
  s.test = { before: { passed: before.passed, total: before.total }, after: { passed: after.passed, total: after.total }, at: S.now(), results: after.results.map((r) => ({ name: r.name, pass: r.pass, reason: r.reason })) };
  S.touch();
  return s.test;
}

export function applySuggestion(agent, s, userId) {
  snapshotAgent(agent, `Before: ${s.title}`, userId);
  applyTo(agent, s);
  s.status = "applied";
  s.appliedAt = S.now();
  s.appliedBy = userId;
  agent.updatedAt = S.now();
  S.touch();
}
