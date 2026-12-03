// Parley server.
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "./lib/store.js";
import * as A from "./lib/auth.js";
import * as AI from "./lib/ai/index.js";
import { createRouter, HttpError, json, serveFile, clientIp } from "./lib/http.js";
import { migrateAll } from "./lib/models.js";
import * as Jobs from "./lib/jobs.js";
import * as authRoutes from "./routes/auth.js";
import * as dashRoutes from "./routes/dashboard.js";
import * as publicRoutes from "./routes/public.js";
import * as v1Routes from "./routes/v1.js";
import * as mcp from "./lib/mcp.js";
import * as slack from "./lib/channels/slack.js";
import * as meta from "./lib/channels/meta.js";
import * as telegram from "./lib/channels/telegram.js";
import * as twilio from "./lib/channels/twilio.js";
import * as email from "./lib/channels/email.js";
import * as site from "./lib/site/index.js";
import fs from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "public");
const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || "127.0.0.1";

S.load();
migrateAll();

const router = createRouter();
for (const m of [authRoutes, dashRoutes, publicRoutes, v1Routes, mcp, slack, meta, telegram, twilio, email]) m.mount(router);
dashRoutes.mountStripe(router);

const page = (file) => (ctx) => serveFile(ctx.res, PUBLIC, file, { "x-frame-options": "DENY" });
site.mount(router);
router.get("/app", page("app.html"));
router.get("/login", page("login.html"));
router.get("/setup", page("login.html"));
router.get("/invite/:token", page("login.html"));
router.get("/widget/:id", (ctx) => {
  // Only the agent's allowed domains may embed the chat (enforced by the browser).
  const a = S.get("agents", ctx.params.id);
  const domains = a?.security?.allowedDomains || [];
  const ancestors = domains.length ? ["'self'", ...domains.flatMap((d) => [`https://${d}`, `https://*.${d}`, `http://${d}`])].join(" ") : "*";
  return serveFile(ctx.res, PUBLIC, "widget.html", { "content-security-policy": `frame-ancestors ${ancestors}` });
});

function resolveWorkspace(ctx) {
  if (ctx.apiKey) return S.get("workspaces", ctx.apiKey.workspaceId);
  if (!ctx.user) return null;
  // EventSource can't set headers, so the live-events stream passes ?ws= instead.
  const wanted = ctx.req.headers["x-workspace-id"] || (ctx.req.method === "GET" ? ctx.query.get("ws") : null);
  const m = (wanted && A.membership(ctx.user.id, wanted)) || S.one("members", (x) => x.userId === ctx.user.id);
  ctx.member = m;
  return m ? S.get("workspaces", m.workspaceId) : null;
}

const server = http.createServer(async (req, res) => {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const ctx = { req, res, url, query: url.searchParams, ip: clientIp(req) };
  try {
    const isApi = url.pathname.startsWith("/api/");
    const isMachine = url.pathname.startsWith("/api/v1/") || url.pathname === "/mcp";
    ctx.user = isMachine ? null : A.userFromRequest(req);
    if (isMachine) ctx.apiKey = A.apiKeyFromRequest(req);
    ctx.workspace = resolveWorkspace(ctx);
    if (ctx.apiKey && !ctx.workspace) throw new HttpError(401, "API key's workspace no longer exists");

    // CSRF: dashboard writes must come from our own JavaScript (custom header forces a CORS preflight).
    if (isApi && !isMachine && !url.pathname.startsWith("/api/public/") && !["GET", "HEAD"].includes(req.method) && req.headers["x-requested-with"] !== "parley") {
      throw new HttpError(403, "Missing CSRF header");
    }

    const hit = router.match(req.method, url.pathname);
    if (hit) {
      ctx.params = hit.params;
      await hit.handler(ctx);
      return;
    }
    if (isApi) throw new HttpError(404, "Not found");
    if (req.method === "GET" || req.method === "HEAD") {
      if (url.pathname.startsWith("/site/")) return site.asset(ctx, url.pathname.slice(6));
      const file = path.join(PUBLIC, path.normalize("/" + url.pathname));
      if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return site.notFound(ctx);
      return serveFile(res, PUBLIC, url.pathname, url.pathname === "/embed.js" ? { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } : {});
    }
    res.writeHead(405).end();
  } catch (err) {
    if (res.headersSent) { try { res.end(); } catch {} return; }
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    json(res, status, { error: status === 500 ? "Server error" : err.message, ...(err.extra || {}) });
  }
});

server.listen(PORT, HOST, async () => {
  await AI.ready;
  Jobs.start();
  const s = AI.status(null);
  const base = `http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`;
  console.log(`\n  Parley is running → ${base}`);
  console.log(`  Dashboard        → ${base}/app${S.all("users").length ? "" : "  (first visit: create the owner account)"}`);
  console.log(`  Answers          → ${s.live ? `${s.provider === "gemini" ? "Gemini" : "Claude"} (${s.model})` : "demo mode: " + s.reason}\n`);
});
