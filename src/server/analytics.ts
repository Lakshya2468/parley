// Analytics: volumes, resolution, CSAT, response times, topics and sentiment.
import { and, eq, gte, ne, desc, count } from "drizzle-orm";
import * as AI from "./ai";
import { db, T, messagesFor, patchConv, type Conversation } from "./repo";
import { now, errMsg } from "./util";

const DAY = 864e5;
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const MAX_CONVS = 5000;

export async function conversationsFor(workspaceId: string, { agentId, days = 30, includeTests = false, withMessages = true }: { agentId?: string; days?: number; includeTests?: boolean; withMessages?: boolean } = {}): Promise<Conversation[]> {
  const since = new Date(Date.now() - days * DAY).toISOString();
  const rows = await db().select().from(T.conversations).where(and(
    eq(T.conversations.workspaceId, workspaceId),
    agentId ? eq(T.conversations.agentId, agentId) : undefined,
    gte(T.conversations.createdAt, since),
    eq(T.conversations.hasUserMessage, true),
    includeTests ? undefined : ne(T.conversations.channel, "playground"),
    ne(T.conversations.channel, "test"),
  )).orderBy(desc(T.conversations.createdAt)).limit(MAX_CONVS);
  const msgs = withMessages ? await messagesFor(rows.map((r) => r.id)) : new Map();
  return rows.map((r) => ({ ...r, messages: msgs.get(r.id) || [] }));
}

export async function metrics(workspaceId: string, { agentId, days = 30 }: { agentId?: string; days?: number } = {}) {
  const convs = await conversationsFor(workspaceId, { agentId, days });
  const msgs = convs.flatMap((c) => c.messages);
  const answers = msgs.filter((m) => m.role === "assistant");
  const escalated = convs.filter((c) => c.handoff);
  const resolvedByAi = convs.filter((c) => !c.handoff);
  const csat = convs.filter((c) => c.csat).map((c) => c.csat!.score);
  const mins = (a: string, b: string) => (new Date(a).getTime() - new Date(b).getTime()) / 60000;
  const frt = escalated.filter((c) => c.firstResponseAt).map((c) => mins(c.firstResponseAt!, c.handoff!.at));
  const ttr = escalated.filter((c) => c.resolvedAt).map((c) => mins(c.resolvedAt!, c.handoff!.at));
  const latency = answers.map((m) => m.trace?.ms).filter((x): x is number => !!x);
  const span = Math.min(days, 60);
  const byDay = [...Array(span)].map((_, i) => {
    const d = new Date(Date.now() - (span - 1 - i) * DAY).toISOString().slice(0, 10);
    const dayConvs = convs.filter((c) => c.createdAt.slice(0, 10) === d);
    return { day: d, conversations: dayConvs.length, escalated: dayConvs.filter((c) => c.handoff).length };
  });
  const tally = <X,>(arr: X[], key: (x: X) => string) => arr.reduce<Record<string, number>>((o, x) => ((o[key(x)] = (o[key(x)] || 0) + 1), o), {});
  const tools = answers.flatMap((m) => m.trace?.tools || []).filter((t) => t.tool !== "show_ui");
  const topics = tally(convs.filter((c) => c.insights?.topic), (c) => c.insights!.topic);
  const sentiment = tally(convs.filter((c) => c.insights?.sentiment), (c) => c.insights!.sentiment);
  const [{ n: leads }] = await db().select({ n: count() }).from(T.leads).where(and(eq(T.leads.workspaceId, workspaceId), agentId ? eq(T.leads.agentId, agentId) : undefined, gte(T.leads.createdAt, new Date(Date.now() - days * DAY).toISOString())));
  return {
    days, conversations: convs.length, messages: msgs.filter((m) => m.role === "user").length,
    aiResolutionRate: convs.length ? resolvedByAi.length / convs.length : null,
    escalated: escalated.length, open: convs.filter((c) => c.status === "open" || c.status === "pending").length,
    csat: { average: avg(csat), count: csat.length, distribution: [1, 2, 3, 4, 5].map((s) => csat.filter((x) => x === s).length) },
    thumbs: { up: answers.filter((m) => m.rating === "up").length, down: answers.filter((m) => m.rating === "down").length },
    firstResponseMinutes: avg(frt), resolutionMinutes: avg(ttr), aiLatencyMs: avg(latency),
    unanswered: convs.reduce((n, c) => n + c.messages.filter((m, i) => {
      const q = c.messages[i - 1];
      return m.role === "assistant" && !m.sources?.length && !m.trace?.tools?.length && m.trace?.provider !== undefined && q?.role === "user" && !isSmallTalk(q.content);
    }).length, 0),
    leads: Number(leads), byDay: byDay as typeof byDay | undefined, byChannel: tally(convs, (c) => c.channel), actions: tally(tools, (t) => t.tool),
    topics, sentiment, classified: convs.filter((c) => c.insights).length,
  };
}

const SMALL_TALK = /^(hi|hey|hello|yo|thanks|thank you|ok|okay|bye|good (morning|afternoon|evening))[\s!.?]*(there)?[\s!.?]*$/i;
const isSmallTalk = (t: string) => SMALL_TALK.test(String(t).trim()) || String(t).trim().length < 4 || (/\b(thanks|thank you|thx|cheers)\b/i.test(t) && t.length < 40 && !t.includes("?")) || (t.length < 40 && /^(?:that['’]?s |that is |this is )?(?:really |very |so )?(?:helpful|great|perfect|amazing|awesome|brilliant|lovely|got it|sounds good)\b[^?]*$/i.test(t.trim()))
  || /^\S+@\S+$/.test(t.trim()) || /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? [^?]*\d{1,2}:\d{2}[^?]*$/i.test(t.trim()) // an answer to a form or a picked time
  || /^\[(Form submitted|Customer pressed)/.test(t);

export async function gaps(workspaceId: string, { agentId, days = 30, limit = 30 }: { agentId?: string; days?: number; limit?: number } = {}) {
  const out: { conversationId: string; agentId: string; question: string; answer: string; reason: string; at: string }[] = [];
  for (const c of await conversationsFor(workspaceId, { agentId, days })) {
    c.messages.forEach((m, i) => {
      if (m.role !== "assistant") return;
      const q = c.messages.slice(0, i).reverse().find((x) => x.role === "user");
      if (!q || isSmallTalk(q.content)) return;
      const reason = m.rating === "down" ? "Rated not helpful" : !m.sources?.length ? "No matching knowledge" : c.handoff && i === c.messages.length - 1 ? "Escalated" : null;
      if (reason) out.push({ conversationId: c.id, agentId: c.agentId, question: q.content.slice(0, 300), answer: m.content.slice(0, 300), reason, at: m.at });
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** Classify topic + sentiment for conversations that don't have it yet (batches of 10). */
export async function classify(workspaceId: string, { agentId, max = 40 }: { agentId?: string; max?: number } = {}) {
  const todo = (await conversationsFor(workspaceId, { agentId, days: 90 })).filter((c) => !c.insights).slice(0, max);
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
        if (c) {
          await patchConv(c, { insights: { topic: String(r.topic || "other").toLowerCase().slice(0, 40), sentiment: ["positive", "neutral", "negative"].includes(r.sentiment) ? r.sentiment : "neutral", at: now() } });
          done++;
        }
      }
    } catch (e) {
      console.warn("[beyond] classify failed:", errMsg(e));
      break;
    }
  }
  return { classified: done, remaining: Math.max(0, todo.length - done) };
}
