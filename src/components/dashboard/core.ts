// Dashboard core: API client, live events, formatting helpers, labels.
import { readSse } from "@/lib/md";
export { markdown, esc } from "@/lib/md";

const WS_KEY = "beyond:ws";
export const currentWs = () => (typeof localStorage === "undefined" ? "" : localStorage.getItem(WS_KEY) || "");
export const setWs = (id: string | null) => (id ? localStorage.setItem(WS_KEY, id) : localStorage.removeItem(WS_KEY));

function headers(json: boolean) {
  const h: Record<string, string> = { "x-requested-with": "beyond" };
  const ws = currentWs();
  if (ws) h["x-workspace-id"] = ws;
  if (json) h["content-type"] = "application/json";
  return h;
}

export async function apiRaw(method: string, url: string, body?: unknown) {
  return fetch(url, { method, headers: headers(body !== undefined), body: body !== undefined ? JSON.stringify(body) : undefined });
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await apiRaw(method, url, body);
  const data = await res.json().catch(() => ({}));
  // A full load on purpose: sign-in is a separate app shell.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (res.status === 401 && !url.includes("/api/me")) { location.assign("/login"); throw new Error("Signed out"); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

/** Stream an SSE POST (Backstage). onEvent(event, data). */
export async function stream(url: string, body: unknown, onEvent: (event: string, data: any) => void) {
  const res = await apiRaw("POST", url, body);
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `HTTP ${res.status}`); }
  await readSse(res, onEvent);
}

// ---------- live events ----------
export type LiveEvent = "message" | "conversation" | "lead" | "job" | "note" | "promise";
type Listener = (ev: LiveEvent, data: any) => void;
const listeners = new Set<Listener>();
export const onLive = (fn: Listener) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
let es: EventSource | null = null;
export function connectLive() {
  es?.close();
  // EventSource can't send headers; the workspace comes from the cookie session + query.
  es = new EventSource(`/api/events?ws=${encodeURIComponent(currentWs())}`);
  for (const ev of ["message", "conversation", "lead", "job", "note", "promise"] as LiveEvent[]) {
    es.addEventListener(ev, (e) => { const d = JSON.parse((e as MessageEvent).data); listeners.forEach((fn) => fn(ev, d)); });
  }
  return () => { es?.close(); es = null; };
}

/**
 * Follow a background job (crawl, Notion import, test run) until it ends.
 * Live events give progress; a slow poll of /api/jobs/:id covers a dropped event stream.
 * Calls onUpdate for every change and resolves with the final state ("done" or "error").
 */
export function watchJob(jobId: string, onUpdate: (d: any) => void) {
  return new Promise<any>((resolve) => {
    let finished = false;
    const finish = (d: any) => {
      if (finished) return;
      finished = true; off(); clearInterval(poll);
      onUpdate(d); resolve(d);
    };
    const handle = (d: any) => { if (finished) return; if (d.status === "done" || d.status === "error") finish(d); else onUpdate(d); };
    const off = onLive((ev, d) => { if (ev === "job" && d.jobId === jobId) handle(d); });
    const poll = setInterval(() => { api("GET", `/api/jobs/${jobId}`).then((d) => { if (d.status === "done" || d.status === "error") handle({ jobId, ...d }); }).catch(() => {}); }, 3000);
  });
}

// ---------- format helpers ----------
export const fmt = (n: number | null | undefined) => (n == null ? "–" : new Intl.NumberFormat().format(Math.round(n * 10) / 10));
export const pct = (n: number | null | undefined) => (n == null ? "–" : Math.round(n * 100) + "%");
export function ago(iso: string | null | undefined) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
export const minutes = (m: number | null | undefined) => (m == null ? "–" : m < 1 ? "<1m" : m < 60 ? `${Math.round(m)}m` : `${Math.round(m / 6) / 10}h`);

export const CHANNEL_LABEL: Record<string, string> = { web: "Website", playground: "Playground", api: "API", slack: "Slack", whatsapp: "WhatsApp", messenger: "Messenger", instagram: "Instagram", telegram: "Telegram", email: "Email", voice: "Phone", sms: "SMS" };
export const STATUS_LABEL: Record<string, string> = { bot: "AI", open: "Open", pending: "Pending", resolved: "Resolved", closed: "Closed" };

/**
 * Read uncontrolled form fields marked `data-k="a.b.c"` under `root` into a nested object.
 * Checkboxes give booleans, number inputs numbers (or null), `data-list` fields string arrays.
 */
export function readForm(root: ParentNode | null): Record<string, any> {
  const out: Record<string, any> = {};
  if (!root) return out;
  for (const el of root.querySelectorAll<HTMLInputElement>("[data-k]")) {
    let v: any = el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? null : Number(el.value)) : el.value;
    if (el.dataset.list !== undefined) v = String(v).split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    el.dataset.k!.split(".").reduce((o: any, k, i, arr) => (i === arr.length - 1 ? (o[k] = v) : (o[k] ??= {})), out);
  }
  return out;
}

/** Download a dashboard API response as a file (keeps the workspace header). */
export async function download(url: string, filename: string) {
  const r = await apiRaw("GET", url);
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  const href = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement("a"), { href, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
