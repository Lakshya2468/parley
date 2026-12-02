// Accounts, sessions, roles/permissions, API keys and OIDC single sign-on.
import crypto from "node:crypto";
import * as S from "./store.js";
import { fail, parseCookies, setCookie } from "./http.js";

const SESSION_DAYS = 30;
const COOKIE = "pl_session";
const SECURE = /^https:/.test(process.env.PUBLIC_URL || "");

// ---------- passwords ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
export function verifyPassword(pw, stored) {
  if (!stored?.startsWith("scrypt$")) return false;
  const [, salt, hash] = stored.split("$");
  const got = crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(got, Buffer.from(hash, "hex"));
}
export function validatePassword(pw) {
  if (typeof pw !== "string" || pw.length < 8) fail(400, "Password must be at least 8 characters.");
}

// ---------- users & sessions ----------
export const publicUser = (u) => u && { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt, sso: !!u.sso };

export function createUser({ email, name, password, sso }) {
  email = String(email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "Enter a valid email address.");
  if (S.one("users", (u) => u.email === email)) fail(409, "An account with that email already exists.");
  if (!sso) validatePassword(password);
  return S.insert("users", {
    id: S.newId("usr"), email, name: String(name || email.split("@")[0]).slice(0, 80),
    passwordHash: password ? hashPassword(password) : null, sso: sso || null, createdAt: S.now(),
  });
}

export function startSession(res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  S.insert("sessions", { id: S.newId("ses"), tokenHash: sha256(token), userId: user.id, expiresAt: Date.now() + SESSION_DAYS * 864e5, createdAt: S.now() });
  setCookie(res, COOKIE, token, { maxAge: SESSION_DAYS * 86400, secure: SECURE });
  S.remove("sessions", (s) => s.expiresAt < Date.now());
}

export function endSession(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) S.remove("sessions", (s) => s.tokenHash === sha256(token));
  setCookie(res, COOKIE, "", { maxAge: 0, secure: SECURE });
}

export function userFromRequest(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const s = S.one("sessions", (x) => x.tokenHash === sha256(token));
  if (!s || s.expiresAt < Date.now()) return null;
  return S.get("users", s.userId);
}

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

// ---------- roles & permissions ----------
export const PERMISSIONS = {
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
export const BUILTIN_ROLES = {
  owner: { name: "Owner", permissions: ALL },
  admin: { name: "Admin", permissions: ALL.filter((p) => p !== "billing.manage") },
  member: { name: "Builder", permissions: ["agents.view", "agents.manage", "knowledge.manage", "inbox.view", "inbox.reply", "leads.view", "analytics.view"] },
  support: { name: "Support agent", permissions: ["agents.view", "inbox.view", "inbox.reply", "leads.view"] },
  viewer: { name: "Viewer", permissions: ["agents.view", "inbox.view", "analytics.view"] },
};

export function roleDef(workspace, role) {
  return BUILTIN_ROLES[role] || workspace.customRoles.find((r) => r.id === role) || { name: role, permissions: [] };
}

export function membership(userId, workspaceId) {
  return S.one("members", (m) => m.userId === userId && m.workspaceId === workspaceId);
}

export function can(ctx, perm) {
  if (ctx.apiKey) return true; // API keys act with full workspace access
  if (!ctx.member) return false;
  return roleDef(ctx.workspace, ctx.member.role).permissions.includes(perm);
}

export function require(ctx, perm) {
  if (!ctx.user && !ctx.apiKey) fail(401, "Please sign in.");
  if (!ctx.workspace) fail(400, "No workspace selected.");
  if (perm && !can(ctx, perm)) fail(403, `You don't have permission to do that (${PERMISSIONS[perm] || perm}).`);
}

export function permissionsFor(ctx) {
  if (!ctx.member) return [];
  return roleDef(ctx.workspace, ctx.member.role).permissions;
}

// ---------- API keys ----------
export function createApiKey(workspaceId, name, userId) {
  const raw = "prl_" + crypto.randomBytes(24).toString("hex");
  const key = S.insert("apiKeys", { id: S.newId("key"), workspaceId, name: (name || "API key").slice(0, 60), prefix: raw.slice(0, 10), hash: sha256(raw), createdBy: userId, createdAt: S.now(), lastUsedAt: null });
  return { key, raw };
}
export function apiKeyFromRequest(req) {
  const h = req.headers.authorization || "";
  const raw = h.startsWith("Bearer ") ? h.slice(7).trim() : req.headers["x-api-key"];
  if (!raw || !String(raw).startsWith("prl_")) return null;
  const k = S.one("apiKeys", (x) => x.hash === sha256(String(raw)));
  if (k) { k.lastUsedAt = S.now(); S.touch(); }
  return k;
}

// ---------- OIDC single sign-on (Okta, Azure AD/Entra, Google Workspace, Auth0…) ----------
export const ssoConfigured = () => !!(process.env.OIDC_ISSUER && process.env.OIDC_CLIENT_ID && process.env.OIDC_CLIENT_SECRET);
let discovery = null;
async function oidc() {
  if (!discovery) {
    const r = await fetch(process.env.OIDC_ISSUER.replace(/\/$/, "") + "/.well-known/openid-configuration");
    if (!r.ok) throw new Error("OIDC discovery failed");
    discovery = await r.json();
  }
  return discovery;
}
const pendingSso = new Map(); // state -> { nonce, verifier, at }

export async function ssoStartUrl(baseUrl) {
  const d = await oidc();
  const state = crypto.randomBytes(16).toString("hex");
  const nonce = crypto.randomBytes(16).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  pendingSso.set(state, { nonce, verifier, at: Date.now() });
  const u = new URL(d.authorization_endpoint);
  u.search = new URLSearchParams({
    response_type: "code", client_id: process.env.OIDC_CLIENT_ID, redirect_uri: baseUrl + "/auth/sso/callback",
    scope: "openid email profile", state, nonce, code_challenge: challenge, code_challenge_method: "S256",
  });
  return u.toString();
}

export async function ssoFinish(baseUrl, { code, state }) {
  const p = pendingSso.get(state);
  pendingSso.delete(state);
  if (!p || Date.now() - p.at > 10 * 60_000) fail(400, "Sign-in link expired. Try again.");
  const d = await oidc();
  const r = await fetch(d.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: baseUrl + "/auth/sso/callback", client_id: process.env.OIDC_CLIENT_ID, client_secret: process.env.OIDC_CLIENT_SECRET, code_verifier: p.verifier }),
  });
  if (!r.ok) fail(400, "SSO token exchange failed.");
  const { id_token } = await r.json();
  const claims = await verifyIdToken(id_token, d);
  if (claims.nonce !== p.nonce) fail(400, "SSO nonce mismatch.");
  if (!claims.email || claims.email_verified === false) fail(403, "Your identity provider didn't return a verified email.");
  return { email: String(claims.email).toLowerCase(), name: claims.name || claims.given_name || "", sub: claims.sub };
}

async function verifyIdToken(token, d) {
  const [h, p, sig] = token.split(".");
  const header = JSON.parse(Buffer.from(h, "base64url"));
  const claims = JSON.parse(Buffer.from(p, "base64url"));
  const jwks = await (await fetch(d.jwks_uri)).json();
  const jwk = jwks.keys.find((k) => k.kid === header.kid) || jwks.keys[0];
  const algs = { RS256: "RSA-SHA256", ES256: "SHA256" };
  if (!algs[header.alg]) fail(400, `Unsupported SSO token algorithm ${header.alg}`);
  const ok = crypto.verify(algs[header.alg], Buffer.from(`${h}.${p}`), { key: crypto.createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  if (!ok) fail(400, "SSO token signature is invalid.");
  const iss = process.env.OIDC_ISSUER.replace(/\/$/, "");
  if (claims.iss.replace(/\/$/, "") !== iss) fail(400, "SSO token issuer mismatch.");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(process.env.OIDC_CLIENT_ID)) fail(400, "SSO token audience mismatch.");
  if (claims.exp * 1000 < Date.now()) fail(400, "SSO token expired.");
  return claims;
}
