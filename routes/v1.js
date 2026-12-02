// REST API v1 (Authorization: Bearer prl_…). Documented in the dashboard under Settings → API.
import * as S from "../lib/store.js";
import { readJson, json, fail, sse, rateLimit } from "../lib/http.js";
import { handle, reply, startConversation } from "../lib/engine.js";
import { summary, publicMessage, staffReply, setStatus } from "../lib/helpdesk.js";
import { metrics } from "../lib/analytics.js";
import { addSource, fetchPage } from "../lib/knowledge.js";
import { audit } from "../lib/platform.js";
import { placeCall } from "../lib/channels/twilio.js";

const need = (ctx) => { if (!ctx.apiKey) fail(401, "Missing or invalid API key. Send Authorization: Bearer prl_…"); };
const agentOf = (ctx, id) => S.one("agents", (a) => a.id === id && a.workspaceId === ctx.workspace.id) || fail(404, "Agent not found");
const convOf = (ctx, id) => S.one("conversations", (c) => c.id === id && c.workspaceId === ctx.workspace.id) || fail(404, "Conversation not found");

export function mount(r) {
  r.get("/api/v1/agents", (ctx) => {
    need(ctx);
    return json(ctx.res, 200, { data: S.find("agents", (a) => a.workspaceId === ctx.workspace.id).map((a) => ({ id: a.id, name: a.name, status: a.status, sources: a.sources.length, createdAt: a.createdAt })) });
  });

  // Chat as an end user. { agentId, message, conversationId?, contact?, stream? }
  r.post("/api/v1/chat", async (ctx) => {
    need(ctx);
    if (!rateLimit(`api:${ctx.apiKey.id}`, 120)) fail(429, "Rate limit: 120 requests/minute per key.");
    const b = await readJson(ctx.req);
    const agent = agentOf(ctx, b.agentId);
    if (!b.message) fail(400, "message is required");
    const conv = b.conversationId ? convOf(ctx, b.conversationId) : startConversation(agent, "api", { contact: b.contact || {} });
    if (b.stream) {
      const send = sse(ctx.res, ctx.req);
      send("meta", { conversationId: conv.id });
      await handle({ agent, conv, text: b.message, emit: send });
      return ctx.res.end();
    }
    let ui = [], sources = [];
    const r2 = await reply({ agent, conv, text: b.message });
    const last = conv.messages.filter((m) => m.role === "assistant").pop();
    if (last) { ui = last.ui || []; sources = last.sources || []; }
    return json(ctx.res, 200, { conversationId: conv.id, reply: r2.text, waitingForHuman: r2.queued, sources, ui });
  });

  r.get("/api/v1/conversations", (ctx) => {
    need(ctx);
    const q = ctx.query;
    const list = S.find("conversations", (c) => c.workspaceId === ctx.workspace.id && c.channel !== "test" && c.messages.length && (!q.get("agentId") || c.agentId === q.get("agentId")) && (!q.get("status") || c.status === q.get("status")))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, Math.min(Number(q.get("limit") || 50), 500));
    return json(ctx.res, 200, { data: list.map(summary) });
  });
  r.get("/api/v1/conversations/:id", (ctx) => {
    need(ctx);
    const c = convOf(ctx, ctx.params.id);
    return json(ctx.res, 200, { ...summary(c), messages: c.messages.map(publicMessage) });
  });
  r.post("/api/v1/conversations/:id/messages", async (ctx) => {
    need(ctx);
    const c = convOf(ctx, ctx.params.id);
    const b = await readJson(ctx.req);
    if (!b.content) fail(400, "content is required");
    const m = await staffReply(c, { id: `api:${ctx.apiKey.id}`, name: b.authorName || ctx.apiKey.name }, String(b.content).slice(0, 8000));
    audit(ctx, "conversation.reply", c.id, { via: "api" });
    return json(ctx.res, 200, publicMessage(m));
  });
  r.patch("/api/v1/conversations/:id", async (ctx) => {
    need(ctx);
    const c = convOf(ctx, ctx.params.id);
    const b = await readJson(ctx.req);
    if (b.status) setStatus(c, b.status, `api:${ctx.apiKey.id}`);
    if (b.tags) { c.tags = b.tags; S.touch(); }
    return json(ctx.res, 200, summary(c));
  });

  // Outbound phone call: { agentId, to: "+14155550123", purpose, name? }
  r.post("/api/v1/calls", async (ctx) => {
    need(ctx);
    if (!rateLimit(`calls:${ctx.workspace.id}`, 10)) fail(429, "Rate limit: 10 calls/minute per workspace.");
    const b = await readJson(ctx.req);
    const agent = agentOf(ctx, b.agentId);
    try {
      const r2 = await placeCall(agent, b);
      audit(ctx, "call.place", r2.conversationId, { to: b.to, via: "api" });
      return json(ctx.res, 200, r2);
    } catch (e) { fail(400, e.message); }
  });

  r.get("/api/v1/leads", (ctx) => { need(ctx); return json(ctx.res, 200, { data: S.find("leads", (l) => l.workspaceId === ctx.workspace.id).slice().reverse() }); });
  r.get("/api/v1/analytics", (ctx) => { need(ctx); return json(ctx.res, 200, metrics(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined, days: Number(ctx.query.get("days") || 30) })); });

  // Add knowledge: { type: "qa", question, answer } | { type: "text", title, content } | { type: "url", url }
  r.post("/api/v1/agents/:id/sources", async (ctx) => {
    need(ctx);
    const a = agentOf(ctx, ctx.params.id);
    const b = await readJson(ctx.req);
    let s;
    if (b.type === "qa" && b.question && b.answer) s = addSource(a, { type: "qa", title: b.question.slice(0, 140), question: b.question, answer: b.answer });
    else if (b.type === "text" && b.content) s = addSource(a, { type: "text", title: (b.title || "API text").slice(0, 140), content: b.content });
    else if (b.type === "url" && b.url) { const p = await fetchPage(b.url); s = addSource(a, { type: "url", url: b.url, title: p.title, content: p.text, refreshedAt: S.now() }); }
    else fail(400, "Send {type:'qa',question,answer} | {type:'text',title,content} | {type:'url',url}");
    audit(ctx, "source.create", s.id, { via: "api" });
    return json(ctx.res, 200, { id: s.id, type: s.type, title: s.title });
  });
  r.delete("/api/v1/agents/:id/sources/:sid", (ctx) => {
    need(ctx);
    const a = agentOf(ctx, ctx.params.id);
    a.sources = a.sources.filter((s) => s.id !== ctx.params.sid); S.touch();
    return json(ctx.res, 200, { ok: true });
  });
}
