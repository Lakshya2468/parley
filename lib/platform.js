// Cross-cutting services: audit log, outgoing webhooks, plans & credits, safe outbound fetch, PII redaction.
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import * as S from "./store.js";

// ---------- audit log ----------
export function audit(ctx, action, target = null, meta = null) {
  S.insert("audit", {
    id: S.newId("aud"), workspaceId: ctx.workspace?.id || ctx.workspaceId || null,
    userId: ctx.user?.id || null, apiKeyId: ctx.apiKey?.id || null,
    action, target, meta, ip: ctx.ip || null, at: S.now(),
  });
  S.cap("audit", 20000);
}

// ---------- outgoing webhooks ----------
export const WEBHOOK_EVENTS = {
  "conversation.created": "A visitor started a conversation",
  "message.created": "A message was added to a conversation",
  "conversation.escalated": "A conversation was handed to a human",
  "conversation.resolved": "A conversation was resolved",
  "lead.created": "A lead was captured",
  "csat.submitted": "A visitor rated a conversation",
  "action.executed": "An agent action ran",
};

export function emit(workspaceId, type, data) {
  const hooks = S.find("webhooks", (h) => h.workspaceId === workspaceId && h.enabled && (h.events.includes(type) || h.events.includes("*")));
  for (const h of hooks) deliver(h, { id: S.newId("evt"), type, createdAt: S.now(), data }).catch(() => {});
}

async function deliver(hook, payload, attempt = 1) {
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", hook.secret).update(`${ts}.${body}`).digest("hex");
  let status = 0, error = null;
  try {
    await assertPublicUrl(hook.url);
    const r = await fetch(hook.url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Parley-Webhooks/1.0", "x-parley-event": payload.type, "x-parley-signature": `t=${ts},v1=${sig}` },
      body, signal: AbortSignal.timeout(10000), redirect: "manual",
    });
    status = r.status;
    if (!r.ok) error = `HTTP ${r.status}`;
  } catch (e) { error = e.message; }
  S.insert("deliveries", { id: S.newId("dlv"), webhookId: hook.id, workspaceId: hook.workspaceId, event: payload.type, status, error, attempt, at: S.now() });
  S.cap("deliveries", 5000);
  if (error && attempt < 3) setTimeout(() => deliver(hook, payload, attempt + 1).catch(() => {}), attempt * 15000);
}

// ---------- plans & message credits ----------
export const PLANS = {
  free: { name: "Free", price: 0, credits: 100, agents: 1, members: 1, whiteLabel: false },
  hobby: { name: "Hobby", price: 40, credits: 2000, agents: 2, members: 1, whiteLabel: false },
  standard: { name: "Standard", price: 150, credits: 12000, agents: 5, members: 3, whiteLabel: true },
  pro: { name: "Pro", price: 500, credits: 40000, agents: 20, members: 10, whiteLabel: true },
  enterprise: { name: "Enterprise", price: null, credits: 1_000_000, agents: 1000, members: 1000, whiteLabel: true },
};
// Self-hosted installs aren't metered unless you opt in.
export const METERED = process.env.PARLEY_METERED === "1";

function rollPeriod(ws) {
  const start = new Date(ws.credits.periodStart);
  if (Date.now() - start > 30 * 864e5) { ws.credits.used = 0; ws.credits.periodStart = S.now(); S.touch(); }
}
export function creditStatus(ws) {
  rollPeriod(ws);
  const plan = PLANS[ws.plan] || PLANS.free;
  const limit = plan.credits + (ws.credits.extra || 0);
  return { plan: ws.plan, planName: plan.name, used: ws.credits.used, limit, extra: ws.credits.extra || 0, remaining: Math.max(0, limit - ws.credits.used), metered: METERED, periodStart: ws.credits.periodStart, autoRecharge: ws.credits.autoRecharge || { enabled: false, threshold: 100, credits: 1000, maxPerMonth: 3 }, recharges: (ws.credits.recharges || []).slice(-15).reverse(), stripe: !!process.env.STRIPE_SECRET_KEY, pricePer1000: Number(process.env.STRIPE_CREDIT_PRICE_PER_1000 || 1000) };
}
export function hasCredits(ws) {
  return !METERED || creditStatus(ws).remaining > 0;
}
export function consumeCredit(ws, agentId, n = 1) {
  rollPeriod(ws);
  ws.credits.used += n;
  const day = S.now().slice(0, 10);
  let u = S.one("usage", (x) => x.workspaceId === ws.id && x.agentId === agentId && x.day === day);
  if (!u) u = S.insert("usage", { id: S.newId("use"), workspaceId: ws.id, agentId, day, credits: 0 });
  u.credits += n;
  S.touch(ws, u);
  maybeRecharge(ws).catch((e) => console.warn("[parley] auto-recharge:", e.message));
}

// ---------- credit top-ups & auto-recharge ----------
const STRIPE = () => process.env.STRIPE_API_BASE || "https://api.stripe.com";
export const creditPrice = (credits) => Math.round((credits / 1000) * Number(process.env.STRIPE_CREDIT_PRICE_PER_1000 || 1000)); // cents

async function stripe(path, form) {
  const r = await fetch(`${STRIPE()}/v1/${path}`, {
    method: form ? "POST" : "GET",
    headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: form ? new URLSearchParams(form) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error?.message || `Stripe HTTP ${r.status}`);
  return d;
}

/** Add credits, charging the saved card when Stripe is configured. Returns the log entry. */
export async function recharge(ws, credits, reason = "auto") {
  credits = Math.max(100, Math.min(1_000_000, Math.round(Number(credits) || 0)));
  const entry = { id: S.newId("rch"), at: S.now(), credits, amountCents: 0, reason, ok: false };
  try {
    if (process.env.STRIPE_SECRET_KEY) {
      if (!ws.stripeCustomer) throw new Error("No customer on file yet. Subscribe to a plan or buy credits once first.");
      const pms = await stripe(`payment_methods?customer=${ws.stripeCustomer}&type=card&limit=1`);
      const pm = pms.data?.[0]?.id;
      if (!pm) throw new Error("No saved card on file.");
      entry.amountCents = creditPrice(credits);
      const pi = await stripe("payment_intents", { amount: String(entry.amountCents), currency: "usd", customer: ws.stripeCustomer, payment_method: pm, off_session: "true", confirm: "true", description: `Parley credits: ${credits}`, "metadata[workspaceId]": ws.id, "metadata[credits]": String(credits) });
      entry.stripeId = pi.id;
      entry.ok = pi.status === "succeeded";
      if (!entry.ok) entry.error = `Payment ${pi.status}`;
    } else {
      entry.ok = true;
      entry.note = "Self-hosted: credits added without payment";
    }
  } catch (e) { entry.error = e.message; }
  if (entry.ok) ws.credits.extra = (ws.credits.extra || 0) + credits;
  ws.credits.recharges = [...(ws.credits.recharges || []), entry].slice(-50);
  S.touch(ws);
  audit({ workspace: ws }, entry.ok ? "billing.recharge" : "billing.recharge_failed", String(credits), { reason, error: entry.error, amountCents: entry.amountCents });
  return entry;
}

const recharging = new Set();
export async function maybeRecharge(ws) {
  const ar = ws.credits.autoRecharge;
  if (!METERED || !ar?.enabled || recharging.has(ws.id)) return null;
  if (creditStatus(ws).remaining > Number(ar.threshold ?? 100)) return null;
  const month = S.now().slice(0, 7);
  const thisMonth = (ws.credits.recharges || []).filter((r) => r.reason === "auto" && r.at.startsWith(month));
  if (thisMonth.filter((r) => r.ok).length >= Number(ar.maxPerMonth ?? 3)) return { skipped: "monthly limit reached" };
  if (thisMonth.some((r) => !r.ok && Date.now() - new Date(r.at) < 3600_000)) return { skipped: "recent failure, retrying later" };
  recharging.add(ws.id);
  try { return await recharge(ws, Number(ar.credits) || 1000, "auto"); }
  finally { recharging.delete(ws.id); }
}
export function planAllows(ws, what) {
  const plan = PLANS[ws.plan] || PLANS.free;
  if (!METERED) return true;
  if (what === "agent") return S.find("agents", (a) => a.workspaceId === ws.id).length < plan.agents;
  if (what === "member") return S.find("members", (m) => m.workspaceId === ws.id).length < plan.members;
  if (what === "whiteLabel") return plan.whiteLabel;
  return true;
}

// ---------- safe outbound HTTP (blocks requests to private networks) ----------
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
}
export async function assertPublicUrl(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http(s) URLs are allowed");
  if (process.env.PARLEY_ALLOW_PRIVATE_URLS === "1") return u;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((r) => r.address);
  if (!ips.length || ips.some(privateIp)) throw new Error(`Refusing to call a private/internal address (${u.hostname})`);
  return u;
}
export async function safeFetch(url, opts = {}) {
  await assertPublicUrl(url);
  const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(opts.timeout || 15000), ...opts });
  if (r.status >= 300 && r.status < 400 && r.headers.get("location") && (opts.hops ?? 0) < 4) {
    return safeFetch(new URL(r.headers.get("location"), url).toString(), { ...opts, hops: (opts.hops ?? 0) + 1 });
  }
  return r;
}

// ---------- PII redaction ----------
export function redact(text) {
  return String(text)
    .replace(/\b(?:\d[ -]?){13,19}\b/g, "[card]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/(?:\+?\d[\s().-]?){9,15}\d/g, "[phone]");
}
