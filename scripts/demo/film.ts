// Records the product film: drives the real app on the sample shop and keeps every frame the browser paints,
// plus where the pointer was and what the camera should look at. film-cut.ts turns that into the video.
//   npx tsx scripts/demo/server.ts --prod   then   npx tsx scripts/demo/film.ts   then   npx tsx scripts/demo/film-cut.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BASE, call, openBrowser, preparePage, signIn, wait } from "./browser";

export const TAKE = process.env.FILM_DIR || path.join(os.tmpdir(), "beyond-film");
const W = 1520, H = 855;

type Log = { t: number; x: number; y: number; click?: boolean };
type Cam = { t: number; x: number; y: number; z: number };
export type Track = { w: number; h: number; frames: { t: number; f: string }[]; mouse: Log[]; cam: Cam[] };
export type Scene = { name: string; start: number; end: number; tracks: Track[] };

const ease = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

/** One browser window being filmed. */
class Camera {
  track!: Track; page: any; x = 760; y = 520; private n = 0; private cdp: any; private dir = "";
  constructor(private w: number, private h: number, private scale: number) {}
  async open() {
    const b = await openBrowser(this.w, this.h, this.scale);
    this.page = await b.newPage(); await preparePage(this.page);
    this.page.on("load", () => this.page.addStyleTag({ content: "*{caret-color:auto} ::-webkit-scrollbar{display:none}" }).catch(() => {}));
    this.cdp = await this.page.createCDPSession();
    this.cdp.on("Page.screencastFrame", ({ data, sessionId, metadata }: any) => {
      this.cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      const f = path.join(this.dir, `${String(this.n++).padStart(5, "0")}.jpg`);
      fs.writeFileSync(f, Buffer.from(data, "base64"));
      this.track.frames.push({ t: metadata.timestamp ? metadata.timestamp * 1000 : Date.now(), f });
    });
    return this;
  }
  async roll(scene: string, i: number) {
    this.dir = path.join(TAKE, `${scene}-${i}`); fs.rmSync(this.dir, { recursive: true, force: true }); fs.mkdirSync(this.dir, { recursive: true }); this.n = 0;
    this.track = { w: this.w, h: this.h, frames: [], mouse: [{ t: Date.now(), x: this.x, y: this.y }], cam: [{ t: Date.now(), x: this.w / 2, y: this.h / 2, z: 1 }] };
    await this.cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: this.w * this.scale, maxHeight: this.h * this.scale, everyNthFrame: 1 });
  }
  async cut() { await this.cdp.send("Page.stopScreencast"); return this.track; }

  async box(sel: string, text?: string) {
    const h = await this.page.waitForFunction((s: string, t?: string) => [...document.querySelectorAll(s)].find((e) => (!t || e.textContent?.trim().includes(t)) && (e as HTMLElement).getClientRects().length), { timeout: 15_000 }, sel, text);
    await h.evaluate((e: Element) => { const r = e.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 40) e.scrollIntoView({ block: "center", behavior: "smooth" }); });
    await wait(180); // let a smooth scroll get going before checking that it has stopped
    let last = await h.boundingBox();
    for (let i = 0; i < 20; i++) { await wait(80); const b = await h.boundingBox(); if (Math.abs(b.y - last.y) < 0.5) break; last = b; }
    return h.boundingBox();
  }
  async move(x: number, y: number) {
    const [x0, y0] = [this.x, this.y], d = Math.hypot(x - x0, y - y0), ms = Math.min(950, 320 + d * 0.75), t0 = Date.now();
    for (let k = 0; k < 1;) { k = Math.min(1, (Date.now() - t0) / ms); const e = ease(k); this.x = x0 + (x - x0) * e; this.y = y0 + (y - y0) * e; await this.page.mouse.move(this.x, this.y); this.track.mouse.push({ t: Date.now(), x: this.x, y: this.y }); await wait(12); }
  }
  async click(sel: string, text?: string) {
    const b = await this.box(sel, text);
    await this.move(b.x + Math.min(b.width / 2, 120), b.y + b.height / 2); await wait(160);
    this.track.mouse.push({ t: Date.now(), x: this.x, y: this.y, click: true });
    await this.page.mouse.down(); await wait(60); await this.page.mouse.up(); await wait(250);
  }
  async type(text: string, ms = 34) { for (const ch of text) { await this.page.keyboard.type(ch); await wait(ms * (0.6 + Math.random() * 0.8)); } }
  /** Point the camera at something. No selector: back to the whole window. */
  async look(sel?: string, z = 1.5, text?: string, dy = 0) {
    if (!sel) { this.track.cam.push({ t: Date.now(), x: this.w / 2, y: this.h / 2, z: 1 }); return; }
    const b = await this.box(sel, text);
    // Never zoom in so far that the thing itself is cut off.
    this.track.cam.push({ t: Date.now(), x: b.x + b.width / 2, y: b.y + b.height / 2 + dy, z: Math.max(1, Math.min(z, this.w / (b.width + 48))) });
  }
  async scroll(sel: string, by: number, ms = 1500) {
    await this.page.evaluate((s: string, d: number, m: number) => { const el = document.querySelector<HTMLElement>(s)!; el.style.scrollBehavior = "auto"; const a = el.scrollTop, t0 = performance.now(); const step = (t: number) => { const k = Math.min(1, (t - t0) / m), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; el.scrollTop = a + d * e; if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }, sel, by, ms);
    await wait(ms + 120);
  }
  go = async (p: string, ms = 900) => { await this.page.goto(BASE + p, { waitUntil: "load" }); await wait(ms); };
}

async function main() {
  // ONLY=shop,list retakes just those scenes and keeps the rest of the last take.
  const only = process.env.ONLY?.split(",");
  if (!only) fs.rmSync(TAKE, { recursive: true, force: true });
  fs.mkdirSync(TAKE, { recursive: true });
  const app = await new Camera(W, H, 1.6).open(), chat = await new Camera(440, 672, 2).open();
  const { workspace: ws, agent, conv } = await signIn(app.page);
  // Start from nothing connected, so the film can connect things.
  const hub = (await call(app.page, ws, "GET", "/api/integrations")).data;
  for (const c of hub.connections) await call(app.page, ws, "DELETE", `/api/connections/${c.id}`);
  const full = (await call(app.page, ws, "GET", `/api/agents/${agent}`)).data;
  await call(app.page, ws, "PUT", `/api/agents/${agent}`, { actions: full.actions.filter((a: any) => a.type !== "google_calendar") });
  for (const s of full.sources.filter((x: any) => x.title.startsWith("Is there a holiday"))) await call(app.page, ws, "DELETE", `/api/agents/${agent}/sources/${s.id}`);

  const scenes: Scene[] = only ? JSON.parse(fs.readFileSync(path.join(TAKE, "take.json"), "utf8")).filter((s: Scene) => !only.includes(s.name)) : [];
  const scene = async (name: string, cams: Camera[], setup: () => Promise<unknown>, play: () => Promise<unknown>) => {
    if (only && !only.includes(name)) return;
    await setup();
    for (const [i, c] of cams.entries()) await c.roll(name, i);
    await wait(350);
    const start = Date.now(); await play(); const end = Date.now();
    scenes.push({ name, start, end, tracks: await Promise.all(cams.map((c) => c.cut())) });
    console.log(name, ((end - start) / 1000).toFixed(1) + "s", scenes.at(-1)!.tracks.map((t) => t.frames.length).join("+"), "frames");
    fs.writeFileSync(path.join(TAKE, "take.json"), JSON.stringify(scenes));
  };
  const tab = (t: string) => `/app/agents/${agent}/${t}`;

  await scene("shop", [app], () => app.go(`/demo.html?agent=${agent}`, 1800), async () => {
    await wait(700); await app.click(".help"); await wait(900);
    const f = await (await app.page.waitForSelector("iframe")).contentFrame();
    const r = await app.box("iframe"); app.track.cam.push({ t: Date.now(), x: r.x + r.width / 2, y: r.y + r.height / 2, z: 1.75 });
    const inp = await (await f.waitForSelector("#input")).boundingBox();
    await app.move(inp.x + 90, inp.y + inp.height / 2); await app.page.mouse.click(app.x, app.y);
    await app.type("What size Dutch oven do I need?"); await wait(250); await app.page.keyboard.press("Enter"); await wait(3600);
    await app.type("Can I return it if it's too big?"); await wait(250); await app.page.keyboard.press("Enter"); await wait(3600);
  });
  await scene("teach", [app], () => app.go(tab("knowledge")), async () => {
    await app.click("#kind button", "Q&A"); await app.look("#kindForm", 1.55); await wait(300);
    await app.click("#kindForm input"); await app.type("Is there a holiday deadline?");
    await app.click("#kindForm textarea"); await app.type("Order by December 20 for delivery before the holidays. Express can still make it until the 23rd.", 20);
    await wait(250); await app.click("#kAdd"); await wait(1300); await app.look();
    await app.click(".tabs a", "Playground"); await wait(1200);
    const f = await (await app.page.waitForSelector("iframe")).contentFrame(), r = await app.box("iframe");
    app.track.cam.push({ t: Date.now(), x: r.x + r.width / 2, y: r.y + r.height / 2, z: 1.5 });
    const inp = await (await f.waitForSelector("#input")).boundingBox();
    await app.move(inp.x + 90, inp.y + inp.height / 2); await app.page.mouse.click(app.x, app.y);
    await app.type("is there a deadline for the holidays?"); await app.page.keyboard.press("Enter"); await wait(3800);
  });
  await scene("procedures", [app], () => app.go(tab("procedures")), async () => {
    await wait(500); await app.look(".main .card textarea", 1.3); await wait(3800); await app.look(); await app.scroll(".main", 480, 1700); await wait(900);
  });
  await scene("connect", [app], () => app.go("/app/integrations"), async () => {
    await wait(900); await app.click('[data-connect="whatsapp"]'); await wait(2600);
    await app.page.evaluate((u: string) => { location.href = u; }, tab("channels")); await app.page.waitForSelector('[data-oneclick="whatsapp"]'); await wait(700);
    await app.click('[data-oneclick="whatsapp"]'); await app.look(".modal", 1.5); await wait(900); await app.click(".modal .asset"); await wait(1100);
    await app.look("#whatsapp", 1.6); await wait(500); await app.click('[data-test="whatsapp"]'); await wait(2200); await app.look(); await wait(300);
    await app.click('[data-oneclick="instagram"]'); await wait(700); await app.click(".modal .asset"); await wait(1500);
  });
  await scene("calendar", [app], () => app.go(tab("actions")), async () => {
    await app.click("button", "Add action"); await wait(700); await app.click("button, [role=menuitem]", "Google Calendar"); await wait(900);
    await app.look("#google_calendar", 1.2, undefined, 90); await app.click("button", "Connect Google"); await wait(2600);
    await app.look("#google_calendar", 1.2, undefined, 170);
    await app.click('input[placeholder="Product demo"]'); await app.type("Kitchen planning call"); await wait(1500); await app.look(); await app.click("button", "Save actions"); await app.page.waitForFunction(() => document.body.innerText.includes("Actions saved"), { timeout: 5000 }); await wait(1300);
  });
  let mine = "";
  await scene("promise", [app, chat], async () => {
    await chat.go(`/widget/${agent}`, 1200);
    const f = async (t: string) => { await chat.page.type("#input", t); await chat.page.keyboard.press("Enter"); await wait(2200); };
    await f("What is your return policy?");
    await chat.page.click("#humanBtn"); await wait(1200);
    mine = await chat.page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("beyond:agt"))!)!).conversationId);
    await app.go(`/app/inbox/${mine}`, 1500);
  }, async () => {
    await wait(700); await app.look("#reply", 1.4, undefined, -120); await app.click("#reply");
    await app.type("Hi, it's Maya. Your return has arrived, so I'll refund $148 to your card by tomorrow at 5 pm.", 38); await wait(300);
    await app.click("#send"); await app.page.waitForSelector(".promise-strip", { timeout: 15_000 }); await wait(400);
    await app.look(".promise-strip", 1.4, undefined, 100); await wait(4600);
    await app.click(".promise-strip button", "Mark kept"); await wait(4200);
  });
  await scene("list", [app], () => app.go("/app/promises"), async () => {
    await wait(2200); await app.click("#promiseTabs button", "Overdue"); await wait(900); await app.look(".promise", 1.2); await wait(1900); await app.look();
    await app.click("#promiseTabs button", "Kept"); await wait(1000); await app.scroll(".main", 420, 1500); await wait(700);
  });
  await scene("inbox", [app], () => app.go("/app/inbox"), async () => {
    await wait(700); await app.click(".conv-item", "Aisha"); await wait(1500); await app.click(".conv-item", "Hannah"); await wait(900); await app.look("#tx", 1.3); await wait(3000); await app.look(); await wait(300);
    await app.page.evaluate((u: string) => { location.href = u; }, "/app/settings/helpdesk"); await app.page.waitForSelector("#addRule"); await wait(400);
    await wait(300); await app.scroll(".main", 330, 1500); await wait(2000);
  });
  await scene("numbers", [app], () => app.go("/app/analytics"), async () => { await wait(2300); await app.scroll(".main", 460, 1900); await wait(1500); });
  await scene("home", [app], () => app.go("/app"), async () => { await wait(3200); });
  void conv;
  console.log("Take saved in", TAKE);
  process.exit(0);
}
if (process.argv[1]?.endsWith("film.ts")) main().catch((e) => { console.error(e); process.exit(1); });
