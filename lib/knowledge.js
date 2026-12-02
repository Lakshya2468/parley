// Knowledge importers: text, files (txt/md/csv/json/html/pdf/docx), web pages, website crawl, Notion.
import * as S from "./store.js";
import { safeFetch } from "./platform.js";

const MAX_CHARS = 2_000_000;

export function addSource(agent, src) {
  const s = { id: S.newId("src"), createdAt: S.now(), ...src, chars: (src.content || "").length || src.chars || 0 };
  agent.sources.push(s);
  agent.updatedAt = s.createdAt;
  S.touch();
  return s;
}

// ---------- files ----------
export async function extractFile(name, base64OrText, isBase64) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(base64OrText, "base64")));
    const { text } = await extractText(pdf, { mergePages: true });
    return clean(Array.isArray(text) ? text.join("\n\n") : text);
  }
  if (lower.endsWith(".docx")) {
    const mammoth = (await import("mammoth")).default;
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(base64OrText, "base64") });
    return clean(value);
  }
  const raw = isBase64 ? Buffer.from(base64OrText, "base64").toString("utf8") : base64OrText;
  if (/\.html?$/.test(lower)) return htmlToText(raw).text;
  return clean(raw);
}

const clean = (t) => String(t || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_CHARS);

// ---------- web ----------
export function htmlToText(html, baseUrl) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim();
  const links = [];
  if (baseUrl) {
    for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["']/gi)) {
      try { links.push(new URL(m[1], baseUrl).toString().replace(/#.*$/, "")); } catch {}
    }
  }
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] || html.match(/<article[\s\S]*?<\/article>/i)?.[0] || html;
  const text = main
    .replace(/<(script|style|noscript|svg|template|iframe|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(nav|footer|header|aside)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|section|article|tr|br|dt|dd)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
  return { title: decodeEntities(title), text: text.slice(0, MAX_CHARS), links: [...new Set(links)] };
}
const decodeEntities = (s) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

export async function fetchPage(url) {
  const r = await safeFetch(url, { headers: { "user-agent": "ParleyBot/1.0 (+knowledge import)", accept: "text/html,text/plain,application/xml" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const type = r.headers.get("content-type") || "";
  const raw = (await r.text()).slice(0, 3_000_000);
  if (!type.includes("html")) return { title: url, text: clean(raw), links: [] };
  const page = htmlToText(raw, url);
  return { ...page, title: page.title || new URL(url).pathname };
}

async function sitemapUrls(root) {
  const urls = new Set();
  const queue = [new URL("/sitemap.xml", root).toString()];
  try {
    const robots = await (await safeFetch(new URL("/robots.txt", root).toString())).text();
    for (const m of robots.matchAll(/^sitemap:\s*(\S+)/gim)) queue.push(m[1]);
  } catch {}
  for (let i = 0; i < queue.length && i < 10; i++) {
    try {
      const r = await safeFetch(queue[i]);
      if (!r.ok) continue;
      const xml = await r.text();
      for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
        if (/\.xml(\?|$)/.test(m[1])) queue.push(m[1]); else urls.add(m[1]);
      }
    } catch {}
  }
  return [...urls];
}

/**
 * Crawl a site: sitemap first, else follow same-origin links breadth-first.
 * onProgress({ done, total, url }) is called per page. Returns [{ url, title, text }].
 */
export async function crawl(startUrl, { maxPages = 30, include = "", exclude = "", onProgress = () => {} } = {}) {
  const start = new URL(startUrl);
  const prefix = start.pathname.replace(/\/$/, "");
  const inc = include ? new RegExp(include) : null;
  const exc = exclude ? new RegExp(exclude) : null;
  const allowed = (u) => {
    try {
      const x = new URL(u);
      return x.origin === start.origin && x.pathname.startsWith(prefix) && !/\.(png|jpe?g|gif|svg|webp|pdf|zip|mp4|css|js|ico|xml)$/i.test(x.pathname) && (!inc || inc.test(u)) && !(exc && exc.test(u));
    } catch { return false; }
  };
  let queue = (await sitemapUrls(start.origin)).filter(allowed);
  const fromSitemap = queue.length > 0;
  if (!fromSitemap) queue = [start.toString()];
  const seen = new Set(), pages = [];
  while (queue.length && pages.length < maxPages) {
    const url = queue.shift().replace(/\/$/, "") || start.toString();
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      const p = await fetchPage(url);
      if (p.text.length > 80) pages.push({ url, title: p.title, text: p.text });
      if (!fromSitemap) for (const l of p.links) if (allowed(l) && !seen.has(l.replace(/\/$/, ""))) queue.push(l);
    } catch {}
    onProgress({ done: pages.length, total: Math.min(maxPages, pages.length + queue.length), url });
  }
  return pages;
}

// ---------- Notion ----------
async function notion(token, path, body) {
  const r = await safeFetch(`https://api.notion.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, "notion-version": "2022-06-28", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Notion HTTP ${r.status}`);
  return r.json();
}
const rich = (arr) => (arr || []).map((t) => t.plain_text).join("");

async function blockText(token, id, depth = 0) {
  let out = "", cursor;
  do {
    const d = await notion(token, `blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    for (const b of d.results) {
      const v = b[b.type] || {};
      const t = rich(v.rich_text);
      if (b.type.startsWith("heading")) out += `\n${t}\n`;
      else if (b.type.includes("list_item")) out += `• ${t}\n`;
      else if (b.type === "to_do") out += `[${v.checked ? "x" : " "}] ${t}\n`;
      else if (t) out += t + "\n";
      if (b.has_children && depth < 3 && b.type !== "child_page") out += await blockText(token, b.id, depth + 1);
    }
    cursor = d.has_more ? d.next_cursor : null;
  } while (cursor);
  return out;
}

export async function importNotion(token, { max = 50 } = {}) {
  const pages = [];
  let cursor;
  do {
    const d = await notion(token, "search", { filter: { property: "object", value: "page" }, page_size: 50, ...(cursor ? { start_cursor: cursor } : {}) });
    for (const p of d.results) {
      if (pages.length >= max) break;
      const titleProp = Object.values(p.properties || {}).find((x) => x.type === "title");
      const title = rich(titleProp?.title) || "Untitled";
      const text = clean(await blockText(token, p.id));
      if (text.length > 20) pages.push({ url: p.url, title, text });
    }
    cursor = d.has_more && pages.length < max ? d.next_cursor : null;
  } while (cursor);
  return pages;
}
