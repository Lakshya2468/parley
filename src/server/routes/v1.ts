// REST API v1 (Authorization: Bearer prl_…). Documented in the dashboard under Settings → API.
import { and, desc, eq, gt, ne, type SQL } from "drizzle-orm";
import { json, fail, sse, type Router, type Ctx } from "../http";
import { rateLimit } from "../limits";
import { handle, reply, startConversation } from "../engine";
import { summary, publicMessage, staffReply, setStatus, handBackToAi } from "../helpdesk";
import { metrics } from "../analytics";
import { addSource, fetchPage } from "../knowledge";
import { audit, sampleLocked, SAMPLE_LOCKED } from "../platform";
import { placeCall } from "../channels/twilio";
import { listPromises } from "../promises";
import { db, T, getAgent, getConv, patchConv, bumpKnowledge, leadsOf, type Workspace, type ApiKey, type Conversation } from "../repo";
import { now, errMsg } from "../util";

type KeyCtx = Ctx & { apiKey: ApiKey; workspace: Workspace };
function need(ctx: Ctx): asserts ctx is KeyCtx {
  if (!ctx.apiKey) fail(401, "Missing or invalid API key. Send Authorization: Bearer prl_…");
  if (!ctx.workspace) fail(401, "API key's workspace no longer exists");
}
async function limited(ctx: KeyCtx) {
  if (!(await rateLimit(`api:${ctx.apiKey.id}`, 120))) fail(429, "Rate limit: 120 requests/minute per key.");
}
async function agentOf(ctx: KeyCtx, id: unknown) {
  const a = await getAgent(typeof id === "string" ? id : null);
  if (!a || a.workspaceId !== ctx.workspace.id) fail(404, "Agent not found");
  return a;
}
async function convOf(ctx: KeyCtx, id: unknown, messages = true) {
  const c = await getConv(typeof id === "string" ? id : null, { messages });
  if (!c || c.workspaceId !== ctx.workspace.id) fail(404, "Conversation not found");
  return c;
}
const STATUSES = ["open", "pending", "resolved", "closed", "bot"];

export function mount(r: Router) {
  r.get("/api/v1/agents", async (ctx) => {
    need(ctx); await limited(ctx);
    const rows = await db().select().from(T.agents).where(eq(T.agents.workspaceId, ctx.workspace.id)).orderBy(T.agents.createdAt);
    const counts = await db().select({ id: T.sources.agentId }).from(T.sources).where(eq(T.sources.workspaceId, ctx.workspace.id));
    const n = new Map<string, number>();
    for (const c of counts) n.set(c.id, (n.get(c.id) || 0) + 1);
    return json({ data: rows.map((a) => ({ id: a.id, name: a.name, status: a.status, sources: n.get(a.id) || 0, createdAt: a.createdAt })) });
  });

  // Chat as an end user. { agentId, message, conversationId?, contact?, stream? }
  r.post("/api/v1/chat", async (ctx) => {
    need(ctx); await limited(ctx);
    const b = await ctx.body();
    const agent = await agentOf(ctx, b.agentId);
    if (!b.message || typeof b.message !== "string") fail(400, "message is required");
    if (b.message.length > 8000) fail(413, "message is too long (8000 characters max)");
    const contact = b.contact && typeof b.contact === "object" ? Object.fromEntries(Object.entries(b.contact).filter(([k, v]) => typeof v === "string" && !["verified", "emailVerified"].includes(k)).map(([k, v]) => [k.slice(0, 40), (v as string).slice(0, 500)])) : {};
    let conv: Conversation;
    if (b.conversationId) {
      conv = await convOf(ctx, b.conversationId);
      if (conv.agentId !== agent.id) fail(400, "That conversation belongs to another agent");
    } else conv = await startConversation(agent, "api", { contact });
    if (b.stream) {
      return sse(async (send) => {
        send("meta", { conversationId: conv.id });
        await handle({ agent, conv, text: b.message, emit: send });
      }, ctx.req);
    }
    const r2 = await reply({ agent, conv, text: b.message });
    const last = conv.messages.filter((m) => m.role === "assistant").pop();
    return json({ conversationId: conv.id, reply: r2.text, waitingForHuman: r2.queued, sources: last?.sources || [], ui: last?.ui || [] });
  });

  r.get("/api/v1/conversations", async (ctx) => {
    need(ctx); await limited(ctx);
    const q = ctx.query;
    const where: (SQL | undefined)[] = [eq(T.conversations.workspaceId, ctx.workspace.id), ne(T.conversations.channel, "test"), gt(T.conversations.messageCount, 0)];
    if (q.get("agentId")) where.push(eq(T.conversations.agentId, q.get("agentId")!));
    if (q.get("status")) where.push(eq(T.conversations.status, q.get("status")!));
    const rows = await db().select().from(T.conversations).where(and(...where)).orderBy(desc(T.conversations.updatedAt)).limit(Math.max(1, Math.min(Number(q.get("limit") || 50), 500)));
    return json({ data: rows.map((c) => summary({ ...c, messages: [] })) });
  });
  r.get("/api/v1/conversations/:id", async (ctx) => {
    need(ctx); await limited(ctx);
    const c = await convOf(ctx, ctx.params.id);
    return json({ ...summary(c), messages: c.messages.map(publicMessage) });
  });
  r.post("/api/v1/conversations/:id/messages", async (ctx) => {
    need(ctx); await limited(ctx);
    const c = await convOf(ctx, ctx.params.id);
    const b = await ctx.body();
    if (!b.content || typeof b.content !== "string") fail(400, "content is required");
    const m = await staffReply(c, { id: `api:${ctx.apiKey.id}`, name: String(b.authorName || ctx.apiKey.name).slice(0, 80) }, b.content.slice(0, 8000));
    await audit(ctx, "conversation.reply", c.id, { via: "api" });
    return json(publicMessage(m));
  });
  r.patch("/api/v1/conversations/:id", async (ctx) => {
    need(ctx); await limited(ctx);
    const c = await convOf(ctx, ctx.params.id);
    const b = await ctx.body();
    if (b.status && b.status !== c.status) {
      if (!STATUSES.includes(b.status) && !ctx.workspace.statuses.includes(b.status)) fail(400, "Unknown status");
      if (b.status === "bot") await handBackToAi(c); else await setStatus(c, b.status, `api:${ctx.apiKey.id}`);
    }
    if (Array.isArray(b.tags)) await patchConv(c, { tags: [...new Set<string>(b.tags.map((t: unknown) => String(t).slice(0, 40)))].slice(0, 30), updatedAt: now() });
    return json(summary(c));
  });

  // Outbound phone call: { agentId, to: "+14155550123", purpose, name? }
  r.post("/api/v1/calls", async (ctx) => {
    need(ctx);
    if (!(await rateLimit(`calls:${ctx.workspace.id}`, 10))) fail(429, "Rate limit: 10 calls/minute per workspace.");
    const b = await ctx.body();
    const agent = await agentOf(ctx, b.agentId);
    try {
      const r2 = await placeCall(agent, b);
      await audit(ctx, "call.place", r2.conversationId, { to: b.to, via: "api" });
      return json(r2);
    } catch (e) { fail(400, errMsg(e)); }
  });

  r.get("/api/v1/promises", async (ctx) => { need(ctx); await limited(ctx); return json({ data: await listPromises(ctx.workspace.id, { status: ctx.query.get("status") || undefined, limit: 500 }) }); });
  r.get("/api/v1/leads", async (ctx) => { need(ctx); await limited(ctx); return json({ data: await leadsOf(ctx.workspace.id, ctx.query.get("agentId"), 1000) }); });
  r.get("/api/v1/analytics", async (ctx) => {
    need(ctx); await limited(ctx);
    return json(await metrics(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined, days: Math.max(1, Math.min(Number(ctx.query.get("days") || 30), 365)) }));
  });

  // Add knowledge: { type: "qa", question, answer } | { type: "text", title, content } | { type: "url", url }
  r.post("/api/v1/agents/:id/sources", async (ctx) => {
    need(ctx); await limited(ctx);
    const a = await agentOf(ctx, ctx.params.id);
    if (await sampleLocked(ctx.workspace, a)) fail(402, SAMPLE_LOCKED);
    const b = await ctx.body();
    let s;
    if (b.type === "qa" && b.question && b.answer) s = await addSource(a, { type: "qa", title: String(b.question).slice(0, 140), question: String(b.question).slice(0, 4000), answer: String(b.answer).slice(0, 50_000) });
    else if (b.type === "text" && b.content) s = await addSource(a, { type: "text", title: String(b.title || "API text").slice(0, 140), content: String(b.content).slice(0, 2_000_000) });
    else if (b.type === "url" && b.url) {
      let p: { title: string; text: string };
      try { p = await fetchPage(String(b.url)); } catch (e) { fail(422, `Couldn't read that page: ${errMsg(e)}`); }
      s = await addSource(a, { type: "url", url: String(b.url), title: p.title || String(b.url), content: p.text, refreshedAt: now() });
    } else fail(400, "Send {type:'qa',question,answer} | {type:'text',title,content} | {type:'url',url}");
    await audit(ctx, "source.create", s.id, { via: "api" });
    return json({ id: s.id, type: s.type, title: s.title });
  });
  r.delete("/api/v1/agents/:id/sources/:sid", async (ctx) => {
    need(ctx); await limited(ctx);
    const a = await agentOf(ctx, ctx.params.id);
    if (await sampleLocked(ctx.workspace, a)) fail(402, SAMPLE_LOCKED);
    await db().delete(T.sources).where(and(eq(T.sources.id, ctx.params.sid), eq(T.sources.agentId, a.id)));
    await bumpKnowledge(a);
    return json({ ok: true });
  });
}
