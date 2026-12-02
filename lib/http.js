// Minimal HTTP toolkit: router, JSON bodies, cookies, errors, SSE.
import fs from "node:fs";
import path from "node:path";

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

export const SENT = Symbol("sent");

export function createRouter() {
  const routes = [];
  const add = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp("^" + pattern.replace(/\*$/, "(.*)").replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$");
    routes.push({ method, re, keys, handler });
  };
  const match = (method, pathname) => {
    for (const r of routes) {
      if (r.method !== method && r.method !== "ANY") continue;
      const m = pathname.match(r.re);
      if (m) return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  };
  return {
    get: (p, h) => add("GET", p, h), post: (p, h) => add("POST", p, h), put: (p, h) => add("PUT", p, h),
    patch: (p, h) => add("PATCH", p, h), delete: (p, h) => add("DELETE", p, h), any: (p, h) => add("ANY", p, h),
    match,
  };
}

export async function readRaw(req, limit = 12_000_000) {
  if (req._raw) return req._raw;
  let size = 0; const parts = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) fail(413, "Request too large");
    parts.push(c);
  }
  return (req._raw = Buffer.concat(parts));
}

export async function readJson(req) {
  const raw = await readRaw(req);
  if (!raw.length) return {};
  const type = req.headers["content-type"] || "";
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(raw.toString("utf8")));
  try { return JSON.parse(raw.toString("utf8")); } catch { fail(400, "Invalid JSON body"); }
}

export function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map((c) => {
    const i = c.indexOf("=");
    return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))];
  }));
}

export function setCookie(res, name, value, { maxAge, httpOnly = true, secure = false, sameSite = "Lax" } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", `SameSite=${sameSite}`];
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  const prev = res.getHeader("set-cookie");
  res.setHeader("set-cookie", [...(Array.isArray(prev) ? prev : prev ? [prev] : []), parts.join("; ")]);
}

export function json(res, status, data, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(data ?? null));
  return SENT;
}

export function text(res, status, body, type = "text/plain; charset=utf-8", headers = {}) {
  res.writeHead(status, { "content-type": type, ...headers });
  res.end(body);
  return SENT;
}

export function sse(res, req) {
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
  res.write(": connected\n\n");
  const ping = setInterval(() => res.write(": ping\n\n"), 25000);
  req.on("close", () => clearInterval(ping));
  return (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json" };

export function serveFile(res, root, rel, headers = {}) {
  const file = path.join(root, path.normalize("/" + rel));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return text(res, 404, "Not found");
  res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache", ...headers });
  fs.createReadStream(file).pipe(res);
  return SENT;
}

export function clientIp(req) {
  return (process.env.TRUST_PROXY ? String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() : "") || req.socket.remoteAddress || "?";
}

// Fixed-window rate limiter.
const buckets = new Map();
export function rateLimit(key, limit, windowMs = 60_000) {
  const t = Date.now();
  let b = buckets.get(key);
  if (!b || t > b.reset) { b = { n: 0, reset: t + windowMs }; buckets.set(key, b); }
  b.n++;
  if (buckets.size > 50_000) for (const [k, v] of buckets) if (t > v.reset) buckets.delete(k);
  return b.n <= limit;
}
