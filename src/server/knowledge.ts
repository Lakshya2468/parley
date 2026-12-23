// Knowledge importers: text, files (txt/md/csv/json/html/pdf/docx), web pages, website crawl, Notion.
import { db, T, bumpKnowledge, type Agent, type SourceRow } from "./repo";
import { safeFetch, readText } from "./platform";
import { newId, now } from "./util";
import type { CrawlPage } from "./types";

const MAX_CHARS = 2_000_000;

export type NewSource = Partial<SourceRow> & { type: string; title: string };
export async function addSource(agent: Agent, src: NewSource): Promise<SourceRow> {
  const s: SourceRow = {
    id: newId("src"), agentId: agent.id, workspaceId: agent.workspaceId, question: null, answer: null, content: null, pages: null, url: null,
    enabled: true, notion: false, include: null, exclude: null, maxPages: null, refresh: null, refreshedAt: null, refreshError: null,
    createdAt: now(), updatedAt: null, ...src,
    title: String(src.title || "Untitled").slice(0, 140),
    chars: src.chars || (src.content || "").length || ((src.question || "").length + (src.answer || "").length) || (src.pages || []).reduce((n, p) => n + p.text.length, 0),
  };
  if (agent._virtual) { agent.sources = [...(agent.sources || []), s]; return s; }
  await db().insert(T.sources).values(s);
  if (agent.sources) agent.sources.push(s);
  await bumpKnowledge(agent);
  return s;
}

// ---------- files ----------
export async function extractFile(name: string, data: Buffer) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await extractText(pdf, { mergePages: true });
    return clean(Array.isArray(text) ? text.join("\n\n") : text);
  }
  if (lower.endsWith(".docx")) {
    const mammoth = (await import("mammoth")).default;
    const { value } = await mammoth.extractRawText({ buffer: data });
    return clean(value);
  }
  const raw = data.toString("utf8");
  if (/\.html?$/.test(lower)) return htmlToText(raw).text;
  return clean(raw);
}

export const clean = (t: string) => String(t || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_CHARS);

// ---------- web ----------
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·", copy: "©", reg: "®", trade: "™", euro: "€", pound: "£", yen: "¥", cent: "¢", times: "×", deg: "°", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ouml: "ö", uuml: "ü", auml: "ä", ntilde: "ñ" };
const decodeEntities = (s: string) => s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (all, e: string) => {
  if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
export function htmlToText(html: string, baseUrl?: string) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim();
  const links: string[] = [];
  if (baseUrl) {
    for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["']/gi)) {
      try { links.push(new URL(m[1], baseUrl).toString().replace(/#.*$/, "")); } catch {}
    }
  }
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] || html.match(/<article[\s\S]*?<\/article>/i)?.[0] || html;
  const text = decodeEntities(main
    .replace(/<(script|style|noscript|svg|template|iframe|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(nav|footer|header|aside)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|section|article|tr|br|dt|dd)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
  return { title: decodeEntities(title), text: text.slice(0, MAX_CHARS), links: [...new Set(links)] };
}

export async function fetchPage(url: string) {
  const r = await safeFetch(url, { headers: { "user-agent": "BeyondBot/1.0 (+knowledge import)", accept: "text/html,text/plain,application/xml" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const type = r.headers.get("content-type") || "";
  const raw = await readText(r);
  if (!type.includes("html")) return { title: url, text: clean(raw), links: [] as string[] };
  const page = htmlToText(raw, url);
  return { ...page, title: page.title || new URL(url).pathname };
}

async function sitemapUrls(root: string) {
  const urls = new Set<string>();
  const queue = [new URL("/sitemap.xml", root).toString()];
  try {
    const robots = await (await safeFetch(new URL("/robots.txt", root).toString())).text();
    for (const m of robots.matchAll(/^sitemap:\s*(\S+)/gim)) queue.push(m[1]);
  } catch {}
  for (let i = 0; i < queue.length && i < 10; i++) {
    try {
      const r = await safeFetch(queue[i]);
      if (!r.ok) continue;
      const xml = await readText(r, 10_000_000);
      for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
        if (/\.xml(\?|$)/.test(m[1])) queue.push(m[1]); else urls.add(m[1]);
      }
    } catch {}
  }
  return [...urls];
}

function safeRegex(src?: string | null) {
  if (!src) return null;
  try { return new RegExp(String(src).slice(0, 300)); } catch { throw new Error(`Invalid pattern: ${src}`); }
}

/** Crawl a site: sitemap first, else follow same-origin links breadth-first. */
export async function crawl(startUrl: string, { maxPages = 30, include = "", exclude = "", onProgress = async (_p: { done: number; total: number; url: string }) => {} }: { maxPages?: number; include?: string | null; exclude?: string | null; onProgress?: (p: { done: number; total: number; url: string }) => Promise<void> | void } = {}): Promise<CrawlPage[]> {
  const start = new URL(startUrl);
  const prefix = start.pathname.replace(/\/$/, "");
  const inc = safeRegex(include);
  const exc = safeRegex(exclude);
  const allowed = (u: string) => {
    try {
      const x = new URL(u);
      return x.origin === start.origin && x.pathname.startsWith(prefix) && !/\.(png|jpe?g|gif|svg|webp|pdf|zip|mp4|css|js|ico|xml)$/i.test(x.pathname) && (!inc || inc.test(u)) && !(exc && exc.test(u));
    } catch { return false; }
  };
  let queue = (await sitemapUrls(start.origin)).filter(allowed);
  const fromSitemap = queue.length > 0;
  if (!fromSitemap) queue = [start.toString()];
  const seen = new Set<string>(), pages: CrawlPage[] = [];
  let lastReport = 0;
  while (queue.length && pages.length < maxPages) {
    // A few pages at a time: quick without hammering the site.
    const batch: string[] = [];
    while (queue.length && batch.length < Math.min(4, maxPages - pages.length)) {
      const url = queue.shift()!.replace(/\/$/, "") || start.toString();
      if (!seen.has(url)) { seen.add(url); batch.push(url); }
    }
    const got = await Promise.all(batch.map((url) => fetchPage(url).then((p) => ({ url, p })).catch(() => null)));
    for (const g of got) {
      if (!g) continue;
      if (g.p.text.length > 80) pages.push({ url: g.url, title: g.p.title, text: g.p.text });
      if (!fromSitemap) for (const l of g.p.links) if (allowed(l) && !seen.has(l.replace(/\/$/, ""))) queue.push(l);
    }
    if (Date.now() - lastReport > 800) { lastReport = Date.now(); await onProgress({ done: pages.length, total: Math.min(maxPages, pages.length + queue.length), url: batch[0] || "" }); }
  }
  return pages;
}

// ---------- Notion ----------
async function notion(token: string, path: string, body?: unknown) {
  const r = await safeFetch(`https://api.notion.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, "notion-version": "2022-06-28", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Notion HTTP ${r.status}`);
  return r.json();
}
const rich = (arr: any[] | undefined) => (arr || []).map((t) => t.plain_text).join("");

async function blockText(token: string, id: string, depth = 0): Promise<string> {
  let out = "", cursor: string | null = null;
  do {
    const d: any = await notion(token, `blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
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

export async function importNotion(token: string, { max = 50 } = {}): Promise<CrawlPage[]> {
  const pages: CrawlPage[] = [];
  let cursor: string | null = null;
  do {
    const d: any = await notion(token, "search", { filter: { property: "object", value: "page" }, page_size: 50, ...(cursor ? { start_cursor: cursor } : {}) });
    for (const p of d.results) {
      if (pages.length >= max) break;
      const titleProp: any = Object.values(p.properties || {}).find((x: any) => x.type === "title");
      const title = rich(titleProp?.title) || "Untitled";
      const text = clean(await blockText(token, p.id));
      if (text.length > 20) pages.push({ url: p.url, title, text });
    }
    cursor = d.has_more && pages.length < max ? d.next_cursor : null;
  } while (cursor);
  return pages;
}

/** Re-fetch a web source and store the fresh text. */
export async function refreshSource(agent: Agent, s: SourceRow) {
  const patch: Partial<SourceRow> = {};
  if (s.type === "url" && s.url) {
    const p = await fetchPage(s.url);
    // Keep what the agent already knows when the site is down or returns an empty shell.
    if (p.text.length < 40) throw new Error("The page came back almost empty, so the previous version was kept.");
    patch.content = p.text; patch.chars = p.text.length;
  } else if (s.type === "crawl" && s.url) {
    const pages = await crawl(s.url, { maxPages: s.maxPages || 30, include: s.include, exclude: s.exclude });
    if (!pages.length) throw new Error("No pages could be read, so the previous version was kept.");
    patch.pages = pages;
    patch.chars = pages.reduce((n, p) => n + p.text.length, 0);
  }
  patch.refreshedAt = now();
  patch.refreshError = null;
  Object.assign(s, patch);
  const { eq } = await import("drizzle-orm");
  await db().update(T.sources).set(patch).where(eq(T.sources.id, s.id));
  await bumpKnowledge(agent);
  return s;
}
