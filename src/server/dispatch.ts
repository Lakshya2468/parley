// Turns a Next.js route-handler Request into our router's Ctx, runs it, and maps errors.
// Every API path from the original server is kept exactly (/api/*, /api/v1/*, /mcp, /channels/*, /webhooks/*, /auth/sso/*).
import "server-only";
import { getDb } from "./db";
import * as A from "./auth";
import { createRouter, HttpError, json, readRawBody, parseBody, clientIp, serializeCookie, type Ctx } from "./http";
import { membership, membershipsOf, getWorkspace } from "./repo";
import * as authRoutes from "./routes/auth";
import * as dashRoutes from "./routes/dashboard";
import * as publicRoutes from "./routes/public";
import * as v1Routes from "./routes/v1";
import * as connectRoutes from "./routes/connect";
import * as mcp from "./mcp";
import * as slack from "./channels/slack";
import * as meta from "./channels/meta";
import * as telegram from "./channels/telegram";
import * as twilio from "./channels/twilio";
import * as email from "./channels/email";

const g = globalThis as unknown as { __beyondRouter?: ReturnType<typeof createRouter> };
function router() {
  if (!g.__beyondRouter) {
    const r = createRouter();
    for (const m of [authRoutes, dashRoutes, connectRoutes, publicRoutes, v1Routes, mcp, slack, meta, telegram, twilio, email]) m.mount(r);
    dashRoutes.mountStripe(r);
    g.__beyondRouter = r;
  }
  return g.__beyondRouter;
}

async function resolveWorkspace(ctx: Ctx) {
  if (ctx.apiKey) return getWorkspace(ctx.apiKey.workspaceId);
  if (!ctx.user) return null;
  // EventSource can't set headers, so the live-events stream passes ?ws= instead.
  const wanted = ctx.req.headers.get("x-workspace-id") || (ctx.req.method === "GET" ? ctx.query.get("ws") : null);
  let m = wanted ? await membership(ctx.user.id, wanted) : null;
  if (!m) m = (await membershipsOf(ctx.user.id))[0] ?? null;
  ctx.member = m;
  return m ? getWorkspace(m.workspaceId) : null;
}

export async function dispatch(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const cookies: Ctx["cookies"] = [];
  let raw: Buffer | null = null;
  let parsed: unknown;
  const ctx: Ctx = {
    req, url, query: url.searchParams, ip: clientIp(req), params: {},
    user: null, session: null, member: null, workspace: null, apiKey: null, cookies,
    async raw() { if (!raw) raw = await readRawBody(req); return raw; },
    async body() { if (parsed === undefined) parsed = parseBody(await this.raw(), req.headers.get("content-type") || ""); return parsed as any; },
  };
  let res: Response;
  try {
    await getDb();
    const path = url.pathname;
    const isApi = path.startsWith("/api/");
    const isMachine = path.startsWith("/api/v1/") || path === "/mcp";
    const needsSession = (isApi && !isMachine) || path.startsWith("/auth/");
    if (needsSession) {
      const s = await A.sessionFromRequest(req);
      if (s) { ctx.user = s.user; ctx.session = s.session; }
    }
    if (path.startsWith("/api/v1/")) ctx.apiKey = await A.apiKeyFromRequest(req);
    if (isApi) {
      ctx.workspace = await resolveWorkspace(ctx);
      ctx.workspaceId = ctx.workspace?.id ?? null;
      if (ctx.apiKey && !ctx.workspace) throw new HttpError(401, "API key's workspace no longer exists");
    }

    // CSRF: dashboard writes must come from our own JavaScript (a custom header forces a CORS preflight).
    if (isApi && !isMachine && !path.startsWith("/api/public/") && !["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.get("x-requested-with") !== "beyond") {
      throw new HttpError(403, "Missing CSRF header");
    }

    const hit = router().match(req.method, path);
    if (!hit) throw new HttpError(404, "Not found");
    if (!hit.handler) throw new HttpError(405, "Method not allowed");
    ctx.params = hit.params;
    res = await hit.handler(ctx);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error("[beyond]", req.method, url.pathname, err);
    res = json({ error: status === 500 ? "Server error" : (err as Error).message, ...((err instanceof HttpError && err.extra) || {}) }, status);
  }
  if (cookies.length) {
    const headers = new Headers(res.headers);
    for (const c of cookies) headers.append("set-cookie", serializeCookie(c));
    res = new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
  try { if (!res.headers.get("cache-control")) res.headers.set("cache-control", "no-store"); } catch {}
  return res;
}

/** Route-handler exports for a catch-all route. */
export const handlers = { GET: dispatch, HEAD: dispatch, POST: dispatch, PUT: dispatch, PATCH: dispatch, DELETE: dispatch };
