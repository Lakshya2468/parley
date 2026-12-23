// Turns the take from film.ts into public/site/film/beyond.mp4, with a poster and captions.
// Each frame is drawn in Chrome on a canvas, so type and rounded corners are as crisp as the app's own.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { need, openBrowser } from "./browser";
import { makeTrack } from "./music";
import type { Scene } from "./film";

const TAKE = process.env.FILM_DIR || path.join(os.tmpdir(), "beyond-film"), OUT = path.join(process.cwd(), "public/site/film");
const FPS = 30, WORKERS = 4, FADE = 0.55;

/** What each scene says. `at` is seconds into the scene as cut. */
type Card = { kind: "card"; dur: number; tone: "ink" | "lilac" | "deep"; lines: string[]; small?: string; mark?: boolean };
type Clip = { kind: "clip"; scene: string; speed?: number; lines: { at: number; text: string }[]; note?: string };
const EDIT: (Card | Clip)[] = [
  { kind: "card", dur: 4.2, tone: "ink", lines: ["“We’ll get back to", "you by Friday.”"] },
  { kind: "card", dur: 3.4, tone: "ink", lines: ["Who remembers", "that on Friday?"] },
  { kind: "card", dur: 4.6, tone: "lilac", mark: true, lines: ["Beyond"], small: "Customer support that keeps its word" },
  { kind: "clip", scene: "shop", lines: [{ at: 0, text: "An AI agent on your website" }, { at: 4.5, text: "It answers from your own content, and shows the source" }] },
  { kind: "clip", scene: "teach", lines: [{ at: 0, text: "Teach it something new" }, { at: 10.5, text: "It knows a moment later" }] },
  { kind: "clip", scene: "procedures", lines: [{ at: 0, text: "Write procedures in plain words" }] },
  { kind: "clip", scene: "connect", lines: [{ at: 0, text: "Connect WhatsApp and Instagram by signing in" }, { at: 8, text: "Pick a number, then test it" }], note: "Sample shop with test accounts. Sign-in pages are skipped." },
  { kind: "clip", scene: "calendar", lines: [{ at: 0, text: "Let it book meetings in Google Calendar" }, { at: 7, text: "With a Google Meet link in every invite" }], note: "Sample shop with test accounts. Sign-in pages are skipped." },
  { kind: "clip", scene: "inbox", lines: [{ at: 0, text: "Every channel lands in one inbox" }, { at: 7.6, text: "Rules send each conversation to the right team" }] },
  { kind: "card", dur: 4, tone: "deep", lines: ["Now the part usually", "left to memory"], small: "Promises" },
  { kind: "clip", scene: "promise", lines: [{ at: 0, text: "Maya tells a customer what will happen, and when" }, { at: 8.6, text: "Beyond hears the promise and sets the deadline" }, { at: 14.4, text: "Kept. The customer sees that too" }] },
  { kind: "clip", scene: "list", lines: [{ at: 0, text: "Every promise has an owner and a deadline" }, { at: 3.4, text: "Anything late stands out" }, { at: 6.8, text: "And you can see how often you keep your word" }] },
  { kind: "clip", scene: "numbers", lines: [{ at: 0, text: "See what customers ask, and what gets solved" }] },
  { kind: "clip", scene: "home", lines: [{ at: 0, text: "And start each day knowing what you owe" }] },
  { kind: "card", dur: 6, tone: "lilac", mark: true, lines: ["Support that", "keeps its word"], small: "Start free. Filmed in the real product, with a sample shop." },
];

/** Runs in the browser: draws frame `n` of the finished film. */
function player(edit: any[], scenes: any[], total: number, FADE_: number) {
  const W = 1920, H = 1080, cv = new OffscreenCanvas(W, H), g = cv.getContext("2d", { alpha: false })!;
  const ease = (k: number) => { const c = Math.max(0, Math.min(1, k)); return c < 0.5 ? 4 * c ** 3 : 1 - (-2 * c + 2) ** 3 / 2; };
  const out = (k: number) => 1 - (1 - Math.max(0, Math.min(1, k))) ** 4;
  const cache = new Map<string, Promise<ImageBitmap>>();
  const image = (f: string) => { let p = cache.get(f); if (!p) { p = fetch(`/f?p=${encodeURIComponent(f)}`).then((r) => r.blob()).then((b) => createImageBitmap(b)); cache.set(f, p); if (cache.size > 24) { const k = cache.keys().next().value!; cache.get(k)!.then((b) => b.close()); cache.delete(k); } } return p; };
  const font = (px: number, wt: number, st: string) => { g.font = `${wt} ${px}px "Mona"`; (g as any).fontStretch = st; (g as any).letterSpacing = st === "expanded" ? `${-px * 0.04}px` : "0px"; };
  const blob = (x: number, y: number, r: number, c: string) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c); q.addColorStop(1, c.slice(0, 7) + "00"); g.fillStyle = q; g.fillRect(0, 0, W, H); };
  const ground = (t: number) => {
    const l = g.createLinearGradient(0, 0, 0, H); l.addColorStop(0, "#d3cdff"); l.addColorStop(1, "#b5a4ff"); g.fillStyle = l; g.fillRect(0, 0, W, H);
    const s = Math.sin(t / 9), c = Math.cos(t / 11); blob(160 + 140 * s, H + 40, 900, "#ff9ec7ee"); blob(W - 120 + 90 * c, -60, 1000, "#7a52ffee"); blob(1120 - 160 * s, H + 160, 820, "#ffd2a8ee");
  };
  const mark = (x: number, y: number, s: number, turn: number) => {
    g.save(); g.translate(x, y); g.beginPath(); g.roundRect(-s / 2, -s / 2, s, s, s * 0.28); g.fillStyle = "#0b0a0f"; g.fill();
    g.rotate(turn); const r = s * 0.34; g.beginPath(); g.moveTo(0, -r); for (const [ax, ay] of [[r, 0], [0, r], [-r, 0], [0, -r]]) g.quadraticCurveTo(0, 0, ax, ay); g.fillStyle = "#a18bff"; g.fill(); g.restore();
  };
  const cursor = (x: number, y: number, s: number, press: number) => {
    if (press > 0 && press < 1) { g.beginPath(); g.arc(x, y, 8 + 34 * out(press), 0, 7); g.strokeStyle = `rgba(91,43,255,${0.65 * (1 - press)})`; g.lineWidth = 4; g.stroke(); }
    g.save(); g.translate(x, y); g.scale(s, s); g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = 8; g.shadowOffsetY = 3;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 25); g.lineTo(6.200, 19.500); g.lineTo(10.500, 29); g.lineTo(15, 27); g.lineTo(10.800, 17.800); g.lineTo(19, 17.200); g.closePath(); g.fillStyle = "#0b0a0f"; g.fill(); g.shadowColor = "transparent"; g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); g.restore();
  };
  const reveal = (text: string, x: number, y: number, k: number, px: number) => { g.save(); g.beginPath(); g.rect(0, y - px * 1.02, W, px * 1.34); g.clip(); g.fillText(text, x, y + (1 - out(k)) * px * 1.25); g.restore(); };

  async function card(e: any, t: number) {
    if (e.tone === "lilac") ground(e.start + t); else { g.fillStyle = e.tone === "deep" ? "#1c0b4f" : "#0b0a0f"; g.fillRect(0, 0, W, H); if (e.tone === "deep") blob(W, 0, 1100, "#5b2bffaa"); }
    const px = e.lines[0] === "Beyond" ? 230 : 136; g.textAlign = "center"; font(px, 800, "expanded"); g.fillStyle = e.tone === "lilac" ? "#0b0a0f" : "#ffffff";
    const block = e.lines.length * px * 1.02 + (e.mark ? 190 : 0) + (e.small ? 84 : 0); let y = (H - block) / 2;
    if (e.mark) { const k = out(t / 0.8); g.globalAlpha = k; mark(W / 2, y + 66, 132 * (0.7 + 0.3 * k), (1 - k) * -1.6); g.globalAlpha = 1; y += 190; }
    for (const [i, line] of e.lines.entries()) { y += i ? px * 1.02 : px * 0.8; reveal(line, W / 2, y, (t - 0.2 - i * 0.13) / 0.8, px); }
    if (e.small) { font(38, 560, "normal"); g.globalAlpha = out((t - 0.8) / 0.8) * 0.82; g.fillText(e.small, W / 2, y + 96); g.globalAlpha = 1; }
  }
  const at = (list: any[], t: number) => { let lo = 0, hi = list.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m].t <= t) lo = m; else hi = m - 1; } return lo; };

  async function clip(e: any, t: number) {
    const sc = scenes.find((s) => s.name === e.scene), now = sc.start + t * 1000 * (e.speed || 1);
    ground(e.start + t);
    const two = sc.tracks.length > 1, TOP = 52, BOX = 866;
    const boxes = two ? [{ w: 1290, h: 726 }, { w: 475, h: 726 }] : [{ w: BOX * 16 / 9, h: BOX }];
    const gap = 26, wide = boxes.reduce((a, b) => a + b.w, 0) + gap * (boxes.length - 1); let x = (W - wide) / 2; const rise = (1 - out(t / 0.9)) * 70;
    for (const [i, tr] of sc.tracks.entries()) {
      const b = boxes[i], y = (two ? 118 : TOP) + rise * (1 + i * 0.5), f = tr.frames[at(tr.frames, now)], img = await image(f.f);
      // The camera eases from wherever it was to the next thing worth looking at.
      let cam = { ...tr.cam[0] }; for (const c of tr.cam.slice(1)) { if (c.t > now) break; const k = ease((now - c.t) / 1100); cam = { t: 0, x: cam.x + (c.x - cam.x) * k, y: cam.y + (c.y - cam.y) * k, z: cam.z + (c.z - cam.z) * k }; }
      const vw = tr.w / cam.z, vh = tr.h / cam.z, vx = Math.max(0, Math.min(tr.w - vw, cam.x - vw / 2)), vy = Math.max(0, Math.min(tr.h - vh, cam.y - vh / 2)), sx = img.width / tr.w, sy = img.height / tr.h;
      g.save(); g.shadowColor = "rgba(28,11,79,.45)"; g.shadowBlur = 80; g.shadowOffsetY = 36; g.beginPath(); g.roundRect(x, y, b.w, b.h, 20); g.fillStyle = "#eeeee8"; g.fill(); g.restore();
      g.save(); g.beginPath(); g.roundRect(x, y, b.w, b.h, 20); g.clip(); g.imageSmoothingQuality = "high"; g.drawImage(img, vx * sx, vy * sy, vw * sx, vh * sy, x, y, b.w, b.h);
      if (tr.mouse.length > 1) {
        const n = at(tr.mouse, now), a = tr.mouse[n], c = tr.mouse[n + 1], k = c && c.t - a.t < 60 ? (now - a.t) / (c.t - a.t) : 0, mx = a.x + ((c?.x ?? a.x) - a.x) * k, my = a.y + ((c?.y ?? a.y) - a.y) * k;
        const last = tr.mouse.filter((m: any) => m.click && m.t <= now).at(-1), sc2 = b.w / vw;
        cursor(x + (mx - vx) * sc2, y + (my - vy) * sc2, 1.25, last ? (now - last.t) / 550 : 0);
      }
      g.restore(); g.beginPath(); g.roundRect(x - 0.5, y - 0.5, b.w + 1, b.h + 1, 20); g.strokeStyle = "rgba(11,10,15,.16)"; g.lineWidth = 1; g.stroke();
      x += b.w + gap;
    }
    g.textAlign = "center"; font(46, 780, "expanded"); g.fillStyle = "#0b0a0f"; const y = e.note ? 992 : 1010;
    for (const [i, l] of e.lines.entries()) { const next = e.lines[i + 1]?.at ?? 1e9; if (t < l.at || t >= next) continue; g.globalAlpha = Math.min(1, (next - t) / 0.2); reveal(l.text, W / 2, y, (t - l.at - 0.15) / 0.7, 46); g.globalAlpha = 1; }
    if (e.note) { font(22, 520, "normal"); g.globalAlpha = 0.72; g.fillText(e.note, W / 2, 1040); g.globalAlpha = 1; }
  }
  const one = (e: any, t: number) => (e.kind === "card" ? card(e, t) : clip(e, t));
  async function draw(T: number) {
    const i = Math.max(0, edit.findLastIndex((e) => e.start <= T)), e = edit[i], t = T - e.start, prev = edit[i - 1];
    if (prev && t < FADE_) { await one(prev, T - prev.start); const old = cv.transferToImageBitmap(); await one(e, t); g.globalAlpha = 1 - ease(t / FADE_); g.drawImage(old, 0, 0); g.globalAlpha = 1; old.close(); } else await one(e, t);
    const end = total - T; if (end < 0.8) { g.globalAlpha = 1 - end / 0.8; g.fillStyle = "#0b0a0f"; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  }
  (window as any).still = async (T: number) => { await draw(T); const b = await cv.convertToBlob({ type: "image/png" }); const u = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  (window as any).render = async (from: number, to: number, fps: number, name: string) => {
    const parts: Uint8Array[] = []; let bad: unknown;
    const enc = new VideoEncoder({ output: (c) => { const u = new Uint8Array(c.byteLength); c.copyTo(u); parts.push(u); }, error: (x) => { bad = x; } });
    enc.configure({ codec: "avc1.640032", width: W, height: H, bitrate: 40_000_000, framerate: fps, avc: { format: "annexb" } });
    for (let n = from; n < to; n++) { await draw(n / fps); const v = new VideoFrame(cv, { timestamp: Math.round((n * 1e6) / fps) }); enc.encode(v, { keyFrame: (n - from) % 60 === 0 }); v.close(); while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4)); if (bad) throw bad; }
    await enc.flush(); await fetch(`/part?n=${name}`, { method: "POST", body: new Blob(parts as BlobPart[]) });
  };
}

async function main() {
  const scenes: Scene[] = JSON.parse(fs.readFileSync(path.join(TAKE, "take.json"), "utf8"));
  let T = 0;
  const edit = EDIT.filter((e) => e.kind === "card" || scenes.some((s) => s.name === e.scene)).map((e) => {
    const s = e.kind === "clip" ? scenes.find((x) => x.name === e.scene)! : null, dur = e.kind === "card" ? e.dur : (s!.end - s!.start) / 1000 / (e.speed || 1), start = T;
    T += dur; return { ...e, start, dur };
  });
  const total = T, clicks = edit.flatMap((e) => (e.kind === "clip" ? scenes.find((s) => s.name === e.scene)!.tracks.flatMap((t) => t.mouse.filter((m) => m.click).map((m) => e.start + (m.t - scenes.find((s) => s.name === e.scene)!.start) / 1000 / (e.speed || 1))) : []));
  console.log("Film length", total.toFixed(1), "s"); for (const e of edit) console.log(e.start.toFixed(1).padStart(6), e.kind === "card" ? e.lines.join(" ") : e.scene);
  fs.mkdirSync(OUT, { recursive: true });
  const fontDir = path.join(process.cwd(), ".next/static/media"), css = fs.readdirSync(path.join(process.cwd(), ".next/static/chunks")).filter((f) => f.endsWith(".css")).map((f) => fs.readFileSync(path.join(process.cwd(), ".next/static/chunks", f), "utf8")).join("");
  const latin = [...css.matchAll(/@font-face\{[^}]*Mona Sans[^}]*\}/g)].map((m) => m[0]).find((r) => /unicode-range:\s*U\+\?\?|U\+0+-00FF|U\+0-FF/i.test(r)), font = path.join(fontDir, latin?.match(/media\/([^)"']+\.woff2)/)?.[1] || "missing");
  const server = http.createServer((q, r) => {
    const u = new URL(q.url!, "http://x");
    if (u.pathname === "/f") { const p = path.resolve(u.searchParams.get("p")!); if (!p.startsWith(path.resolve(TAKE))) return r.writeHead(403).end(); return fs.createReadStream(p).pipe(r); }
    if (u.pathname === "/font") return fs.createReadStream(font).pipe(r);
    if (u.pathname === "/part") return q.pipe(fs.createWriteStream(path.join(TAKE, `part-${u.searchParams.get("n")}.h264`))).on("finish", () => r.end("ok"));
    r.setHeader("content-type", "text/html"); r.end('<!doctype html><style>@font-face{font-family:Mona;src:url(/font);font-weight:200 900;font-stretch:75% 125%}</style><body>');
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${(server.address() as any).port}/`, browser = await openBrowser(800, 600, 1);
  const open = async () => { const p = await browser.newPage(); p.on("pageerror", (e: any) => console.log("page:", e.message)); await p.evaluateOnNewDocument("globalThis.__name = (f) => f"); await p.goto(url); await p.evaluate(async () => { await Promise.all([document.fonts.load('800 40px "Mona"'), document.fonts.load('560 40px "Mona"')]); }); await p.evaluate(player as any, edit, scenes, total, FADE); return p; };

  if (process.env.STILLS) { const p = await open(); for (const t of process.env.STILLS.split(",")) fs.writeFileSync(path.join(TAKE, `still-${t.padStart(5, "0")}.png`), Buffer.from(await p.evaluate((x: number) => (window as any).still(x), +t), "base64")); process.exit(0); }

  const frames = Math.round(total * FPS), size = Math.ceil(frames / WORKERS / 60) * 60;
  await Promise.all(Array.from({ length: WORKERS }, async (_, i) => { const p = await open(); await p.evaluate((a: number, b: number, f: number, n: string) => (window as any).render(a, b, f, n), i * size, Math.min(frames, (i + 1) * size), FPS, String(i)); }));
  const poster = await (await open()).evaluate((x: number) => (window as any).still(x), edit.find((e) => e.kind === "clip" && e.scene === "promise")!.start + 12.5);
  await need("sharp")(Buffer.from(poster, "base64")).webp({ quality: 86 }).toFile(path.join(OUT, "poster.webp"));
  await browser.close(); server.close();

  const joined = path.join(TAKE, "all.h264"), wav = path.join(TAKE, "music.wav");
  fs.writeFileSync(joined, Buffer.concat(Array.from({ length: WORKERS }, (_, i) => fs.readFileSync(path.join(TAKE, `part-${i}.h264`)))));
  fs.writeFileSync(wav, makeTrack(total, clicks));
  const ff = process.env.FFMPEG || (() => { try { return need("@ffmpeg-installer/ffmpeg").path; } catch { return "ffmpeg"; } })();
  const run = spawnSync(ff, ["-y", "-loglevel", "error", "-r", String(FPS), "-i", joined, "-i", wav, "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-tune", "animation", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", path.join(OUT, "beyond.mp4")], { stdio: "inherit" });
  if (run.status) throw new Error("ffmpeg failed");

  const stamp = (s: number) => new Date(s * 1000).toISOString().slice(11, 23), cues = edit.flatMap((e) => (e.kind === "card" ? [{ a: e.start, b: e.start + e.dur, t: [e.lines.join(" "), e.small].filter(Boolean).join(". ") }] : e.lines.map((l, i) => ({ a: e.start + l.at, b: e.start + (e.lines[i + 1]?.at ?? e.dur), t: l.text }))));
  fs.writeFileSync(path.join(OUT, "beyond.vtt"), "WEBVTT\n\n" + cues.map((c) => `${stamp(c.a)} --> ${stamp(c.b - 0.05)}\n${c.t}\n`).join("\n"));
  console.log("Saved", path.join(OUT, "beyond.mp4"), (fs.statSync(path.join(OUT, "beyond.mp4")).size / 1e6).toFixed(1) + " MB");
}
main().catch((e) => { console.error(e); process.exit(1); });
