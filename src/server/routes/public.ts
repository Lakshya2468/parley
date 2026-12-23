// Public widget API: config, streamed chat, live updates, ratings, CSAT, identity verification.
import { env } from "../env";
import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import * as RT from "../realtime";
import { json, fail, sse, type Router } from "../http";
import { rateLimit } from "../limits";
import { handle, startConversation } from "../engine";
import { publicAgent } from "../models";
import { publicMessage, submitCsat, escalate, summary } from "../helpdesk";
import { db, T, getAgent, getConv, getWorkspace, membership, patchConv, type Agent } from "../repo";
import { safeEqual } from "../util";
import { promisesFor } from "../promises";
import type { Contact, UiBlock } from "../types";

async function liveAgent(id: string) {
  const a = await getAgent(id);
  if (!a) fail(404, "This assistant is unavailable.");
  return a;
}

async function convWithToken(agent: Agent, id: unknown, token: unknown, messages = true) {
  if (!id || !token || typeof id !== "string") return null;
  const c = await getConv(id, { messages });
  if (!c || c.agentId !== agent.id || c.token.length !== String(token).length || !crypto.timingSafeEqual(Buffer.from(c.token), Buffer.from(String(token)))) return null;
  return c;
}

// Beyond.identify({ userId, email, name, hash }) where hash = HMAC-SHA256(identitySecret, userId + "|" + email).
// A hash of the userId alone still verifies who the user is, but then the email is only a claim: a signed-in
// user could put someone else's address there, so billing and order lookups won't trust it.
function verifyIdentity(agent: Agent, id: any): Contact | null {
  if (!id?.userId || !id.hash) return null;
  const signed = (v: string) => safeEqual(crypto.createHmac("sha256", agent.security.identitySecret).update(v).digest("hex"), id.hash);
  const emailVerified = !!id.email && signed(`${id.userId}|${id.email}`);
  if (!emailVerified && !signed(String(id.userId))) return null;
  let metadata: Record<string, unknown> | undefined;
  if (id.metadata && typeof id.metadata === "object") {
    const s = JSON.stringify(id.metadata);
    if (s.length <= 4000) metadata = JSON.parse(s);
  }
  return { userId: String(id.userId).slice(0, 120), email: id.email ? String(id.email).slice(0, 200).toLowerCase() : undefined, name: id.name ? String(id.name).slice(0, 120) : undefined, metadata, verified: true, emailVerified } as Contact;
}

export function mount(r: Router) {
  // Which agent the marketing page shows (BEYOND_DEMO_AGENT, else the seeded guide, else the first agent).
  r.get("/api/public-demo", async () => {
    const pick = env("DEMO_AGENT") ? await getAgent(env("DEMO_AGENT")) : null;
    const a = pick || (await db().select({ id: T.agents.id }).from(T.agents).where(inArray(T.agents.name, ["Beyond Guide", "Parley Guide"])).orderBy(T.agents.createdAt).limit(1))[0]
      || (await db().select({ id: T.agents.id }).from(T.agents).orderBy(T.agents.createdAt).limit(1))[0];
    return json({ agentId: a?.id || null }, 200, { "cache-control": "public, max-age=60" });
  });

  r.get("/api/public/:id", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    return json(publicAgent(a, await getWorkspace(a.workspaceId)));
  });

  r.get("/api/public/:id/conversations/:cid", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    const c = await convWithToken(a, ctx.params.cid, ctx.query.get("token"));
    if (!c) fail(404, "Conversation not found");
    const ws = await getWorkspace(a.workspaceId);
    const promises = ws?.promiseSettings?.showCustomer ? (await promisesFor(c.id)).map((p) => ({ messageId: p.messageId, what: p.what, dueAt: p.dueAt, status: p.status })) : [];
    return json({ id: c.id, status: c.status, csat: c.csat, messages: c.messages.map(publicMessage), promises });
  });

  r.get("/api/public/:id/conversations/:cid/events", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    const c = await convWithToken(a, ctx.params.cid, ctx.query.get("token"), false);
    if (!c) fail(404, "Conversation not found");
    const after = Number(ctx.req.headers.get("last-event-id") || 0) || null;
    return sse((_send, signal, write) => RT.follow([`conv:${c.id}`], write, signal, { after }), ctx.req);
  });

  r.post("/api/public/:id/chat", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    if (a.status === "paused") fail(503, "This assistant is paused right now.");
    const b = await ctx.body();
    // Without TRUST_PROXY every visitor looks like "local": limit per conversation too, and loosen the shared bucket.
    const perMinute = a.security.rateLimitPerMinute || 20;
    const shared = ctx.ip === "local";
    if (!(await rateLimit(`chat:${a.id}:${ctx.ip}`, shared ? perMinute * 20 : perMinute)) || (b.conversationId && !(await rateLimit(`chat-conv:${String(b.conversationId).slice(0, 40)}`, perMinute)))) fail(429, "You're sending messages too fast. Please wait a moment.");
    const channel = b.channel === "playground" ? "playground" : "web";
    if (channel === "playground" && (!ctx.user || !(await membership(ctx.user.id, a.workspaceId)))) fail(401, "Sign in to use the playground.");
    if (typeof b.message !== "string" && !b.form && !b.confirm) fail(400, "Message is empty.");
    if (typeof b.message === "string" && b.message.length > 8000) fail(413, "That message is too long.");

    const identity = verifyIdentity(a, b.identity);
    if (a.security.requireIdentity && !identity && channel === "web") fail(401, "Please sign in on the website to chat.");

    let conv = await convWithToken(a, b.conversationId, b.token);
    if (!conv) conv = await startConversation(a, channel, { contact: identity || {}, meta: { page: String(b.page || "").slice(0, 500), referrer: String(ctx.req.headers.get("referer") || "").slice(0, 500) } });
    else if (identity) await patchConv(conv, { contact: { ...conv.contact, ...identity } });
    const c = conv;

    return sse(async (send) => {
      send("meta", { conversationId: c.id, token: c.token });
      await handle({ agent: a, conv: c, text: typeof b.message === "string" ? b.message : "", form: b.form || null, confirm: b.confirm || null, emit: send });
    }, ctx.req);
  });

  r.post("/api/public/:id/rate", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    const b = await ctx.body();
    const c = await convWithToken(a, b.conversationId, b.token, false);
    if (!c) fail(404, "Conversation not found");
    if (![null, "up", "down"].includes(b.rating)) fail(400, "Bad rating");
    const r2 = await db().update(T.messages).set({ rating: b.rating }).where(and(eq(T.messages.id, String(b.messageId || "")), eq(T.messages.conversationId, c.id), eq(T.messages.role, "assistant"))).returning({ id: T.messages.id });
    if (!r2.length) fail(404, "Message not found");
    await RT.toWorkspace(c.workspaceId, "conversation", summary(c));
    return json({ ok: true });
  });

  r.post("/api/public/:id/csat", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    const b = await ctx.body();
    const c = await convWithToken(a, b.conversationId, b.token, false);
    if (!c) fail(404, "Conversation not found");
    await submitCsat(c, b.score, b.comment);
    return json({ ok: true });
  });

  // Visitor taps "Talk to a person".
  r.post("/api/public/:id/handoff", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    if (!(await rateLimit(`handoff:${a.id}:${ctx.ip}`, 5))) fail(429, "Please wait a moment.");
    const b = await ctx.body();
    const c = await convWithToken(a, b.conversationId, b.token);
    if (!c) fail(404, "Conversation not found");
    if (!["open", "pending"].includes(c.status)) {
      const ui: UiBlock[] = [];
      const r2 = await escalate(c, { reason: "Visitor asked for a person", summary: "", by: "visitor", ui: (x) => ui.push(x) });
      return json({ ...(r2 as object), ui });
    }
    return json({ handedOff: true });
  });
}
