// sitemap.xml, robots.txt and llms.txt (https://llmstxt.org) for the marketing site.
import { PAGES } from "./registry";
import content from "./content.json";

const baseOf = (req: Request) => {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || u.host;
  const proto = req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "");
  return `${proto}://${host}`;
};
const textRes = (body: string, type = "text/plain; charset=utf-8") => new Response(body, { headers: { "content-type": type, "cache-control": "public, max-age=3600" } });
const listed = () => PAGES.filter((p) => !p.noindex);
const href = (base: string, path: string) => base + (path === "/" ? "/" : path);

export function sitemap(req: Request) {
  const base = baseOf(req);
  const day = new Date().toISOString().slice(0, 10);
  const urls = listed().map((p) => `  <url><loc>${href(base, p.path)}</loc><lastmod>${p.updated || day}</lastmod><priority>${p.path === "/" ? "1.0" : p.priority || "0.7"}</priority></url>`).join("\n");
  return textRes(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, "application/xml; charset=utf-8");
}

export function robots(req: Request) {
  const base = baseOf(req);
  return textRes(`# Beyond\nUser-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /login\nDisallow: /setup\nDisallow: /forgot\nDisallow: /reset/\nDisallow: /signup\nDisallow: /invite/\nDisallow: /widget/\nDisallow: /auth/\nDisallow: /mcp\n\nSitemap: ${base}/sitemap.xml\n`);
}

export function llms(req: Request, full: boolean) {
  const base = baseOf(req);
  const pages = listed();
  let body = `# Beyond\n\n> Beyond is an AI customer-support agent platform. You train an agent on your own content (docs, files, web pages, Notion, Q&A pairs), give it step-by-step procedures and real actions (refunds, bookings, order lookups, API calls), deploy it to your website, WhatsApp, Messenger, Instagram, Slack, Telegram, email and phone, and hand conversations to your team in a built-in helpdesk.\n\nAnswers cite their sources. Risky actions ask the customer to confirm first. Agents run on Google Gemini or Anthropic Claude.\n\n`;
  if (!full) {
    const groups: Record<string, typeof pages> = {};
    for (const p of pages) (groups[p.group || "Pages"] ||= []).push(p);
    for (const [g, list] of Object.entries(groups)) body += `## ${g}\n\n${list.map((p) => `- [${p.title}](${href(base, p.path)}): ${p.description}`).join("\n")}\n\n`;
    body += `## Optional\n\n- [Full text of every page](${base}/llms-full.txt)\n- [Sitemap](${base}/sitemap.xml)\n`;
  } else {
    const text = content as Record<string, string>;
    for (const p of pages) body += `\n\n---\n\n# ${p.title}\n\nURL: ${href(base, p.path)}\n\n${p.description}\n\n${(text[p.path] || "").replaceAll("__BASE__", base)}\n`;
  }
  return textRes(body);
}
