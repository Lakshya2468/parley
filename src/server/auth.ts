// Accounts, sessions, roles/permissions, API keys and OIDC single sign-on.
import crypto from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { db, T, type User, type Workspace, type Member, type ApiKey } from "./repo";
import { fail, type Ctx, parseCookies } from "./http";
import { newId, now, sha256, publicBase } from "./util";

const SESSION_DAYS = 30;
export const SESSION_COOKIE = "pl_session";
const SSO_COOKIE = "pl_sso";
export const secureCookies = () => /^https:/.test(publicBase()) || process.env.NODE_ENV === "production";

// ---------- passwords ----------
const SCRYPT = { N: 16384, r: 8, p: 1 };
const scrypt = (pw: string, salt: Buffer) => new Promise<Buffer>((res, rej) => crypto.scrypt(pw, salt, 64, SCRYPT, (e, k) => (e ? rej(e) : res(k))));
export async function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scrypt(pw, salt)).toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string | null | undefined) {
  if (!stored?.startsWith("scrypt$")) { await scrypt(pw, Buffer.alloc(16)); return false; } // same time whether or not the account exists
  const [, salt, hash] = stored.split("$");
  const got = await scrypt(pw, Buffer.from(salt, "hex"));
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
export function validatePassword(pw: unknown): asserts pw is string {
  if (typeof pw !== "string" || pw.length < 8) fail(400, "Password must be at least 8 characters.");
  if (pw.length > 200) fail(400, "Password is too long.");
}

// ---------- users & sessions ----------
export const publicUser = (u: User | null) => u && { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt, sso: !!u.sso };
export const validEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 254;

export async function createUser({ email, name, password, sso }: { email?: string; name?: string; password?: string; sso?: { sub: string } | null }) {
  const em = String(email || "").trim().toLowerCase();
  if (!validEmail(em)) fail(400, "Enter a valid email address.");
  if ((await db().select({ id: T.users.id }).from(T.users).where(eq(T.users.email, em))).length) fail(409, "An account with that email already exists.");
  if (!sso) validatePassword(password);
  const user: User = {
    id: newId("usr"), email: em, name: String(name || em.split("@")[0]).trim().slice(0, 80) || em.split("@")[0],
    passwordHash: password ? await hashPassword(password) : null, sso: sso || null, createdAt: now(),
  };
  try { await db().insert(T.users).values(user); }
  catch { fail(409, "An account with that email already exists."); }
  return user;
}

export async function startSession(ctx: Ctx, user: User) {
  const token = crypto.randomBytes(32).toString("hex");
  await db().insert(T.sessions).values({ id: newId("ses"), tokenHash: sha256(token), userId: user.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5).toISOString() });
  ctx.cookies.push({ name: SESSION_COOKIE, value: token, maxAge: SESSION_DAYS * 86400, secure: secureCookies() });
  await db().delete(T.sessions).where(and(eq(T.sessions.userId, user.id), lt(T.sessions.expiresAt, now())));
}

export async function endSession(ctx: Ctx) {
  const token = parseCookies(ctx.req.headers.get("cookie"))[SESSION_COOKIE];
  if (token) await db().delete(T.sessions).where(eq(T.sessions.tokenHash, sha256(token)));
  ctx.cookies.push({ name: SESSION_COOKIE, value: "", maxAge: 0, secure: secureCookies() });
}

export async function sessionFromRequest(req: Request) {
  const token = parseCookies(req.headers.get("cookie"))[SESSION_COOKIE];
  if (!token) return null;
  const [row] = await db().select({ s: T.sessions, u: T.users }).from(T.sessions).innerJoin(T.users, eq(T.users.id, T.sessions.userId))
    .where(and(eq(T.sessions.tokenHash, sha256(token)), gt(T.sessions.expiresAt, now())));
  return row ? { session: row.s, user: row.u } : null;
}

// ---------- roles & permissions ----------
export const PERMISSIONS: Record<string, string> = {
  "agents.view": "View agents",
  "agents.manage": "Create and edit agents, procedures and actions",
  "knowledge.manage": "Add and remove knowledge",
  "inbox.view": "View conversations",
  "inbox.reply": "Reply to and manage tickets",
  "leads.view": "View leads and contacts",
  "analytics.view": "View analytics",
  "settings.manage": "Manage workspace settings, channels and integrations",
  "members.manage": "Invite and manage members",
  "billing.manage": "Manage plan and billing",
  "api.manage": "Manage API keys and webhooks",
  "audit.view": "View the audit log",
};
const ALL = Object.keys(PERMISSIONS);
export const BUILTIN_ROLES: Record<string, { name: string; permissions: string[] }> = {
  owner: { name: "Owner", permissions: ALL },
  admin: { name: "Admin", permissions: ALL.filter((p) => p !== "billing.manage") },
  member: { name: "Builder", permissions: ["agents.view", "agents.manage", "knowledge.manage", "inbox.view", "inbox.reply", "leads.view", "analytics.view"] },
  support: { name: "Support agent", permissions: ["agents.view", "inbox.view", "inbox.reply", "leads.view"] },
  viewer: { name: "Viewer", permissions: ["agents.view", "inbox.view", "analytics.view"] },
};

export function roleDef(workspace: Workspace, role: string) {
  return BUILTIN_ROLES[role] || workspace.customRoles.find((r) => r.id === role) || { name: role, permissions: [] };
}

export function can(ctx: { apiKey?: ApiKey | null; member?: Member | null; workspace?: Workspace | null }, perm: string) {
  if (ctx.apiKey) return true; // API keys act with full workspace access
  if (!ctx.member || !ctx.workspace) return false;
  return roleDef(ctx.workspace, ctx.member.role).permissions.includes(perm);
}

/** Nobody can hand out more access than they have. */
export function canGrant(ctx: Ctx, role: string) {
  if (ctx.member?.role === "owner") return true;
  return !!ctx.workspace && roleDef(ctx.workspace, role).permissions.every((p) => can(ctx, p));
}

/** Throws unless the request is signed in, has a workspace, and holds `perm`. */
export function requirePerm(ctx: Ctx, perm?: string): asserts ctx is Ctx & { workspace: Workspace } {
  if (!ctx.user && !ctx.apiKey) fail(401, "Please sign in.");
  if (!ctx.workspace) fail(400, "No workspace selected.");
  if (perm && !can(ctx, perm)) fail(403, `You don't have permission to do that (${PERMISSIONS[perm] || perm}).`);
}
/** Signed-in dashboard user with a workspace. */
export function requireUser(ctx: Ctx, perm?: string): asserts ctx is Ctx & { workspace: Workspace; user: User; member: Member } {
  requirePerm(ctx, perm);
  if (!ctx.user || !ctx.member) fail(401, "Please sign in.");
}

export function permissionsFor(ctx: Ctx) {
  if (!ctx.member || !ctx.workspace) return [];
  return roleDef(ctx.workspace, ctx.member.role).permissions;
}

// ---------- API keys ----------
export async function createApiKey(workspaceId: string, name: string | undefined, userId: string) {
  const raw = "byd_" + crypto.randomBytes(24).toString("hex");
  const key: ApiKey = { id: newId("key"), workspaceId, name: String(name || "API key").slice(0, 60), prefix: raw.slice(0, 10), hash: sha256(raw), createdBy: userId, createdAt: now(), lastUsedAt: null };
  await db().insert(T.apiKeys).values(key);
  return { key, raw };
}
export async function apiKeyFromRequest(req: Request) {
  const h = req.headers.get("authorization") || "";
  const raw = h.startsWith("Bearer ") ? h.slice(7).trim() : req.headers.get("x-api-key");
  if (!raw || !/^(byd|prl)_/.test(String(raw))) return null; // prl_ keys predate the rename
  const [k] = await db().select().from(T.apiKeys).where(eq(T.apiKeys.hash, sha256(String(raw))));
  if (k && (!k.lastUsedAt || Date.now() - new Date(k.lastUsedAt).getTime() > 60_000)) {
    k.lastUsedAt = now();
    await db().update(T.apiKeys).set({ lastUsedAt: k.lastUsedAt }).where(eq(T.apiKeys.id, k.id)).catch(() => {});
  }
  return k ?? null;
}

// ---------- OIDC single sign-on (Okta, Entra ID, Google Workspace, Auth0…) ----------
// With only GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set, the same flow gives "Continue with Google".
const sso = () => process.env.OIDC_ISSUER
  ? { issuer: process.env.OIDC_ISSUER, id: process.env.OIDC_CLIENT_ID || "", secret: process.env.OIDC_CLIENT_SECRET || "", label: "single sign-on" }
  : { issuer: "https://accounts.google.com", id: process.env.GOOGLE_CLIENT_ID || "", secret: process.env.GOOGLE_CLIENT_SECRET || "", label: "Google" };
export const ssoConfigured = () => !!(sso().id && sso().secret);
export const ssoLabel = () => sso().label;
let discovery: any = null;
async function oidc() {
  if (!discovery) {
    const r = await fetch(sso().issuer.replace(/\/$/, "") + "/.well-known/openid-configuration");
    if (!r.ok) throw new Error("OIDC discovery failed");
    discovery = await r.json();
  }
  return discovery;
}

// Pending sign-in state lives in a short-lived signed cookie (works across serverless instances).
const ssoKey = () => sha256("beyond-sso:" + sso().secret);
function sign(data: object) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${body}.${crypto.createHmac("sha256", ssoKey()).update(body).digest("base64url")}`;
}
function unsign(v: string | undefined): any {
  if (!v) return null;
  const [body, sig] = v.split(".");
  const want = crypto.createHmac("sha256", ssoKey()).update(body || "").digest("base64url");
  if (!sig || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
}

export async function ssoStartUrl(ctx: Ctx, baseUrl: string) {
  const d = await oidc();
  const state = crypto.randomBytes(16).toString("hex");
  const nonce = crypto.randomBytes(16).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  ctx.cookies.push({ name: SSO_COOKIE, value: sign({ state, nonce, verifier, at: Date.now() }), maxAge: 600, secure: secureCookies() });
  const u = new URL(d.authorization_endpoint);
  u.search = new URLSearchParams({
    response_type: "code", client_id: sso().id, redirect_uri: baseUrl + "/auth/sso/callback",
    scope: "openid email profile", state, nonce, code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  return u.toString();
}

export async function ssoFinish(ctx: Ctx, baseUrl: string, { code, state }: { code: string | null; state: string | null }) {
  const p = unsign(parseCookies(ctx.req.headers.get("cookie"))[SSO_COOKIE]);
  ctx.cookies.push({ name: SSO_COOKIE, value: "", maxAge: 0, secure: secureCookies() });
  if (!p || p.state !== state || Date.now() - p.at > 10 * 60_000) fail(400, "Sign-in link expired. Try again.");
  const d = await oidc();
  const r = await fetch(d.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: code || "", redirect_uri: baseUrl + "/auth/sso/callback", client_id: sso().id, client_secret: sso().secret, code_verifier: p.verifier }),
  });
  if (!r.ok) fail(400, "SSO token exchange failed.");
  const { id_token } = await r.json();
  const claims = await verifyIdToken(id_token, d);
  if (claims.nonce !== p.nonce) fail(400, "SSO nonce mismatch.");
  if (!claims.email || claims.email_verified === false) fail(403, "Your identity provider didn't return a verified email.");
  return { email: String(claims.email).toLowerCase(), name: claims.name || claims.given_name || "", sub: claims.sub as string };
}

async function verifyIdToken(token: string, d: any) {
  const [h, p, sig] = String(token || "").split(".");
  if (!h || !p || !sig) fail(400, "SSO token is malformed.");
  const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
  const claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  const jwks = await (await fetch(d.jwks_uri)).json();
  const jwk = jwks.keys.find((k: any) => k.kid === header.kid) || jwks.keys[0];
  const algs: Record<string, string> = { RS256: "RSA-SHA256", ES256: "SHA256" };
  if (!algs[header.alg]) fail(400, `Unsupported SSO token algorithm ${header.alg}`);
  const ok = crypto.verify(algs[header.alg], Buffer.from(`${h}.${p}`), { key: crypto.createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  if (!ok) fail(400, "SSO token signature is invalid.");
  const iss = sso().issuer.replace(/\/$/, "");
  if (String(claims.iss).replace(/\/$/, "") !== iss) fail(400, "SSO token issuer mismatch.");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(sso().id)) fail(400, "SSO token audience mismatch.");
  if (claims.exp * 1000 < Date.now()) fail(400, "SSO token expired.");
  return claims;
}
