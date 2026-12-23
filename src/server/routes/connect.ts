// Integrations hub: connected accounts (Google, Meta, Slack), channel health, bookings, and promises.
import { and, asc, eq, gt, max } from "drizzle-orm";
import * as A from "../auth";
import * as P from "../promises";
import { json, fail, type Ctx, type Router } from "../http";
import { audit, sampleLocked, SAMPLE_LOCKED } from "../platform";
import { rateLimit } from "../limits";
import { canSeal, readState, signState } from "../seal";
import { db, T, getAgent, membership, getWorkspace } from "../repo";
import { errMsg, publicBase, randomHex, safeEqual } from "../util";
import { googleAuthUrl, googleConfigured, googleFinish, googleRevoke, getConnection, listCalendars, type Connection } from "../integrations/google";
import { attachAsset, detachAll, metaAuthUrl, metaFinish } from "../integrations/meta-connect";
import { META_KINDS, metaConfigured, metaVerifyToken } from "../channels/meta";
import { slackAuthUrl, slackConfigured, slackFinish } from "../channels/slack";
import { checkChannel } from "../channels/check";

type State = { p: string; ws: string; u: string; a?: string; back: string; n: string };
const need = (ctx: Ctx, perm: string) => { A.requireUser(ctx, perm); return ctx as Ctx & { workspace: NonNullable<Ctx["workspace"]>; user: NonNullable<Ctx["user"]> }; };
const PROVIDERS: Record<string, () => boolean> = { google: googleConfigured, meta: metaConfigured, slack: slackConfigured };
const connView = (c: Connection) => ({ id: c.id, provider: c.provider, account: c.account, status: c.status, error: c.error, createdAt: c.createdAt, expiresAt: c.provider === "meta" ? c.tokens.expiresAt || null : null, assets: c.assets.map(({ token: _t, ...a }) => a) });

async function agentOf(ctx: Ctx, id: string, perm: string) {
  const c = need(ctx, perm);
  const a = await getAgent(id);
  if (!a || a.workspaceId !== c.workspace.id) fail(404, "Agent not found");
  if (await sampleLocked(c.workspace, a)) fail(402, SAMPLE_LOCKED);
  return a;
}

export function mount(r: Router) {
  r.get("/api/integrations", async (ctx) => {
    const { workspace: ws } = need(ctx, "agents.view");
    const conns = await db().select().from(T.connections).where(eq(T.connections.workspaceId, ws.id)).orderBy(asc(T.connections.createdAt));
    const agents = await db().select({ id: T.agents.id, name: T.agents.name, channels: T.agents.channels, actions: T.agents.actions }).from(T.agents).where(eq(T.agents.workspaceId, ws.id));
    const last = await db().select({ agentId: T.conversations.agentId, channel: T.conversations.channel, at: max(T.conversations.updatedAt) }).from(T.conversations).where(eq(T.conversations.workspaceId, ws.id)).groupBy(T.conversations.agentId, T.conversations.channel);
    const bookings = await db().select().from(T.bookings).where(and(eq(T.bookings.workspaceId, ws.id), eq(T.bookings.status, "booked"), gt(T.bookings.endAt, new Date().toISOString()))).orderBy(asc(T.bookings.startAt)).limit(20);
    const manage = A.can(ctx, "settings.manage");
    return json({
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, on]) => [k, on()])),
      encrypted: canSeal(),
      setup: manage ? {
        google: { redirect: `${publicBase()}/auth/connect/google/callback`, env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] },
        meta: { redirect: `${publicBase()}/auth/connect/meta/callback`, webhook: `${publicBase()}/channels/meta/webhook`, verifyToken: metaVerifyToken() || null, env: ["META_APP_ID", "META_APP_SECRET"] },
        slack: { redirect: `${publicBase()}/auth/connect/slack/callback`, webhook: `${publicBase()}/channels/slack/events`, env: ["SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET", "SLACK_SIGNING_SECRET"] },
      } : null,
      connections: conns.map(connView),
      channels: agents.flatMap((a) => Object.entries(a.channels || {}).filter(([, c]) => c?.enabled).map(([name, c]) => ({ agentId: a.id, agent: a.name, name, account: c.account || c.username || c.fromAddress || c.fromNumber || null, managed: !!c.managed, error: c.lastError || null, expiresAt: c.expiresAt || null, lastAt: last.find((l) => l.agentId === a.id && l.channel === name)?.at || null }))),
      actions: agents.flatMap((a) => (a.actions || []).filter((x) => x.enabled).map((x) => ({ agentId: a.id, agent: a.name, type: x.type }))),
      agents: agents.map((a) => ({ id: a.id, name: a.name })),
      bookings: A.can(ctx, "inbox.view") ? bookings : [],
    });
  });

  // Starts an OAuth sign-in. The state is signed, expires, and is tied to this browser and user.
  r.post("/api/connections/:provider/start", async (ctx) => {
    const c = need(ctx, "settings.manage");
    const { provider } = ctx.params;
    if (!PROVIDERS[provider]) fail(404, "Unknown integration");
    if (!PROVIDERS[provider]()) fail(503, `This server isn't set up for ${provider === "meta" ? "Facebook" : provider[0].toUpperCase() + provider.slice(1)} sign-in yet. Integrations → Setup lists what to add.`);
    if (process.env.NODE_ENV === "production" && !canSeal()) fail(503, "Set BEYOND_ENCRYPTION_KEY first, so account tokens are stored encrypted.");
    const b = await ctx.body();
    if (b.agentId) await agentOf(ctx, String(b.agentId), "settings.manage");
    else if (provider === "slack") fail(400, "Choose the agent that should answer in Slack.");
    const back = /^\/app(\/[\w\-/]*)?$/.test(b.back || "") ? b.back : "/app/integrations";
    const n = randomHex(16);
    ctx.cookies.push({ name: "byd_connect", value: n, maxAge: 900, secure: A.secureCookies() });
    const state = signState({ p: provider, ws: c.workspace.id, u: c.user.id, a: b.agentId, back, n } satisfies State);
    return json({ url: provider === "google" ? googleAuthUrl(state) : provider === "meta" ? metaAuthUrl(state) : slackAuthUrl(state) });
  });

  r.get("/auth/connect/:provider/callback", async (ctx) => {
    const s = readState<State>(ctx.query.get("state"));
    const go = (to: string, q: Record<string, string>) => new Response(null, { status: 302, headers: { location: `${publicBase()}${to}?${new URLSearchParams(q)}` } });
    const cookie = (ctx.req.headers.get("cookie") || "").match(/(?:^|;\s*)byd_connect=([^;]+)/)?.[1];
    if (!s || s.p !== ctx.params.provider || !safeEqual(cookie || "", s.n)) return go("/app/integrations", { error: "That sign-in link expired. Please try again." });
    if (!ctx.user || ctx.user.id !== s.u) return go("/app/integrations", { error: "Sign in to Beyond and try again." });
    const member = await membership(s.u, s.ws), workspace = await getWorkspace(s.ws);
    if (!member || !workspace || !A.can({ member, workspace }, "settings.manage")) return go("/app/integrations", { error: "You don't have permission to connect accounts." });
    if (ctx.query.get("error")) return go(s.back, { error: "The sign-in was cancelled." });
    const code = ctx.query.get("code") || "";
    try {
      let account = "";
      if (s.p === "slack") {
        const a = s.a ? await getAgent(s.a) : null;
        if (!a || a.workspaceId !== s.ws) throw new Error("That agent no longer exists.");
        account = await slackFinish(a, code);
      } else account = (await (s.p === "google" ? googleFinish : metaFinish)(s.ws, s.u, code)).account;
      await audit({ workspace, user: ctx.user, ip: ctx.ip }, "integration.connect", s.p, { account });
      return go(s.back, { connected: s.p });
    } catch (e) { return go(s.back, { error: errMsg(e).slice(0, 200) }); }
  });

  r.delete("/api/connections/:id", async (ctx) => {
    const c = need(ctx, "settings.manage");
    const conn = await getConnection(ctx.params.id, c.workspace.id);
    if (!conn) fail(404, "Connection not found");
    if (conn.provider === "google") await googleRevoke(conn);
    await detachAll(c.workspace.id, conn.id);
    await db().delete(T.connections).where(eq(T.connections.id, conn.id));
    await audit(ctx, "integration.disconnect", conn.provider, { account: conn.account });
    return json({ ok: true });
  });

  r.get("/api/connections/:id/calendars", async (ctx) => {
    const c = need(ctx, "agents.manage");
    const conn = await getConnection(ctx.params.id, c.workspace.id);
    if (!conn || conn.provider !== "google") fail(404, "Connection not found");
    try { return json(await listCalendars(conn)); } catch (e) { fail(502, errMsg(e)); }
  });

  // Answer a connected WhatsApp number, Page or Instagram account with this agent.
  r.post("/api/agents/:id/channels/:name/connect", async (ctx) => {
    const a = await agentOf(ctx, ctx.params.id, "settings.manage");
    if (!META_KINDS.includes(ctx.params.name)) fail(400, "Unknown channel");
    const b = await ctx.body();
    const conn = await getConnection(String(b.connectionId || ""), a.workspaceId);
    if (!conn) fail(404, "Connection not found");
    try {
      const out = await attachAsset(a, ctx.params.name, conn, String(b.assetId || ""));
      await audit(ctx, "channel.connect", a.id, { channel: ctx.params.name });
      return json({ ok: true, ...out });
    } catch (e) { fail(422, errMsg(e)); }
  });

  r.post("/api/agents/:id/channels/:name/test", async (ctx) => {
    const a = await agentOf(ctx, ctx.params.id, "settings.manage");
    if (!(await rateLimit(`chtest:${a.id}`, 20))) fail(429, "Too many tests. Wait a minute.");
    return json(await checkChannel(a, ctx.params.name));
  });

  // ---------- promises ----------
  r.get("/api/promises", async (ctx) => {
    const { workspace: ws } = need(ctx, "inbox.view");
    const conversationId = ctx.query.get("conversation") || undefined;
    if (conversationId) return json({ promises: await P.listPromises(ws.id, { conversationId }) });
    const status = ctx.query.get("status") || "open";
    return json({ promises: await P.listPromises(ws.id, { status: status === "all" ? undefined : status }), stats: await P.promiseStats(ws.id), settings: ws.promiseSettings, members: await db().select({ id: T.users.id, name: T.users.name }).from(T.members).innerJoin(T.users, eq(T.users.id, T.members.userId)).where(eq(T.members.workspaceId, ws.id)) });
  });
  r.put("/api/promises/:id", async (ctx) => {
    const c = need(ctx, "inbox.reply");
    const [p] = await db().select().from(T.promises).where(and(eq(T.promises.id, ctx.params.id), eq(T.promises.workspaceId, c.workspace.id)));
    if (!p) fail(404, "Promise not found");
    const b = await ctx.body();
    if (b.dueAt && !(Date.parse(b.dueAt) > Date.now())) fail(400, "Pick a time in the future.");
    if (b.ownerId && !(await membership(String(b.ownerId), c.workspace.id))) fail(400, "That person isn't in this workspace.");
    if (b.dueAt || "ownerId" in b || b.what) await P.update(p, { dueAt: b.dueAt, what: b.what && String(b.what), ...("ownerId" in b ? { ownerId: b.ownerId || null } : {}) });
    if (["kept", "dismissed", "open"].includes(b.status)) await P.settle(p, b.status, b.status === "open" ? "" : `Marked by ${c.user.name}`);
    await audit(ctx, "promise.update", p.id, { status: p.status });
    return json(p);
  });
}
