// Accounts: first-run setup, sign-up, login, invites, SSO, profile, workspaces.
import { env } from "../env";
import crypto from "node:crypto";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import * as A from "../auth";
import * as AI from "../ai";
import { json, fail, redirect, type Router, type Ctx } from "../http";
import { rateLimit } from "../limits";
import { newWorkspace, newAgent, workspaceView, GUIDE_NAMES } from "../models";
import { audit, PLANS, METERED, creditStatus, planAllows } from "../platform";
import { addSource } from "../knowledge";
import { notifyEmail, mailConfigured } from "../mail";
import { background } from "../background";
import { db, T, countUsers, getWorkspace, membership, membershipsOf, userByEmail, patchUser, insertAgent, patchAgent, type User, type Workspace } from "../repo";
import { newId, now, sha256, publicBase } from "../util";

export const baseUrl = () => publicBase();
export const signupsOpen = () => env("SIGNUPS") === "1";

/** Written from the plans, so the sample agent never disagrees with the pricing page. */
function priceAnswer() {
  if (!METERED || env("SELF_HOSTED") === "1") return "This copy of Beyond is self-hosted, so there is no plan to pay for. The only cost is the AI provider's API usage, and Gemini has a free tier.";
  const [free, ...paid] = Object.values(PLANS).filter((p) => p.price !== null);
  const n = (x: number) => x.toLocaleString("en-US");
  return `The Free plan costs $0 and includes ${n(free.credits)} message credits a month. Paid plans are billed monthly: ${paid.map((p) => `${p.name} is $${p.price} (${n(p.credits)} credits)`).join(", ")}. Enterprise is priced with you.`;
}

export async function seedAgent(ws: Workspace) {
  const row = newAgent(ws.id, { name: GUIDE_NAMES[0] });
  Object.assign(row.appearance, {
    displayName: "Beyond Guide",
    welcome: "Hi! I'm the Beyond guide. Ask me how Beyond works, pricing, or how to embed an agent.",
    starters: ["How do I add Beyond to my site?", "What can I train it on?", "Can I talk to a human?"],
    bubbleLabel: "Questions? Ask me",
  });
  const a = await insertAgent(row);
  const qa = [
    ["How do I add Beyond to my website?", "Open your agent, go to **Channels → Website** and copy the script tag. Paste it before `</body>` on any page. A chat bubble appears in the corner."],
    ["How much does Beyond cost?", priceAnswer()],
    ["What can I train an agent on?", "Pasted text, files (PDF, Word, Markdown, CSV, HTML), single web pages, whole websites via crawl, Notion pages, and hand-written Q&A pairs."],
    ["Does the agent make things up?", "With **Strict knowledge** on, the agent only answers from your content and says when it doesn't know."],
    ["Can the agent take actions?", "Yes: hand off to a human, capture leads, book meetings, call your own APIs, look up Shopify orders, manage Stripe subscriptions and more, with confirmation for risky steps."],
  ];
  for (const [question, answer] of qa) await addSource(a, { type: "qa", title: question, question, answer });
  return patchAgent(a, { updatedAt: a.createdAt }); // marks it as unchanged: see untouchedSample in platform.ts
}

async function createWorkspaceFor(user: User, name?: string) {
  const ws = newWorkspace(name);
  await db().insert(T.workspaces).values(ws);
  await db().insert(T.members).values({ id: newId("mem"), workspaceId: ws.id, userId: user.id, role: "owner", createdAt: now() });
  return ws;
}

async function findInvite(token: string) {
  const [inv] = await db().select().from(T.invites).where(and(eq(T.invites.tokenHash, sha256(token)), gt(T.invites.expiresAt, now())));
  return inv ?? null;
}

async function loginLimit(ctx: Ctx, email?: string) {
  if (!(await rateLimit(`login:${ctx.ip}`, 10))) fail(429, "Too many attempts. Wait a minute and try again.");
  if (email && !(await rateLimit(`login-email:${email}`, 10, 5 * 60_000))) fail(429, "Too many attempts. Wait a few minutes and try again.");
}

export function mount(r: Router) {
  r.get("/api/me", async (ctx) => {
    if (!ctx.user) {
      const needsSetup = (await countUsers()) === 0;
      return json({ user: null, needsSetup, ssoConfigured: A.ssoConfigured(), signupsOpen: signupsOpen() });
    }
    const mems = await membershipsOf(ctx.user.id);
    const wss = mems.length ? await db().select({ id: T.workspaces.id, name: T.workspaces.name }).from(T.workspaces).where(inArray(T.workspaces.id, mems.map((m) => m.workspaceId))) : [];
    const names = new Map(wss.map((w) => [w.id, w.name]));
    const workspaces = mems.filter((m) => names.has(m.workspaceId)).map((m) => ({ id: m.workspaceId, name: names.get(m.workspaceId), role: m.role }));
    const ws = ctx.workspace;
    return json({
      user: A.publicUser(ctx.user), workspaces, needsSetup: false, ssoConfigured: A.ssoConfigured(), signupsOpen: signupsOpen(),
      workspace: ws && { ...workspaceView(ws), credits: await creditStatus(ws) }, role: ctx.member?.role, permissions: A.permissionsFor(ctx),
      ai: AI.status(null), providers: AI.providers(), plans: PLANS,
      roles: ws ? { ...A.BUILTIN_ROLES, ...Object.fromEntries(ws.customRoles.map((c) => [c.id, c])) } : {},
      allPermissions: A.PERMISSIONS,
    });
  });

  r.post("/api/auth/setup", async (ctx) => {
    if (!(await rateLimit(`setup:${ctx.ip}`, 5))) fail(429, "Too many attempts. Wait a minute and try again.");
    if (await countUsers()) fail(409, "Setup is already complete. Sign in instead.");
    const b = await ctx.body();
    const user = await A.createUser(b);
    const ws = await createWorkspaceFor(user, b.workspaceName || `${user.name}'s workspace`);
    await seedAgent(ws);
    await A.startSession(ctx, user);
    await audit({ ip: ctx.ip, user, workspace: ws }, "workspace.setup");
    return json({ ok: true, workspaceId: ws.id });
  });

  // Self-serve sign-up (hosted deployments). Off unless BEYOND_SIGNUPS=1.
  r.post("/api/auth/signup", async (ctx) => {
    if (!(await rateLimit(`signup:${ctx.ip}`, 5, 10 * 60_000))) fail(429, "Too many sign-ups from this network. Try again later.");
    const first = (await countUsers()) === 0;
    if (!first && !signupsOpen()) fail(403, "Sign-ups are closed. Ask a workspace admin for an invite.");
    const b = await ctx.body();
    const user = await A.createUser(b);
    const ws = await createWorkspaceFor(user, b.workspaceName || `${user.name}'s workspace`);
    await seedAgent(ws);
    await A.startSession(ctx, user);
    await audit({ ip: ctx.ip, user, workspace: ws }, first ? "workspace.setup" : "workspace.signup");
    return json({ ok: true, workspaceId: ws.id });
  });

  r.post("/api/auth/login", async (ctx) => {
    const b = await ctx.body();
    const email = String(b.email || "").trim().toLowerCase();
    await loginLimit(ctx, email);
    const user = email ? await userByEmail(email) : null;
    if (!user || !(await A.verifyPassword(String(b.password || ""), user.passwordHash))) fail(401, "Email or password is incorrect.");
    await A.startSession(ctx, user);
    for (const m of await membershipsOf(user.id)) await audit({ ip: ctx.ip, user, workspaceId: m.workspaceId }, "auth.login");
    return json({ ok: true });
  });

  // Always answers the same way, so it can't be used to find out who has an account.
  r.post("/api/auth/forgot", async (ctx) => {
    const email = String((await ctx.body()).email || "").trim().toLowerCase();
    if (!A.validEmail(email)) fail(400, "Enter a valid email address.");
    if (!mailConfigured()) fail(503, "This server can't send email yet. Ask your workspace owner for a new invite link.");
    if (!(await rateLimit(`forgot:${ctx.ip}`, 10, 10 * 60_000)) || !(await rateLimit(`forgot-email:${email}`, 3, 10 * 60_000))) fail(429, "Too many attempts. Wait a few minutes and try again.");
    background(async () => {
      const user = await userByEmail(email);
      if (!user) return;
      const token = crypto.randomBytes(32).toString("hex");
      await db().delete(T.authTokens).where(and(eq(T.authTokens.userId, user.id), eq(T.authTokens.kind, "reset")));
      await db().insert(T.authTokens).values({ id: newId("atk"), userId: user.id, kind: "reset", tokenHash: sha256(token), expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() });
      await notifyEmail(email, "Reset your Beyond password", `Someone asked to reset the password for this account.\n\nChoose a new password (the link works once, for one hour):\n${baseUrl()}/reset/${token}\n\nIf this wasn't you, ignore this email. Your password hasn't changed.`);
    }, "password reset");
    return json({ ok: true });
  });
  r.post("/api/auth/reset", async (ctx) => {
    if (!(await rateLimit(`reset:${ctx.ip}`, 10, 10 * 60_000))) fail(429, "Too many attempts. Wait a few minutes and try again.");
    const b = await ctx.body();
    A.validatePassword(b.password);
    const [t] = await db().delete(T.authTokens).where(and(eq(T.authTokens.tokenHash, sha256(String(b.token || ""))), eq(T.authTokens.kind, "reset"), gt(T.authTokens.expiresAt, now()))).returning();
    if (!t) fail(400, "This reset link has expired or was already used. Ask for a new one.");
    await db().update(T.users).set({ passwordHash: await A.hashPassword(b.password) }).where(eq(T.users.id, t.userId));
    await db().delete(T.sessions).where(eq(T.sessions.userId, t.userId));
    await audit({ ip: ctx.ip, workspaceId: null }, "auth.password_reset", t.userId);
    return json({ ok: true });
  });

  r.post("/api/auth/logout", async (ctx) => { await A.endSession(ctx); return json({ ok: true }); });

  r.put("/api/me", async (ctx) => {
    if (!ctx.user) fail(401, "Please sign in.");
    const user = ctx.user;
    const b = await ctx.body();
    const patch: Partial<User> = {};
    if (b.name && String(b.name).trim()) patch.name = String(b.name).trim().slice(0, 80);
    if (b.newPassword) {
      if (user.passwordHash && !(await A.verifyPassword(String(b.currentPassword || ""), user.passwordHash))) fail(400, "Current password is incorrect.");
      A.validatePassword(b.newPassword);
      patch.passwordHash = await A.hashPassword(b.newPassword);
    }
    await patchUser(user, patch);
    if (patch.passwordHash) {
      await db().delete(T.sessions).where(eq(T.sessions.userId, user.id));
      await A.startSession(ctx, user);
    }
    return json(A.publicUser(user));
  });

  r.post("/api/workspaces", async (ctx) => {
    if (!ctx.user) fail(401, "Please sign in.");
    if (!(await rateLimit(`ws-create:${ctx.user.id}`, 5, 3600_000))) fail(429, "You've created several workspaces recently. Try again later.");
    const b = await ctx.body();
    const ws = await createWorkspaceFor(ctx.user, b.name);
    await seedAgent(ws);
    await audit({ ip: ctx.ip, user: ctx.user, workspace: ws }, "workspace.create");
    return json({ id: ws.id });
  });

  // ---------- invites ----------
  r.post("/api/workspace/invites", async (ctx) => {
    A.requireUser(ctx, "members.manage");
    const b = await ctx.body();
    const email = String(b.email || "").trim().toLowerCase();
    if (!A.validEmail(email)) fail(400, "Enter a valid email.");
    if (!(await planAllows(ctx.workspace, "member"))) fail(402, "Your plan's member limit is reached.");
    const role = String(b.role || "member");
    if (!A.BUILTIN_ROLES[role] && !ctx.workspace.customRoles.some((c) => c.id === role)) fail(400, "Unknown role.");
    if (role === "owner" && ctx.member.role !== "owner") fail(403, "Only owners can invite owners.");
    if (!A.canGrant(ctx, role)) fail(403, "You can't invite someone with more access than your own.");
    const token = crypto.randomBytes(20).toString("hex");
    const inv = { id: newId("inv"), workspaceId: ctx.workspace.id, email, role, tokenHash: sha256(token), invitedBy: ctx.user.id, createdAt: now(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString() };
    await db().insert(T.invites).values(inv);
    await audit(ctx, "member.invite", email, { role });
    const link = `${baseUrl()}/invite/${token}`;
    const emailed = await notifyEmail(email, `Join ${ctx.workspace.name} on Beyond`, `${ctx.user.name} invited you to ${ctx.workspace.name}.\n\nAccept the invite (it expires in 14 days):\n${link}`);
    return json({ id: inv.id, link, emailed });
  });
  r.get("/api/invites/:token", async (ctx) => {
    const inv = await findInvite(ctx.params.token);
    if (!inv) fail(404, "This invite link is invalid or has expired.");
    return json({ email: inv.email, role: inv.role, workspace: (await getWorkspace(inv.workspaceId))?.name, hasAccount: !!(await userByEmail(inv.email)) });
  });
  r.post("/api/invites/:token/accept", async (ctx) => {
    const inv = await findInvite(ctx.params.token);
    if (!inv) fail(404, "This invite link is invalid or has expired.");
    let user = ctx.user;
    if (!user) {
      await loginLimit(ctx, inv.email);
      const b = await ctx.body();
      const existing = await userByEmail(inv.email);
      if (existing) {
        if (!(await A.verifyPassword(String(b.password || ""), existing.passwordHash))) fail(401, "Password is incorrect.");
        user = existing;
      } else user = await A.createUser({ email: inv.email, name: b.name, password: b.password });
      await A.startSession(ctx, user);
    }
    if (user.email !== inv.email) fail(403, `This invite is for ${inv.email}. Sign out and accept it with that account.`);
    if (!(await membership(user.id, inv.workspaceId))) {
      const target = await getWorkspace(inv.workspaceId);
      if (target && !(await planAllows(target, "member"))) fail(402, "This workspace has reached its member limit. Ask the person who invited you to upgrade.");
      await db().insert(T.members).values({ id: newId("mem"), workspaceId: inv.workspaceId, userId: user.id, role: inv.role, createdAt: now() }).onConflictDoNothing();
    }
    await db().delete(T.invites).where(eq(T.invites.id, inv.id));
    await audit({ ip: ctx.ip, user, workspaceId: inv.workspaceId }, "member.join", user.email);
    return json({ ok: true, workspaceId: inv.workspaceId });
  });

  // ---------- SSO ----------
  r.get("/auth/sso/start", async (ctx) => {
    if (!A.ssoConfigured()) fail(404, "SSO is not configured.");
    return redirect(await A.ssoStartUrl(ctx, baseUrl()));
  });
  r.get("/auth/sso/callback", async (ctx) => {
    try {
      const id = await A.ssoFinish(ctx, baseUrl(), { code: ctx.query.get("code"), state: ctx.query.get("state") });
      let user = await userByEmail(id.email);
      const domain = id.email.split("@")[1];
      if (!user) {
        const [ws] = await db().select().from(T.workspaces).where(and(sql`${T.workspaces.sso}->>'enabled' = 'true'`, sql`lower(${T.workspaces.sso}->>'allowedDomain') = ${domain}`)).orderBy(T.workspaces.createdAt).limit(1);
        const first = (await countUsers()) === 0;
        if (!ws && !first && !signupsOpen()) throw new Error(`No workspace allows sign-in for @${domain}. Ask an admin to invite you.`);
        user = await A.createUser({ email: id.email, name: id.name, sso: { sub: id.sub } });
        if (ws) await db().insert(T.members).values({ id: newId("mem"), workspaceId: ws.id, userId: user.id, role: ws.sso.defaultRole || "member", createdAt: now() });
        else await seedAgent(await createWorkspaceFor(user, `${user.name}'s workspace`));
      } else if (!user.sso) {
        await patchUser(user, { sso: { sub: id.sub } });
      }
      await A.startSession(ctx, user);
      return redirect("/app");
    } catch (e) {
      return redirect("/login?error=" + encodeURIComponent((e as Error).message));
    }
  });
}

