// Backstage: an AI analyst for the operator. It reads conversations and metrics, answers in plain
// English, and proposes changes (Q&A, instructions, procedures) that a human reviews, tests and applies.
import * as S from "./store.js";
import * as AI from "./ai/index.js";
import { metrics, gaps, conversationsFor } from "./analytics.js";
import { createSuggestion } from "./quality.js";

function tools(ws, user) {
  const agents = () => S.find("agents", (a) => a.workspaceId === ws.id);
  return [
    { name: "list_agents", description: "List the workspace's agents with ids and knowledge counts.", parameters: { type: "object", properties: {} },
      run: () => agents().map((a) => ({ id: a.id, name: a.name, sources: a.sources.length, procedures: a.procedures.map((p) => p.name), actions: a.actions.filter((x) => x.enabled).map((x) => x.type) })) },
    { name: "get_metrics", description: "Key metrics: volume, AI resolution rate, escalations, CSAT, response times, topics, sentiment, actions used.", parameters: { type: "object", properties: { days: { type: "integer" }, agentId: { type: "string" } } },
      run: ({ days = 30, agentId }) => { const m = metrics(ws.id, { days, agentId }); delete m.byDay; return m; } },
    { name: "search_conversations", description: "Search conversations by text in customer or agent messages. Returns ids, status, first question and a snippet.", parameters: { type: "object", properties: { query: { type: "string" }, status: { type: "string" }, days: { type: "integer" }, limit: { type: "integer" } } },
      run: ({ query = "", status, days = 30, limit = 15 }) => {
        const q = query.toLowerCase();
        return conversationsFor(ws.id, { days }).filter((c) => (!status || c.status === status) && (!q || c.messages.some((m) => m.content?.toLowerCase().includes(q))))
          .slice(0, Math.min(limit, 40)).map((c) => ({ id: c.id, agentId: c.agentId, channel: c.channel, status: c.status, escalated: !!c.handoff, csat: c.csat?.score, topic: c.insights?.topic, first: c.messages.find((m) => m.role === "user")?.content.slice(0, 160), at: c.createdAt }));
      } },
    { name: "read_conversation", description: "Read the full transcript of one conversation, including which tools/actions ran.", parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: ({ id }) => {
        const c = S.one("conversations", (x) => x.id === id && x.workspaceId === ws.id);
        if (!c) return { error: "Not found" };
        return { id: c.id, channel: c.channel, status: c.status, handoff: c.handoff, csat: c.csat, messages: c.messages.map((m) => ({ role: m.role, content: m.content.slice(0, 800), tools: m.trace?.tools?.map((t) => t.tool), sources: m.sources?.map((s) => s.title) })) };
      } },
    { name: "list_knowledge_gaps", description: "Questions the agent couldn't answer from knowledge, rated down, or escalated.", parameters: { type: "object", properties: { agentId: { type: "string" }, days: { type: "integer" } } },
      run: ({ agentId, days = 30 }) => gaps(ws.id, { agentId, days, limit: 40 }) },
    { name: "read_agent_config", description: "Read an agent's instructions, procedures and the titles of its knowledge sources.", parameters: { type: "object", properties: { agentId: { type: "string" } }, required: ["agentId"] },
      run: ({ agentId }) => { const a = agents().find((x) => x.id === agentId); return a ? { instructions: a.instructions, procedures: a.procedures, sources: a.sources.map((s) => s.title).slice(0, 200) } : { error: "Not found" }; } },
    { name: "propose_change", description: "Propose a change for a human to review, test and apply. kind=qa needs payload {question, answer}; kind=instructions needs {instructions} (the full new text); kind=procedure needs {name, trigger, steps}. Never claim a change was applied.",
      parameters: { type: "object", properties: { agentId: { type: "string" }, kind: { type: "string", enum: ["qa", "instructions", "procedure"] }, title: { type: "string" }, rationale: { type: "string", description: "Evidence: which conversations/metrics led to this." }, question: { type: "string" }, answer: { type: "string" }, instructions: { type: "string" }, name: { type: "string" }, trigger: { type: "string" }, steps: { type: "string" } }, required: ["agentId", "kind", "title", "rationale"] },
      run: (a) => {
        if (!agents().some((x) => x.id === a.agentId)) return { error: "Unknown agent" };
        const payload = a.kind === "qa" ? { question: a.question, answer: a.answer } : a.kind === "instructions" ? { instructions: a.instructions } : { name: a.name, trigger: a.trigger, steps: a.steps };
        if (Object.values(payload).some((v) => !v)) return { error: "Missing payload fields for this kind" };
        const s = createSuggestion({ workspaceId: ws.id, agentId: a.agentId, kind: a.kind, title: a.title, rationale: a.rationale, payload, source: "backstage" });
        return { proposed: true, suggestionId: s.id, note: "The operator can test and approve it under Backstage → Suggestions." };
      } },
  ];
}

const SYSTEM = `You are Backstage, an analyst working for the operator of a customer-support AI platform.
- Answer the operator's questions using the tools: real conversations, metrics and knowledge gaps. Don't guess; if data is thin, say so.
- Cite evidence: mention conversation ids and numbers.
- When you see a fixable problem (missing knowledge, unclear instructions, a recurring task that needs a procedure), propose a concrete change with propose_change. You never apply changes yourself.
- Be efficient: usually 2-5 tool calls. Don't re-read the same conversation.
- To propose a change you MUST call propose_change. Never paste a proposal as JSON or prose instead of calling the tool.
- Be concise. Use short paragraphs and bullet lists.`;

export async function chat({ ws, user, messages, onText, onTool }) {
  const ts = tools(ws, user);
  const byName = Object.fromEntries(ts.map((t) => [t.name, t]));
  const r = await AI.run({
    agent: { provider: "auto", effort: "medium" },
    system: SYSTEM + `\nToday is ${new Date().toDateString()}. Workspace: ${ws.name}.`,
    messages, tools: ts.map(({ run, ...t }) => t), maxSteps: 12, onText,
    execute: async ({ name, args }) => { onTool?.(name, args); return byName[name] ? byName[name].run(args || {}) : { error: "unknown tool" }; },
  });
  return r.text;
}

/** Scheduled audit: turn recent knowledge gaps into Q&A suggestions. */
export async function audit(ws) {
  let made = 0;
  for (const a of S.find("agents", (x) => x.workspaceId === ws.id)) {
    const g = gaps(ws.id, { agentId: a.id, days: 7, limit: 20 }).filter((x) => x.reason !== "Escalated");
    if (g.length < 2) continue;
    try {
      const props = await AI.completeJson({
        system: "You improve a support agent's knowledge base. From unanswered customer questions, propose up to 3 Q&A entries worth adding. Only propose when the question is likely to recur. Leave the answer as a clear template with [placeholders] for facts you don't know; never invent policies.",
        prompt: g.map((x) => `- ${x.question}`).join("\n") + '\n\nReturn [{"question": "...", "answer": "...", "rationale": "..."}].',
      });
      for (const p of (Array.isArray(props) ? props : []).slice(0, 3)) {
        if (!p.question || !p.answer) continue;
        createSuggestion({ workspaceId: ws.id, agentId: a.id, kind: "qa", title: `Add Q&A: ${p.question}`, rationale: p.rationale || "Recurring unanswered question", payload: { question: p.question, answer: p.answer }, source: "audit" });
        made++;
      }
    } catch (e) { console.warn("[parley] audit failed:", e.message); }
  }
  ws.lastAuditAt = S.now();
  S.touch();
  return made;
}
