// Google account connection (OAuth 2.0) and an authorised API client with token refresh.
import { and, eq } from "drizzle-orm";
import { db, T } from "../repo";
import { now, newId, publicBase } from "../util";

export type Connection = typeof T.connections.$inferSelect;
export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const AUTH = () => process.env.GOOGLE_OAUTH_BASE || "https://oauth2.googleapis.com";
const API = () => process.env.GOOGLE_API_BASE || "https://www.googleapis.com";
export const googleRedirect = () => `${publicBase()}/auth/connect/google/callback`;

// The narrowest scopes that let an agent see free/busy, list calendars and manage the events it creates.
const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.freebusy", "https://www.googleapis.com/auth/calendar.calendarlist.readonly"];

export function googleAuthUrl(state: string) {
  return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: googleRedirect(), response_type: "code", scope: SCOPES.join(" "),
    access_type: "offline", prompt: "consent select_account", include_granted_scopes: "true", state,
  });
}

async function token(form: Record<string, string>) {
  const r = await fetch(`${AUTH()}/token`, { method: "POST", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...form }) });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error_description || d.error || `Google sign-in failed (${r.status})`), { code: d.error });
  return d;
}

export async function googleFinish(workspaceId: string, userId: string, code: string) {
  const d = await token({ grant_type: "authorization_code", code, redirect_uri: googleRedirect() });
  const granted = String(d.scope || "");
  if (!granted.includes("calendar.events")) throw new Error("Calendar access wasn't granted. Connect again and leave the calendar boxes ticked.");
  if (!d.refresh_token) throw new Error("Google didn't return a long-lived sign-in. Remove Beyond under myaccount.google.com/permissions and connect again.");
  const claims = JSON.parse(Buffer.from(String(d.id_token || "").split(".")[1] || "", "base64url").toString("utf8") || "{}"); // straight from Google over TLS
  const account = String(claims.email || "Google account").toLowerCase();
  return saveConnection({ workspaceId, provider: "google", account, scopes: granted, createdBy: userId, tokens: { accessToken: d.access_token, refreshToken: d.refresh_token, expiresAt: Date.now() + (d.expires_in - 60) * 1000 } });
}

export async function saveConnection(c: Pick<Connection, "workspaceId" | "provider" | "account" | "tokens"> & Partial<Connection>) {
  const set = { tokens: c.tokens, assets: c.assets || [], scopes: c.scopes || "", status: "ok", error: null, updatedAt: now() };
  const [row] = await db().insert(T.connections).values({ id: newId("con"), workspaceId: c.workspaceId, provider: c.provider, account: c.account, createdBy: c.createdBy || null, createdAt: now(), ...set })
    .onConflictDoUpdate({ target: [T.connections.workspaceId, T.connections.provider, T.connections.account], set }).returning();
  return row;
}

export async function getConnection(id: string, workspaceId: string) {
  return (await db().select().from(T.connections).where(and(eq(T.connections.id, id), eq(T.connections.workspaceId, workspaceId))))[0] ?? null;
}

async function markBroken(c: Connection, error: string) {
  Object.assign(c, { status: "reconnect", error });
  await db().update(T.connections).set({ status: "reconnect", error, updatedAt: now() }).where(eq(T.connections.id, c.id));
}

const refreshing = new Map<string, Promise<string>>();
async function accessToken(c: Connection) {
  if (c.tokens.accessToken && (c.tokens.expiresAt || 0) > Date.now()) return c.tokens.accessToken;
  let p = refreshing.get(c.id);
  if (!p) {
    p = (async () => {
      try {
        const d = await token({ grant_type: "refresh_token", refresh_token: c.tokens.refreshToken || "" });
        const tokens = { ...c.tokens, accessToken: d.access_token as string, expiresAt: Date.now() + (d.expires_in - 60) * 1000 };
        c.tokens = tokens;
        await db().update(T.connections).set({ tokens, status: "ok", error: null, updatedAt: now() }).where(eq(T.connections.id, c.id));
        return tokens.accessToken;
      } catch (e: any) {
        if (e.code === "invalid_grant") { await markBroken(c, "Google access was removed or expired. Connect the account again."); throw new Error("The Google account needs to be reconnected."); }
        throw e;
      }
    })().finally(() => refreshing.delete(c.id));
    refreshing.set(c.id, p);
  }
  return p;
}

export async function gapi<R = any>(c: Connection, path: string, init: { method?: string; body?: unknown } = {}): Promise<R> {
  const r = await fetch(`${API()}${path}`, {
    method: init.method || "GET", signal: AbortSignal.timeout(15_000),
    headers: { authorization: `Bearer ${await accessToken(c)}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (r.status === 204) return null as R;
  const d: any = await r.json().catch(() => ({}));
  if (r.status === 401) await markBroken(c, "Google rejected the saved sign-in. Connect the account again.");
  if (!r.ok) throw Object.assign(new Error(d.error?.message || `Google returned HTTP ${r.status}`), { status: r.status });
  return d as R;
}

export async function googleRevoke(c: Connection) {
  const t = c.tokens.refreshToken || c.tokens.accessToken;
  if (t) await fetch(`${AUTH()}/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t }) }).catch(() => {});
}

export const listCalendars = async (c: Connection) =>
  ((await gapi(c, "/calendar/v3/users/me/calendarList?minAccessRole=writer&maxResults=100")).items || []).map((x: any) => ({ id: x.id as string, name: (x.summaryOverride || x.summary) as string, primary: !!x.primary, timezone: x.timeZone as string }));
