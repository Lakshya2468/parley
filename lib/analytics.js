// Analytics: volumes, resolution, CSAT, response times, topics and sentiment.
import * as S from "./store.js";
import * as AI from "./ai/index.js";

const DAY = 864e5;
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

export function conversationsFor(workspaceId, { agentId, days = 30, includeTests = false } = {}) {
  const since = Date.now() - days * DAY;
  return S.find("conversations", (c) => c.workspaceId === workspaceId && (!agentId || c.agentId === agentId) && new Date(c.createdAt) >= since && c.messages.some((m) => m.role === "user") && (includeTests || c.channel !== "playground"));
}

export function metrics(workspaceId, { agentId, days = 30 } = {}) {
  const convs = conversationsFor(workspaceId, { agentId, days });
  const msgs = convs.flatMap((c) => c.messages);
  const answers = msgs.filter((m) => m.role === "assistant");
  const escalated = convs.filter((c) => c.handoff);
  const resolvedByAi = convs.filter((c) => !c.handoff);
  const csat = convs.filter((c) => c.csat).map((c) => c.csat.score);
  const frt = escalated.filter((c) => c.firstResponseAt).map((c) => (new Date(c.firstResponseAt) - new Date(c.handoff.at)) / 60000);
  const ttr = escalated.filter((c) => c.resolvedAt).map((c) => (new Date(c.resolvedAt) - new Date(c.handoff.at)) / 60000);
  const latency = answers.map((m) => m.trace?.ms).filter(Boolean);
  const byDay = [...Array(Math.min(days, 60))].map((_, i) => {
    const d = new Date(Date.now() - (Math.min(days, 60) - 1 - i) * DAY).toISOString().slice(0, 10);
    const dayConvs = convs.filter((c) => c.createdAt.slice(0, 10) === d);
    return { day: d, conversations: dayConvs.length, escalated: dayConvs.filter((c) => c.handoff).length };
  });
  const count = (arr, key) => arr.reduce((o, x) => ((o[key(x)] = (o[key(x)] || 0) + 1), o), {});
  const tools = answers.flatMap((m) => m.trace?.tools || []).filter((t) => t.tool !== "show_ui");
  const topics = count(convs.filter((c) => c.insights?.topic), (c) => c.insights.topic);
  const sentiment = count(convs.filter((c) => c.insights?.sentiment), (c) => c.insights.sentiment);
  const leads = S.find("leads", (l) => l.workspaceId === workspaceId && (!agentId || l.agentId === agentId) && new Date(l.createdAt) >= Date.now() - days * DAY).length;
  return {
    days, conversations: convs.length, messages: msgs.filter((m) => m.role === "user").length,
    aiResolutionRate: convs.length ? resolvedByAi.length / convs.length : null,
    escalated: escalated.length, open: convs.filter((c) => c.status === "open" || c.status === "pending").length,
    csat: { average: avg(csat), count: csat.length, distribution: [1, 2, 3, 4, 5].map((s) => csat.filter((x) => x === s).length) },
    thumbs: { up: answers.filter((m) => m.rating === "up").length, down: answers.filter((m) => m.rating === "down").length },
    firstResponseMinutes: avg(frt), resolutionMinutes: avg(ttr), aiLatencyMs: avg(latency),
    unanswered: answers.filter((m) => !m.sources?.length && m.trace?.provider !== undefined).length,
    leads, byDay, byChannel: count(convs, (c) => c.channel), actions: count(tools, (t) => t.tool),
    topics, sentiment, classified: convs.filter((c) => c.insights).length,
  };
}

const SMALL_TALK = /^(hi|hey|hello|yo|thanks|thank you|ok|okay|bye|good (morning|afternoon|evening))[\s!.?]*(there)?[\s!.?]*$/i;
const isSmallTalk = (t) => SMALL_TALK.test(String(t).trim()) || String(t).trim().length < 4 || /^\[(Form submitted|Customer pressed)/.test(t);

export function gaps(workspaceId, { agentId, days = 30, limit = 30 } = {}) {
  const out = [];
  for (const c of conversationsFor(workspaceId, { agentId, days })) {
    c.messages.forEach((m, i) => {
      if (m.role !== "assistant") return;
      const q = c.messages.slice(0, i).reverse().find((x) => x.role === "user");
      if (!q || isSmallTalk(q.content)) return;
      const reason = m.rating === "down" ? "Rated not helpful" : !m.sources?.length ? "No matching knowledge" : c.handoff && c.messages.indexOf(m) === c.messages.length - 1 ? "Escalated" : null;
      if (reason) out.push({ conversationId: c.id, agentId: c.agentId, question: q.content.slice(0, 300), answer: m.content.slice(0, 300), reason, at: m.at });
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** Classify topic + sentiment for conversations that don't have it yet (batches of 10). */
export async function classify(workspaceId, { agentId, max = 40 } = {}) {
  const todo = conversationsFor(workspaceId, { agentId, days: 90 }).filter((c) => !c.insights).slice(0, max);
  let done = 0;
  for (let i = 0; i < todo.length; i += 10) {
    const batch = todo.slice(i, i + 10);
    const items = batch.map((c, j) => `#${j}: ${c.messages.filter((m) => m.role === "user").map((m) => m.content).join(" | ").slice(0, 600)}`).join("\n");
    try {
      const res = await AI.completeJson({
        system: "You label customer-support conversations. Topic: a 1-3 word lowercase category such as 'billing', 'shipping', 'returns', 'account access', 'product question', 'pricing', 'bug report', 'other'. Reuse the same labels across items. Sentiment: positive, neutral or negative.",
        prompt: `Label each conversation (customer messages shown).\n${items}\n\nReturn [{"i": 0, "topic": "...", "sentiment": "..."}, ...].`,
      });
      for (const r of Array.isArray(res) ? res : []) {
        const c = batch[r.i];
        if (c) { c.insights = { topic: String(r.topic || "other").toLowerCase().slice(0, 40), sentiment: ["positive", "neutral", "negative"].includes(r.sentiment) ? r.sentiment : "neutral", at: S.now() }; done++; }
      }
      S.touch();
    } catch (e) {
      console.warn("[parley] classify failed:", e.message);
      break;
    }
  }
  return { classified: done, remaining: Math.max(0, todo.length - done) };
}
