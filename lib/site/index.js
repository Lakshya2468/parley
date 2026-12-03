// The marketing site: server-rendered pages, sitemap, robots, llms.txt, assets and the 404 page.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as S from "../store.js";
import * as A from "../auth.js";
import { document, esc } from "./layout.js";
import { PAGES, NOT_FOUND, SIGNUP } from "./pages/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(here, "..", "..", "public", "site");

const baseUrl = (req) => (process.env.PUBLIC_URL || `http://${req.headers.host || "localhost"}`).replace(/\/$/, "");
const stateOf = (ctx) => ({ user: ctx.user ? A.publicUser(ctx.user) : null, needsSetup: S.all("users").length === 0 });

// Asset version: changes whenever the stylesheet or script changes, so they can be cached for a year.
function version() {
  const h = crypto.createHash("sha1");
  for (const f of ["site.css", "tokens.css", "base.css", "site.js"]) { try { h.update(String(fs.statSync(path.join(ASSETS, f)).mtimeMs)); } catch {} }
  return h.digest("hex").slice(0, 10);
}

function send(ctx, status, type, body, headers = {}) {
  const gz = /\bgzip\b/.test(ctx.req.headers["accept-encoding"] || "") && body.length > 1024;
  const out = gz ? zlib.gzipSync(body) : Buffer.from(body);
  ctx.res.writeHead(status, { "content-type": type, "content-length": out.length, vary: "accept-encoding", ...(gz ? { "content-encoding": "gzip" } : {}), ...headers });
  ctx.res.end(ctx.req.method === "HEAD" ? undefined : out);
}

const ORG = (base) => ({ "@context": "https://schema.org", "@type": "Organization", "@id": `${base}/#org`, name: "Parley", url: `${base}/`, logo: `${base}/favicon.svg` });
const SITE = (base) => ({ "@context": "https://schema.org", "@type": "WebSite", "@id": `${base}/#site`, name: "Parley", url: `${base}/`, publisher: { "@id": `${base}/#org` } });
const CRUMBS = (base, page) => page.crumbs && ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: [["/", "Home"], ...page.crumbs, [page.path, page.title]].map(([h, l], i) => ({ "@type": "ListItem", position: i + 1, name: l, item: base + h })),
});

export function render(ctx, page, status = 200) {
  const state = stateOf(ctx);
  const base = baseUrl(ctx.req);
  const out = page.render(state, { base });
  const jsonLd = [ORG(base), SITE(base), CRUMBS(base, page), ...(out.schema || [])].filter(Boolean);
  const html = document(page, state, out.body, { base, version: version(), jsonLd });
  // Pages differ by sign-in state, so shared caches must not keep them.
  send(ctx, status, "text/html; charset=utf-8", html, { "cache-control": "private, no-cache", "x-frame-options": "DENY" });
}

export const notFound = (ctx) => render(ctx, NOT_FOUND, 404);

// Static files under /site/: the stylesheet is served with its @imports inlined (one request, not three).
export function asset(ctx, rel) {
  const file = path.join(ASSETS, path.normalize("/" + rel));
  if (!file.startsWith(ASSETS) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return notFound(ctx);
  const ext = path.extname(file);
  const type = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" }[ext] || "application/octet-stream";
  const cache = ctx.query.get("v") ? "public, max-age=31536000, immutable" : ext === ".webp" || ext === ".png" ? "public, max-age=604800" : "public, max-age=3600";
  if ([".css", ".js", ".svg"].includes(ext)) {
    let body = fs.readFileSync(file, "utf8");
    if (ext === ".css") body = body.replace(/@import url\("\.\/([\w.-]+\.css)"\);\n?/g, (_, f) => fs.readFileSync(path.join(path.dirname(file), f), "utf8") + "\n");
    return send(ctx, 200, type, body, { "cache-control": cache });
  }
  const buf = fs.readFileSync(file);
  ctx.res.writeHead(200, { "content-type": type, "content-length": buf.length, "cache-control": cache });
  ctx.res.end(ctx.req.method === "HEAD" ? undefined : buf);
}

function sitemap(ctx) {
  const base = baseUrl(ctx.req);
  const day = new Date().toISOString().slice(0, 10);
  const urls = PAGES.filter((p) => !p.noindex).map((p) => `  <url><loc>${base}${p.path === "/" ? "/" : p.path}</loc><lastmod>${p.updated || day}</lastmod><priority>${p.path === "/" ? "1.0" : p.priority || "0.7"}</priority></url>`).join("\n");
  send(ctx, 200, "application/xml; charset=utf-8", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, { "cache-control": "public, max-age=3600" });
}

function robots(ctx) {
  const base = baseUrl(ctx.req);
  const body = `# Parley\nUser-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /login\nDisallow: /setup\nDisallow: /signup\nDisallow: /invite/\nDisallow: /widget/\nDisallow: /auth/\nDisallow: /mcp\n\nSitemap: ${base}/sitemap.xml\n`;
  send(ctx, 200, "text/plain; charset=utf-8", body, { "cache-control": "public, max-age=3600" });
}

// llms.txt (https://llmstxt.org): a plain summary with links; llms-full.txt carries every page's text.
function llms(ctx, full) {
  const base = baseUrl(ctx.req);
  const pages = PAGES.filter((p) => !p.noindex);
  const groups = {};
  for (const p of pages) (groups[p.group || "Pages"] ||= []).push(p);
  let body = `# Parley\n\n> Parley is an AI customer-support agent platform. You train an agent on your own content (docs, files, web pages, Notion, Q&A pairs), give it step-by-step procedures and real actions (refunds, bookings, order lookups, API calls), deploy it to your website, WhatsApp, Messenger, Instagram, Slack, Telegram, email and phone, and hand conversations to your team in a built-in helpdesk.\n\nAnswers cite their sources. Risky actions ask the customer to confirm first. Agents run on Google Gemini or Anthropic Claude.\n\n`;
  if (!full) {
    for (const [g, list] of Object.entries(groups)) body += `## ${g}\n\n${list.map((p) => `- [${p.title}](${base}${p.path === "/" ? "/" : p.path}): ${p.description}`).join("\n")}\n\n`;
    body += `## Optional\n\n- [Full text of every page](${base}/llms-full.txt)\n- [Sitemap](${base}/sitemap.xml)\n`;
  } else {
    const state = { user: null, needsSetup: false };
    for (const p of pages) {
      const html = p.render(state, { base }).body;
      const text = html.replace(/<(script|style|pre)[\s\S]*?<\/\1>/g, "").replace(/<(h[1-3])[^>]*>/g, "\n\n## ").replace(/<\/(p|li|dt|dd|tr|h[1-3]|summary)>/g, "\n").replace(/<\/t[dh]>/g, " | ")
        .replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").replace(/\n## /g, "\n\n## ");
      body += `\n\n---\n\n# ${p.title}\n\nURL: ${base}${p.path === "/" ? "/" : p.path}\n\n${p.description}\n\n${text}\n`;
    }
  }
  send(ctx, 200, "text/plain; charset=utf-8", body, { "cache-control": "public, max-age=3600" });
}

export function mount(r) {
  for (const p of PAGES) r.get(p.path, (ctx) => render(ctx, p));
  r.get("/index.html", (ctx) => { ctx.res.writeHead(301, { location: "/" }); ctx.res.end(); });
  r.get("/signup", (ctx) => {
    const st = stateOf(ctx);
    if (st.user || st.needsSetup) { ctx.res.writeHead(302, { location: st.user ? "/app" : "/setup" }); return ctx.res.end(); }
    return render(ctx, SIGNUP);
  });
  r.get("/sitemap.xml", sitemap);
  r.get("/robots.txt", robots);
  r.get("/llms.txt", (ctx) => llms(ctx, false));
  r.get("/llms-full.txt", (ctx) => llms(ctx, true));
}

export { esc };
