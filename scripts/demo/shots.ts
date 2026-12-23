// Captures the site's product images from the running sample shop, at twice their display size.
//   1. npx tsx scripts/demo/server.ts --prod     2. npx tsx scripts/demo/shots.ts
import fs from "node:fs";
import path from "node:path";
import { BASE, call, clickText, need, openBrowser, preparePage, signIn, wait } from "./browser";

const OUT = path.join(process.cwd(), "public/site/img");
const sharp = need("sharp");
const sizes: Record<string, [number, number]> = {};

async function save(name: string, png: Buffer) {
  const meta = await sharp(png).metadata();
  sizes[name] = [Math.round(meta.width / 2), Math.round(meta.height / 2)];
  for (const w of [900, 1800]) await sharp(png).resize({ width: Math.min(w, meta.width) }).webp({ quality: 88, effort: 6 }).toFile(path.join(OUT, `${name}-${w}.webp`));
  console.log(name, sizes[name].join("×"));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await openBrowser(1440, 900, 2);
  const page = await browser.newPage();
  await preparePage(page);
  const { workspace: ws, agent, conv } = await signIn(page);
  const go = async (p: string, ms = 1100) => { await page.goto(BASE + p, { waitUntil: "load" }); await page.addStyleTag({ content: "#engine{visibility:hidden} nextjs-portal{display:none}" }); await wait(ms); };

  // Connect everything, through the same buttons a customer uses.
  const hub = (await call(page, ws, "GET", "/api/integrations")).data;
  if (!hub.connections.some((c: any) => c.provider === "meta") || !hub.connections.some((c: any) => c.provider === "slack")) {
    await go("/app/integrations");
    for (const [k, provider] of [["whatsapp", "meta"], ["google_calendar", "google"]]) { if (hub.connections.some((c: any) => c.provider === provider)) continue; await Promise.all([page.waitForNavigation(), page.click(`[data-connect="${k}"]`)]); await wait(1500); await go("/app/integrations"); }
    const now = (await call(page, ws, "GET", "/api/integrations")).data;
    const meta = now.connections.find((c: any) => c.provider === "meta"), google = now.connections.find((c: any) => c.provider === "google");
    for (const a of meta.assets) { const r = await call(page, ws, "POST", `/api/agents/${agent}/channels/${a.kind}/connect`, { connectionId: meta.id, assetId: a.id }); if (!r.ok) throw new Error(JSON.stringify(r.data)); }
    await page.click('[data-connect="slack"]'); await wait(400);
    await Promise.all([page.waitForNavigation(), clickText(page, "Fern", ".modal")]); await wait(1500);
    const full = (await call(page, ws, "GET", `/api/agents/${agent}`)).data;
    if (!full.actions.some((a: any) => a.type === "google_calendar")) await call(page, ws, "PUT", `/api/agents/${agent}`, { actions: [full.actions[0], { type: "google_calendar", enabled: true, config: { connectionId: google.id, calendarId: "primary", title: "Kitchen planning call", when: "Someone is furnishing a kitchen or building a registry", durationMinutes: 30, bufferMinutes: 10, minNoticeHours: 4, windowDays: 14, meet: true } }, ...full.actions.slice(1)] });
  }

  const pages: [string, string][] = [["home", "/app"], ["inbox", `/app/inbox/${conv.Luis}`], ["promises", "/app/promises"], ["analytics", "/app/analytics"], ...["knowledge", "procedures", "actions", "channels", "tests"].map((t): [string, string] => [t, `/app/agents/${agent}/${t}`])];
  for (const [name, p] of pages) { await go(p); await save(name, await page.screenshot()); }
  await go("/app/integrations");
  await page.evaluate(() => { document.querySelector(".main")!.scrollTop = document.querySelector<HTMLElement>(".group")!.offsetTop - 90; }); await wait(700);
  await save("integrations", await page.screenshot());

  // Closer crops, laid out by the app itself in a narrower window.
  await page.setViewport({ width: 1180, height: 1700, deviceScaleFactor: 2 });
  await go(`/app/agents/${agent}/actions`);
  const card = await page.evaluateHandle(() => document.getElementById("google_calendar")!.closest(".card"));
  await save("calendar", await card.asElement().screenshot());
  await page.setViewport({ width: 1240, height: 720, deviceScaleFactor: 2 });
  await go("/app/promises");
  await save("promise-list", await page.screenshot({ clip: await page.evaluate(() => { const r = document.querySelector(".main")!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 640) }; }) }));
  await go(`/app/inbox/${conv.Luis}`);
  await page.setViewport({ width: 1560, height: 700, deviceScaleFactor: 2 }); await wait(700);
  await save("promise-heard", await page.screenshot({ clip: await page.evaluate(() => { const r = document.querySelector(".inbox-conv")!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }) }));

  // The widget: a real chat, then a teammate's reply arriving in it.
  const w = await browser.newPage(); await preparePage(w);
  await w.setViewport({ width: 420, height: 700, deviceScaleFactor: 2.4 });
  await w.goto(`${BASE}/widget/${agent}`); await wait(1300);
  const ask = async (t: string) => { await w.type("#input", t); await w.keyboard.press("Enter"); await wait(2600); };
  await ask("What size Dutch oven do I need?");
  await save("widget", await w.screenshot());
  await w.click("#resetBtn"); await wait(500);
  await ask("What is your return policy?");
  await w.click("#humanBtn"); await wait(1500);
  await w.setViewport({ width: 700, height: 520, deviceScaleFactor: 2.4 }); await wait(500);
  const mine = (await call(page, ws, "GET", "/api/conversations?status=active")).data.sort((a: any, b: any) => b.createdAt.localeCompare(a.createdAt))[0];
  const sent = await call(page, ws, "POST", `/api/conversations/${mine.id}/reply`, { content: "Hi, Maya here. Your return has arrived, so I'll refund $148 to your card by tomorrow at 5 pm." });
  if (!sent.ok) throw new Error(JSON.stringify(sent.data));
  await w.waitForSelector(".kept", { timeout: 15000 }); await wait(700);
  await save("promise-seen", await w.screenshot());

  fs.writeFileSync("src/site/shots.json", JSON.stringify(sizes, null, 2) + "\n");
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
