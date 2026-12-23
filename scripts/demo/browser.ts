// Shared by the capture scripts: a Chrome window signed in to the sample shop.
// Needs puppeteer-core and sharp. Set MEDIA_MODULES to a folder whose node_modules has them, or
// `npm i --no-save puppeteer-core sharp ffmpeg-static` here. CHROME_PATH overrides the browser.
import { createRequire } from "node:module";
import path from "node:path";
import { SEED_LOGIN } from "./seed";

export const BASE = "http://localhost:4401";
export const need = createRequire(path.join(process.env.MEDIA_MODULES || process.cwd(), "package.json"));
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function openBrowser(width: number, height: number, scale: number) {
  const browser = await need("puppeteer-core").launch({
    executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true, args: ["--hide-scrollbars", "--force-color-profile=srgb", `--window-size=${width},${height}`], defaultViewport: { width, height, deviceScaleFactor: scale },
  });
  return browser as any;
}

export async function preparePage(page: any) {
  await page.evaluateOnNewDocument("globalThis.__name = (f) => f"); // tsx adds this helper to functions it compiles
  await page.emulateTimezone("America/New_York");
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  // Google's, Meta's and Slack's own sign-in pages are skipped: the sandbox agrees at once.
  await page.setRequestInterception(true);
  page.on("request", (r: any) => {
    const u = new URL(r.url());
    if (/^(accounts\.google\.com|www\.facebook\.com|slack\.com)$/.test(u.hostname) && u.searchParams.get("redirect_uri")) {
      const back = new URL(u.searchParams.get("redirect_uri")!);
      back.searchParams.set("code", "sandbox"); back.searchParams.set("state", u.searchParams.get("state") || "");
      return r.respond({ status: 302, headers: { location: back.href } });
    }
    return r.continue();
  });
}

export async function signIn(page: any) {
  await page.goto(`${BASE}/login`);
  const status = await page.evaluate(async (body: string) => (await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "beyond" }, body })).status, JSON.stringify(SEED_LOGIN));
  if (status !== 200) throw new Error(`Couldn't sign in to the sample shop (${status}).`);
  return page.evaluate(async () => {
    const get = async (p: string, h = {}) => (await fetch(p, { headers: h })).json();
    const me = await get("/api/me"), h = { "x-workspace-id": me.workspace.id };
    const agents = await get("/api/agents", h), convs = await get("/api/conversations?status=active", h);
    return { workspace: me.workspace.id, agent: agents[0].id, conv: Object.fromEntries(convs.map((c: any) => [c.contact?.name?.split(" ")[0], c.id])) };
  }) as Promise<{ workspace: string; agent: string; conv: Record<string, string> }>;
}

export const call = (page: any, ws: string, method: string, url: string, body?: unknown) => page.evaluate(async (a: any) => {
  const r = await fetch(a.url, { method: a.method, headers: { "content-type": "application/json", "x-requested-with": "beyond", "x-workspace-id": a.ws }, body: a.body ? JSON.stringify(a.body) : undefined });
  return { ok: r.ok, data: await r.json().catch(() => null) };
}, { ws, method, url, body });

/** Click the first button or link with this text. */
export async function clickText(page: any, text: string, within = "body") {
  const h = await page.evaluateHandle((t: string, w: string) => [...document.querySelectorAll(`${w} button, ${w} a, ${w} summary, ${w} label`)].find((e) => e.textContent?.trim().startsWith(t) && (e as HTMLElement).offsetParent !== null), text, within);
  const el = h.asElement();
  if (!el) throw new Error(`No “${text}” on ${page.url()}`);
  await el.click();
}
