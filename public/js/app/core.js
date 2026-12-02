// Dashboard core: API client, state, router, live events, small UI kit.
import { markdown, esc } from "../md.js";
export { markdown, esc };

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export const state = { me: null, agents: [], catalog: null, members: [], route: [] };

export async function api(method, url, body, { raw = false } = {}) {
  const headers = { "x-requested-with": "parley" };
  const ws = localStorage.getItem("parley:ws");
  if (ws) headers["x-workspace-id"] = ws;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.includes("/api/me")) { location.href = "/login"; throw new Error("Signed out"); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Stream an SSE POST (used by playground + Backstage). onEvent(event, data)
export async function stream(url, body, onEvent) {
  const res = await api("POST", url, body, { raw: true });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `HTTP ${res.status}`); }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = chunk.match(/^event: (.+)$/m)?.[1];
      const data = chunk.match(/^data: (.+)$/m)?.[1];
      if (ev && data) onEvent(ev, JSON.parse(data));
    }
  }
}

export const can = (p) => state.me?.permissions?.includes(p);

// ---------- live events ----------
const listeners = new Set();
export const onLive = (fn) => (listeners.add(fn), () => listeners.delete(fn));
let es = null;
export function connectLive() {
  es?.close();
  // EventSource can't send headers; the workspace is picked from the cookie session + query.
  es = new EventSource(`/api/events?ws=${encodeURIComponent(localStorage.getItem("parley:ws") || "")}`);
  for (const ev of ["message", "conversation", "lead", "job", "note"]) es.addEventListener(ev, (e) => { const d = JSON.parse(e.data); listeners.forEach((fn) => fn(ev, d)); });
}

// ---------- toast / modal / confirm ----------
let tt;
export function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (err ? " err" : "");
  clearTimeout(tt);
  tt = setTimeout(() => (t.className = "toast" + (err ? " err" : "")), 2600);
}
export const fail = (e) => toast(e.message || String(e), true);

export function modal({ title, body, actions = [], wide = false, onOpen }) {
  const wrap = document.createElement("div");
  wrap.className = "modal-wrap";
  wrap.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header><h3>${esc(title)}</h3><button class="icon" data-x aria-label="Close">✕</button></header>
    <div class="modal-body">${body}</div>
    ${actions.length ? `<footer>${actions.map((a, i) => `<button class="btn ${a.kind || ""}" data-a="${i}">${esc(a.label)}</button>`).join("")}</footer>` : ""}
  </div>`;
  const close = () => wrap.remove();
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
  wrap.querySelector("[data-x]").onclick = close;
  wrap.querySelectorAll("[data-a]").forEach((b) => (b.onclick = async () => {
    const a = actions[+b.dataset.a];
    try { b.disabled = true; if ((await a.run?.(wrap)) !== false) close(); } catch (e) { fail(e); } finally { b.disabled = false; }
  }));
  document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k); } });
  document.body.appendChild(wrap);
  onOpen?.(wrap);
  wrap.querySelector("input,textarea,select")?.focus();
  return { el: wrap, close };
}
export const confirmDialog = (title, text, label = "Confirm", kind = "danger") =>
  new Promise((resolve) => modal({ title, body: `<p style="margin:0;color:var(--ink-2)">${text}</p>`, actions: [{ label: "Cancel", run: () => resolve(false) }, { label, kind, run: () => resolve(true) }] }));

// ---------- format helpers ----------
export const fmt = (n) => (n == null ? "–" : new Intl.NumberFormat().format(Math.round(n * 10) / 10));
export const pct = (n) => (n == null ? "–" : Math.round(n * 100) + "%");
export function ago(iso) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
export const minutes = (m) => (m == null ? "–" : m < 1 ? "<1m" : m < 60 ? `${Math.round(m)}m` : `${Math.round(m / 6) / 10}h`);
export const memberName = (id) => state.members.find((m) => m.userId === id)?.user?.name || (id?.startsWith("api:") ? "API" : id ? "Unknown" : "Unassigned");

export const ICON = {
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>',
  url: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  crawl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v5"/></svg>',
  qa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/></svg>',
  notion: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7v10M8 7l8 10M16 7v10"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5"/></svg>',
};

export const CHANNEL_LABEL = { web: "Website", playground: "Playground", api: "API", slack: "Slack", whatsapp: "WhatsApp", messenger: "Messenger", instagram: "Instagram", telegram: "Telegram", email: "Email", voice: "Phone", sms: "SMS" };
export const STATUS_LABEL = { bot: "AI", open: "Open", pending: "Pending", resolved: "Resolved", closed: "Closed" };

// Two-way bind simple form fields: <input data-k="a.b.c">
export function readForm(root) {
  const out = {};
  for (const el of $$("[data-k]", root)) {
    let v = el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? null : Number(el.value)) : el.value;
    if (el.dataset.list !== undefined) v = String(v).split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    el.dataset.k.split(".").reduce((o, k, i, arr) => (i === arr.length - 1 ? (o[k] = v) : (o[k] ??= {})), out);
  }
  return out;
}

export async function copy(text) {
  await navigator.clipboard.writeText(text);
  toast("Copied to clipboard");
}

export const field = (label, input, hint) => `<div><label class="label">${label}</label>${input}${hint ? `<div class="hint">${hint}</div>` : ""}</div>`;
export const input = (k, v, attrs = "") => `<input class="input" data-k="${k}" value="${esc(v ?? "")}" ${attrs}/>`;
export const textarea = (k, v, rows = 4, attrs = "") => `<textarea class="textarea" data-k="${k}" rows="${rows}" ${attrs}>${esc(v ?? "")}</textarea>`;
export const select = (k, v, options, attrs = "") => `<select class="select" data-k="${k}" ${attrs}>${options.map(([val, lab]) => `<option value="${esc(val)}" ${String(v) === String(val) ? "selected" : ""}>${esc(lab)}</option>`).join("")}</select>`;
export const toggle = (k, v, title, sub) => `<label class="switch"><input type="checkbox" data-k="${k}" ${v ? "checked" : ""}/><div><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</div></label>`;
