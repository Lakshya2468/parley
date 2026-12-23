// Public widget API: config, streamed chat, live updates, ratings, CSAT, identity verification.
import { env } from "../env";
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import * as RT from "../realtime";
import { json, fail, sse, type Router } from "../http";
import { rateLimit } from "../limits";
import { handle, startConversation } from "../engine";
import { publicAgent } from "../models";
import { siteAgentId } from "../platform";
import { background } from "../background";
import { notifyEmail } from "../mail";
import { addMessage, publicMessage, submitCsat, escalate, summary } from "../helpdesk";
import { db, T, getAgent, getConv, getWorkspace, membership, patchConv, type Agent } from "../repo";
import { safeEqual, publicBase } from "../util";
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
  if (!c || c.agentId !== agent.id || !safeEqual(c.token, token)) return null;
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
  // Which agent the marketing page shows (see siteAgentId).
  r.get("/api/public-demo", async () => {
    return json({ agentId: await siteAgentId() }, 200, { "cache-control": "public, max-age=60" });
  });

  // The contact page's form: lands in the site agent's inbox as an email conversation for a person to answer.
  r.post("/api/public/contact", async (ctx) => {
    if (!(await rateLimit(`contact:${ctx.ip}`, ctx.ip === "local" ? 60 : 5, 10 * 60_000))) fail(429, "Too many messages. Try again later.");
    const b = await ctx.body();
    const field = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
    const name = field(b.name, 120), email = field(b.email, 200).toLowerCase(), topic = field(b.topic, 80) || "Contact form", message = field(b.message, 8000);
    if (!name || !message || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) fail(400, "Fill in your name, email and message.");
    const id = await siteAgentId();
    const a = id ? await getAgent(id) : null;
    if (!a) fail(503, "Nobody can receive messages yet.");
    const conv = await startConversation(a, "email", { contact: { name, email }, meta: { subject: topic, contactForm: true } });
    await addMessage(conv, { role: "user", content: message });
    await escalate(conv, { reason: `Contact form: ${topic}`, by: "visitor" });
    background(async () => {
      const [owner] = await db().select({ email: T.users.email }).from(T.members).innerJoin(T.users, eq(T.users.id, T.members.userId))
        .where(and(eq(T.members.workspaceId, a.workspaceId), eq(T.members.role, "owner"))).orderBy(T.members.createdAt).limit(1);
      const to = env("CONTACT_EMAIL") || owner?.email;
      if (to) await notifyEmail(to, `Contact form: ${topic}`, `${name} <${email}> wrote:\n\n${message}\n\nAnswer in your inbox: ${publicBase()}/app/inbox/${conv.id}`);
    }, "contact form email");
    return json({ ok: true });
  });

  r.get("/api/public/:id", async (ctx) => {
    const a = await liveAgent(ctx.params.id);
    // embed.js reads this from the customer's own website, so any origin may. It holds nothing private.
    return json(publicAgent(a, await getWorkspace(a.workspaceId)), 200, { "access-control-allow-origin": "*" });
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
