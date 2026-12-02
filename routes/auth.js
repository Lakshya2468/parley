// Accounts: first-run setup, login, invites, SSO, profile, workspaces.
import crypto from "node:crypto";
import * as S from "../lib/store.js";
import * as A from "../lib/auth.js";
import * as AI from "../lib/ai/index.js";
import { readJson, json, fail, rateLimit } from "../lib/http.js";
import { newWorkspace, newAgent } from "../lib/models.js";
import { audit, PLANS, creditStatus, planAllows } from "../lib/platform.js";
import { addSource } from "../lib/knowledge.js";

export const baseUrl = (req) => (process.env.PUBLIC_URL || `http://${req.headers.host}`).replace(/\/$/, "");

function claimOrphans(ws) {
  // Data created before accounts existed (or seeded) joins the first workspace.
  for (const a of S.all("agents")) if (!a.workspaceId) a.workspaceId = ws.id;
  for (const c of S.all("conversations")) if (!c.workspaceId) c.workspaceId = S.get("agents", c.agentId)?.workspaceId || ws.id;
  if (!S.find("agents", (a) => a.workspaceId === ws.id).length) seedAgent(ws);
  S.touch();
}

export function seedAgent(ws) {
  const a = S.insert("agents", newAgent(ws.id, { name: "Parley Guide" }));
  Object.assign(a.appearance, {
    displayName: "Parley Guide",
    welcome: "Hi! I'm the Parley guide. Ask me how Parley works, pricing, or how to embed an agent.",
    starters: ["How do I add Parley to my site?", "What can I train it on?", "Can I talk to a human?"],
    bubbleLabel: "Questions? Ask me",
  });
  const qa = [
    ["How do I add Parley to my website?", "Open your agent, go to **Channels → Website** and copy the script tag. Paste it before `</body>` on any page. A chat bubble appears in the corner."],
    ["How much does Parley cost?", "Parley is free to self-host. You only pay for the AI provider's API usage, and Gemini has a free tier."],
    ["What can I train an agent on?", "Pasted text, files (PDF, Word, Markdown, CSV, HTML), single web pages, whole websites via crawl, Notion pages, and hand-written Q&A pairs."],
    ["Does the agent make things up?", "With **Strict knowledge** on, the agent only answers from your content and says when it doesn't know."],
    ["Can the agent take actions?", "Yes: hand off to a human, capture leads, book meetings, call your own APIs, look up Shopify orders, manage Stripe subscriptions and more, with confirmation for risky steps."],
  ];
  for (const [question, answer] of qa) addSource(a, { type: "qa", title: question, question, answer });
  return a;
}

function createWorkspaceFor(user, name) {
  const ws = S.insert("workspaces", newWorkspace(name));
  S.insert("members", { id: S.newId("mem"), workspaceId: ws.id, userId: user.id, role: "owner", createdAt: S.now() });
  return ws;
}

export function mount(r) {
  r.get("/api/me", (ctx) => {
    const needsSetup = S.all("users").length === 0;
    if (!ctx.user) return json(ctx.res, 200, { user: null, needsSetup, ssoConfigured: A.ssoConfigured() });
    const workspaces = S.find("members", (m) => m.userId === ctx.user.id).map((m) => {
      const w = S.get("workspaces", m.workspaceId);
      return w && { id: w.id, name: w.name, role: m.role };
    }).filter(Boolean);
    const ws = ctx.workspace;
    return json(ctx.res, 200, {
      user: A.publicUser(ctx.user), workspaces, needsSetup: false, ssoConfigured: A.ssoConfigured(),
      workspace: ws && { ...ws, credits: creditStatus(ws) }, role: ctx.member?.role, permissions: A.permissionsFor(ctx),
      ai: AI.status(null), providers: AI.providers(), plans: PLANS,
      roles: ws ? { ...Object.fromEntries(Object.entries(A.BUILTIN_ROLES).map(([k, v]) => [k, v])), ...Object.fromEntries(ws.customRoles.map((c) => [c.id, c])) } : {},
      allPermissions: A.PERMISSIONS,
    });
  });

  r.post("/api/auth/setup", async (ctx) => {
    if (S.all("users").length) fail(409, "Setup is already complete. Sign in instead.");
    const b = await readJson(ctx.req);
    const user = A.createUser(b);
    const ws = createWorkspaceFor(user, b.workspaceName || `${user.name}'s workspace`);
    claimOrphans(ws);
    A.startSession(ctx.res, user);
    audit({ ...ctx, user, workspace: ws }, "workspace.setup");
    return json(ctx.res, 200, { ok: true, workspaceId: ws.id });
  });

  r.post("/api/auth/login", async (ctx) => {
    if (!rateLimit(`login:${ctx.ip}`, 10)) fail(429, "Too many attempts. Wait a minute and try again.");
    const b = await readJson(ctx.req);
    const user = S.one("users", (u) => u.email === String(b.email || "").trim().toLowerCase());
    if (!user || !A.verifyPassword(String(b.password || ""), user.passwordHash)) fail(401, "Email or password is incorrect.");
    A.startSession(ctx.res, user);
    for (const m of S.find("members", (x) => x.userId === user.id)) audit({ ...ctx, user, workspaceId: m.workspaceId }, "auth.login");
    return json(ctx.res, 200, { ok: true });
  });

  r.post("/api/auth/logout", (ctx) => { A.endSession(ctx.req, ctx.res); return json(ctx.res, 200, { ok: true }); });

  r.put("/api/me", async (ctx) => {
    if (!ctx.user) fail(401, "Please sign in.");
    const b = await readJson(ctx.req);
    if (b.name) ctx.user.name = String(b.name).slice(0, 80);
    if (b.newPassword) {
      if (ctx.user.passwordHash && !A.verifyPassword(String(b.currentPassword || ""), ctx.user.passwordHash)) fail(400, "Current password is incorrect.");
      A.validatePassword(b.newPassword);
      ctx.user.passwordHash = A.hashPassword(b.newPassword);
      S.remove("sessions", (s) => s.userId === ctx.user.id);
      A.startSession(ctx.res, ctx.user);
    }
    S.touch();
    return json(ctx.res, 200, A.publicUser(ctx.user));
  });

  r.post("/api/workspaces", async (ctx) => {
    if (!ctx.user) fail(401, "Please sign in.");
    const b = await readJson(ctx.req);
    const ws = createWorkspaceFor(ctx.user, b.name);
    seedAgent(ws);
    audit({ ...ctx, workspace: ws }, "workspace.create");
    return json(ctx.res, 200, { id: ws.id });
  });

  // ---------- invites ----------
  r.post("/api/workspace/invites", async (ctx) => {
    A.require(ctx, "members.manage");
    const b = await readJson(ctx.req);
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "Enter a valid email.");
    if (!planAllows(ctx.workspace, "member")) fail(402, "Your plan's member limit is reached.");
    const role = b.role || "member";
    if (role === "owner" && ctx.member.role !== "owner") fail(403, "Only owners can invite owners.");
    const token = crypto.randomBytes(20).toString("hex");
    const inv = S.insert("invites", { id: S.newId("inv"), workspaceId: ctx.workspace.id, email, role, tokenHash: A.sha256(token), invitedBy: ctx.user.id, createdAt: S.now(), expiresAt: Date.now() + 14 * 864e5 });
    audit(ctx, "member.invite", email, { role });
    return json(ctx.res, 200, { id: inv.id, link: `${baseUrl(ctx.req)}/invite/${token}` });
  });
  r.get("/api/invites/:token", (ctx) => {
    const inv = S.one("invites", (i) => i.tokenHash === A.sha256(ctx.params.token) && i.expiresAt > Date.now());
    if (!inv) fail(404, "This invite link is invalid or has expired.");
    return json(ctx.res, 200, { email: inv.email, role: inv.role, workspace: S.get("workspaces", inv.workspaceId)?.name, hasAccount: !!S.one("users", (u) => u.email === inv.email) });
  });
  r.post("/api/invites/:token/accept", async (ctx) => {
    const inv = S.one("invites", (i) => i.tokenHash === A.sha256(ctx.params.token) && i.expiresAt > Date.now());
    if (!inv) fail(404, "This invite link is invalid or has expired.");
    let user = ctx.user;
    if (!user) {
      const b = await readJson(ctx.req);
      const existing = S.one("users", (u) => u.email === inv.email);
      if (existing) {
        if (!A.verifyPassword(String(b.password || ""), existing.passwordHash)) fail(401, "Password is incorrect.");
        user = existing;
      } else user = A.createUser({ email: inv.email, name: b.name, password: b.password });
      A.startSession(ctx.res, user);
    }
    if (user.email !== inv.email) fail(403, `This invite is for ${inv.email}. Sign out and accept it with that account.`);
    if (!A.membership(user.id, inv.workspaceId)) S.insert("members", { id: S.newId("mem"), workspaceId: inv.workspaceId, userId: user.id, role: inv.role, createdAt: S.now() });
    S.remove("invites", (i) => i.id === inv.id);
    audit({ ...ctx, user, workspaceId: inv.workspaceId }, "member.join", user.email);
    return json(ctx.res, 200, { ok: true, workspaceId: inv.workspaceId });
  });

  // ---------- SSO ----------
  r.get("/auth/sso/start", async (ctx) => {
    if (!A.ssoConfigured()) fail(404, "SSO is not configured.");
    const url = await A.ssoStartUrl(baseUrl(ctx.req));
    ctx.res.writeHead(302, { location: url }); ctx.res.end();
  });
  r.get("/auth/sso/callback", async (ctx) => {
    try {
      const id = await A.ssoFinish(baseUrl(ctx.req), { code: ctx.query.get("code"), state: ctx.query.get("state") });
      let user = S.one("users", (u) => u.email === id.email);
      const domain = id.email.split("@")[1];
      if (!user) {
        const ws = S.all("workspaces").find((w) => w.sso?.enabled && w.sso.allowedDomain?.toLowerCase() === domain);
        if (!ws) throw new Error(`No workspace allows sign-in for @${domain}. Ask an admin to invite you.`);
        user = A.createUser({ email: id.email, name: id.name, sso: { sub: id.sub } });
        S.insert("members", { id: S.newId("mem"), workspaceId: ws.id, userId: user.id, role: ws.sso.defaultRole || "member", createdAt: S.now() });
      }
      A.startSession(ctx.res, user);
      ctx.res.writeHead(302, { location: "/app" }); ctx.res.end();
    } catch (e) {
      ctx.res.writeHead(302, { location: "/login?error=" + encodeURIComponent(e.message) }); ctx.res.end();
    }
  });
}
