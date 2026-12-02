// Public widget API: config, streamed chat, live updates, ratings, CSAT, identity verification.
import crypto from "node:crypto";
import * as S from "../lib/store.js";
import * as RT from "../lib/realtime.js";
import { readJson, json, fail, sse, rateLimit } from "../lib/http.js";
import { handle, startConversation } from "../lib/engine.js";
import { publicAgent } from "../lib/models.js";
import { publicMessage, submitCsat, escalate, summary } from "../lib/helpdesk.js";

function liveAgent(id) {
  const a = S.get("agents", id);
  if (!a) fail(404, "This assistant is unavailable.");
  return a;
}

function convWithToken(agent, id, token) {
  const c = id && S.get("conversations", id);
  if (!c || c.agentId !== agent.id || !token || c.token.length !== String(token).length || !crypto.timingSafeEqual(Buffer.from(c.token), Buffer.from(String(token)))) return null;
  return c;
}

// Parley.identify({ userId, email, name, hash }) where hash = HMAC-SHA256(identitySecret, userId).
function verifyIdentity(agent, id) {
  if (!id?.userId || !id.hash) return null;
  const expected = crypto.createHmac("sha256", agent.security.identitySecret).update(String(id.userId)).digest("hex");
  if (expected.length !== String(id.hash).length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(id.hash)))) return null;
  return { userId: String(id.userId).slice(0, 120), email: id.email ? String(id.email).slice(0, 200).toLowerCase() : undefined, name: id.name ? String(id.name).slice(0, 120) : undefined, metadata: id.metadata && typeof id.metadata === "object" ? JSON.parse(JSON.stringify(id.metadata).slice(0, 4000) || "{}") : undefined, verified: true };
}

export function mount(r) {
  // Which agent the marketing page shows (PARLEY_DEMO_AGENT, else the seeded guide, else the first agent).
  r.get("/api/public-demo", (ctx) => {
    const a = (process.env.PARLEY_DEMO_AGENT && S.get("agents", process.env.PARLEY_DEMO_AGENT)) || S.one("agents", (x) => x.name === "Parley Guide") || S.all("agents")[0];
    return json(ctx.res, 200, { agentId: a?.id || null });
  });

  r.get("/api/public/:id", (ctx) => {
    const a = liveAgent(ctx.params.id);
    return json(ctx.res, 200, publicAgent(a, S.get("workspaces", a.workspaceId)));
  });

  r.get("/api/public/:id/conversations/:cid", (ctx) => {
    const a = liveAgent(ctx.params.id);
    const c = convWithToken(a, ctx.params.cid, ctx.query.get("token")) || fail(404, "Conversation not found");
    return json(ctx.res, 200, { id: c.id, status: c.status, csat: c.csat, messages: c.messages.map(publicMessage) });
  });

  r.get("/api/public/:id/conversations/:cid/events", (ctx) => {
    const a = liveAgent(ctx.params.id);
    const c = convWithToken(a, ctx.params.cid, ctx.query.get("token")) || fail(404, "Conversation not found");
    const send = sse(ctx.res, ctx.req);
    RT.subscribe(`conv:${c.id}`, send, ctx.req);
  });

  r.post("/api/public/:id/chat", async (ctx) => {
    const a = liveAgent(ctx.params.id);
    if (a.status === "paused") fail(503, "This assistant is paused right now.");
    if (!rateLimit(`chat:${a.id}:${ctx.ip}`, a.security.rateLimitPerMinute || 20)) fail(429, "You're sending messages too fast. Please wait a moment.");
    const b = await readJson(ctx.req);
    const channel = b.channel === "playground" ? "playground" : "web";
    if (channel === "playground" && !ctx.user) fail(401, "Sign in to use the playground.");

    const identity = verifyIdentity(a, b.identity);
    if (a.security.requireIdentity && !identity && channel === "web") fail(401, "Please sign in on the website to chat.");

    let conv = convWithToken(a, b.conversationId, b.token);
    if (!conv) conv = startConversation(a, channel, { contact: identity || {}, meta: { page: String(b.page || "").slice(0, 500), referrer: String(ctx.req.headers.referer || "").slice(0, 500) } });
    else if (identity) { conv.contact = { ...conv.contact, ...identity }; S.touch(conv); }

    const send = sse(ctx.res, ctx.req);
    send("meta", { conversationId: conv.id, token: conv.token });
    try {
      await handle({ agent: a, conv, text: b.message, form: b.form, confirm: b.confirm, emit: send });
    } catch (e) {
      console.error("[parley] chat failed:", e);
      send("error", { message: "Something went wrong. Please try again." });
    }
    ctx.res.end();
  });

  r.post("/api/public/:id/rate", async (ctx) => {
    const a = liveAgent(ctx.params.id);
    const b = await readJson(ctx.req);
    const c = convWithToken(a, b.conversationId, b.token) || fail(404, "Conversation not found");
    const m = c.messages.find((x) => x.id === b.messageId && x.role === "assistant") || fail(404, "Message not found");
    if (![null, "up", "down"].includes(b.rating)) fail(400, "Bad rating");
    m.rating = b.rating; S.touch(c);
    RT.toWorkspace(c.workspaceId, "conversation", summary(c));
    return json(ctx.res, 200, { ok: true });
  });

  r.post("/api/public/:id/csat", async (ctx) => {
    const a = liveAgent(ctx.params.id);
    const b = await readJson(ctx.req);
    const c = convWithToken(a, b.conversationId, b.token) || fail(404, "Conversation not found");
    submitCsat(c, b.score, b.comment);
    return json(ctx.res, 200, { ok: true });
  });

  // Visitor taps "Talk to a person".
  r.post("/api/public/:id/handoff", async (ctx) => {
    const a = liveAgent(ctx.params.id);
    const b = await readJson(ctx.req);
    const c = convWithToken(a, b.conversationId, b.token) || fail(404, "Conversation not found");
    if (!["open", "pending"].includes(c.status)) {
      const ui = [];
      const r2 = await escalate(c, { reason: "Visitor asked for a person", summary: "", by: "visitor", ui: (x) => ui.push(x) });
      return json(ctx.res, 200, { ...r2, ui });
    }
    return json(ctx.res, 200, { handedOff: true });
  });
}
