// Request plumbing for the API: errors, a small pattern router, JSON/text/SSE responses.
import type { Session, ApiKey, Member, User, Workspace } from "./repo";

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) { super(message); }
}
export function fail(status: number, message: string, extra?: Record<string, unknown>): never {
  throw new HttpError(status, message, extra);
}

export type CookieOut = { name: string; value: string; maxAge?: number; httpOnly?: boolean; secure?: boolean; sameSite?: "Lax" | "Strict" | "None" };

export type Ctx = {
  req: Request;
  url: URL;
  query: URLSearchParams;
  ip: string;
  params: Record<string, string>;
  user: User | null;
  session: Session | null;
  member: Member | null;
  workspace: Workspace | null;
  workspaceId?: string | null;
  apiKey: ApiKey | null;
  cookies: CookieOut[];
  /** Raw body bytes (cached). */
  raw(): Promise<Buffer>;
  /** JSON (or form-urlencoded) body, {} when empty. */
  body<T = any>(): Promise<T>;
};

export type Handler = (ctx: Ctx) => Promise<Response> | Response;
type Route = { method: string; re: RegExp; keys: string[]; handler: Handler };

export function createRouter() {
  const routes: Route[] = [];
  const add = (method: string, pattern: string, handler: Handler) => {
    const keys: string[] = [];
    const re = new RegExp("^" + pattern.replace(/\*$/, "(.*)").replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$");
    routes.push({ method, re, keys, handler });
  };
  return {
    get: (p: string, h: Handler) => add("GET", p, h),
    post: (p: string, h: Handler) => add("POST", p, h),
    put: (p: string, h: Handler) => add("PUT", p, h),
    patch: (p: string, h: Handler) => add("PATCH", p, h),
    delete: (p: string, h: Handler) => add("DELETE", p, h),
    match(method: string, pathname: string) {
      let allowed = false;
      for (const r of routes) {
        const m = pathname.match(r.re);
        if (!m) continue;
        if (r.method !== method && !(method === "HEAD" && r.method === "GET")) { allowed = true; continue; }
        let params: Record<string, string>;
        try { params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])); }
        catch { fail(400, "Malformed URL"); }
        return { handler: r.handler, params };
      }
      return allowed ? { handler: null, params: {} } : null;
    },
  };
}
export type Router = ReturnType<typeof createRouter>;

const MAX_BODY = 12_000_000;
export async function readRawBody(req: Request): Promise<Buffer> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_BODY) fail(413, "Request too large");
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > MAX_BODY) fail(413, "Request too large");
  return buf;
}
export function parseBody(raw: Buffer, type: string) {
  if (!raw.length) return {};
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(raw.toString("utf8")));
  let data: unknown;
  try { data = JSON.parse(raw.toString("utf8")); } catch { fail(400, "Invalid JSON body"); }
  if (!data || typeof data !== "object") fail(400, "Invalid JSON body"); // handlers read fields off it
  return data;
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data ?? null), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}
export function text(body: string, status = 200, type = "text/plain; charset=utf-8", headers: Record<string, string> = {}) {
  return new Response(status === 204 ? null : body, { status, headers: { "content-type": type, ...headers } });
}
export const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });

export type Send = (event: string, data: unknown) => void;
/**
 * Server-sent events. `run(send, signal)` writes events; the stream closes when it resolves.
 * Comments keep proxies from timing out idle connections.
 */
export function sse(run: (send: Send, signal: AbortSignal, write: (chunk: string) => void) => Promise<void>, req: Request, headers: Record<string, string> = {}) {
  const enc = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (s: string) => { if (!closed) { try { controller.enqueue(enc.encode(s)); } catch { closed = true; } } };
      const send: Send = (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      const ping = setInterval(() => write(": ping\n\n"), 20_000);
      write(": connected\n\n");
      try { await run(send, req.signal, write); }
      catch (e) { console.error("[beyond] stream failed:", e); send("error", { message: "Something went wrong. Please try again." }); }
      finally {
        clearInterval(ping);
        if (!closed) { closed = true; try { controller.close(); } catch {} }
      }
    },
    cancel() { closed = true; },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no", ...headers } });
}

export function parseCookies(header: string | null): Record<string, string> {
  return Object.fromEntries((header || "").split(/;\s*/).filter(Boolean).map((c) => {
    const i = c.indexOf("=");
    try { return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; } catch { return [c.slice(0, i), c.slice(i + 1)]; }
  }));
}
export function serializeCookie(c: CookieOut) {
  const parts = [`${c.name}=${encodeURIComponent(c.value)}`, "Path=/", `SameSite=${c.sameSite || "Lax"}`];
  if (c.httpOnly !== false) parts.push("HttpOnly");
  if (c.secure) parts.push("Secure");
  if (c.maxAge !== undefined) parts.push(`Max-Age=${c.maxAge}`);
  return parts.join("; ");
}

export function clientIp(req: Request) {
  const h = req.headers;
  // Vercel and most proxies set x-forwarded-for; only trust it behind a proxy (always true on Vercel).
  const trust = process.env.TRUST_PROXY || process.env.VERCEL;
  return (trust ? String(h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") : "") || "local";
}
