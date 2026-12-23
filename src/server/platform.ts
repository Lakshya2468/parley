// Cross-cutting services: audit log, outgoing webhooks, plans & credits, safe outbound fetch, PII redaction.
import { env } from "./env";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { and, count, eq, lt, sql } from "drizzle-orm";
import { db, T, type Agent, type Workspace, type User, type ApiKey } from "./repo";
import { newId, now, sleep, errMsg } from "./util";
import { background } from "./background";
import { GUIDE_NAMES } from "./models";
import type { AutoRecharge, RechargeEntry } from "./types";

// ---------- audit log ----------
export type AuditCtx = { workspace?: Workspace | null; workspaceId?: string | null; user?: User | null; apiKey?: ApiKey | null; ip?: string };
export async function audit(ctx: AuditCtx, action: string, target: string | null = null, meta: Record<string, unknown> | null = null) {
  try {
    await db().insert(T.auditLogs).values({
      id: newId("aud"), workspaceId: ctx.workspace?.id || ctx.workspaceId || null, userId: ctx.user?.id || null, apiKeyId: ctx.apiKey?.id || null,
      action, target, meta: meta ? JSON.parse(JSON.stringify(meta)) : null, ip: ctx.ip || null,
    });
  } catch (e) { console.warn("[beyond] audit write failed:", errMsg(e)); }
}

// ---------- outgoing webhooks ----------
export const WEBHOOK_EVENTS: Record<string, string> = {
  "conversation.created": "A visitor started a conversation",
  "message.created": "A message was added to a conversation",
  "conversation.escalated": "A conversation was handed to a human",
  "conversation.resolved": "A conversation was resolved",
  "lead.created": "A lead was captured",
  "csat.submitted": "A visitor rated a conversation",
  "action.executed": "An agent action ran",
  "promise.created": "Someone promised a customer something",
  "promise.kept": "A promise was kept",
  "promise.broken": "A promise passed its deadline",
  "meeting.booked": "A meeting was booked, moved or cancelled",
};

/** Fire webhooks for an event (in the background; never blocks the caller). */
export function emit(workspaceId: string, type: string, data: unknown) {
  background(async () => {
    const hooks = await db().select().from(T.webhooks).where(and(eq(T.webhooks.workspaceId, workspaceId), eq(T.webhooks.enabled, true)));
    const targets = hooks.filter((h) => h.events.includes(type) || h.events.includes("*"));
    if (!targets.length) return;
    const payload = { id: newId("evt"), type, createdAt: now(), data };
    await Promise.all(targets.map((h) => deliverWithRetry(h, payload)));
  }, "webhook");
}

async function deliverWithRetry(hook: typeof T.webhooks.$inferSelect, payload: { type: string } & Record<string, unknown>) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (await deliver(hook, payload, attempt)) return;
    if (attempt < 3) await sleep(attempt * 15_000);
  }
}
async function deliver(hook: typeof T.webhooks.$inferSelect, payload: { type: string } & Record<string, unknown>, attempt: number) {
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", hook.secret).update(`${ts}.${body}`).digest("hex");
  let status = 0, error: string | null = null;
  try {
    await assertPublicUrl(hook.url);
    const r = await fetch(hook.url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Beyond-Webhooks/1.0", "x-beyond-event": payload.type, "x-beyond-signature": `t=${ts},v1=${sig}`, "x-parley-event": payload.type, "x-parley-signature": `t=${ts},v1=${sig}` },
      body, signal: AbortSignal.timeout(10000), redirect: "manual",
    });
    status = r.status;
    if (!r.ok) error = `HTTP ${r.status}`;
  } catch (e) { error = errMsg(e); }
  await db().insert(T.webhookDeliveries).values({ id: newId("dlv"), webhookId: hook.id, workspaceId: hook.workspaceId, event: payload.type, status, error, attempt }).catch(() => {});
  return !error;
}

// ---------- plans & message credits ----------
export type Plan = { name: string; price: number | null; credits: number; agents: number; members: number; whiteLabel: boolean };
export const PLANS: Record<string, Plan> = {
  free: { name: "Free", price: 0, credits: 100, agents: 1, members: 1, whiteLabel: false },
  hobby: { name: "Hobby", price: 40, credits: 2000, agents: 2, members: 1, whiteLabel: false },
  standard: { name: "Standard", price: 150, credits: 12000, agents: 5, members: 3, whiteLabel: true },
  pro: { name: "Pro", price: 500, credits: 40000, agents: 20, members: 10, whiteLabel: true },
  enterprise: { name: "Enterprise", price: null, credits: 1_000_000, agents: 1000, members: 1000, whiteLabel: true },
};
/** Hosted (SaaS) installs meter usage. Self-hosters can turn it off with BEYOND_METERED=0. */
export const METERED = env("METERED") !== "0";
export const stripeEnabled = () => !!process.env.STRIPE_SECRET_KEY;
/** Without Stripe, plan changes and top-ups are free. Only allowed outside production or when self-hosting. */
export const freeBillingAllowed = () => !stripeEnabled() && (process.env.NODE_ENV !== "production" || env("SELF_HOSTED") === "1" || !METERED);

const PERIOD_MS = 30 * 864e5;
const DEFAULT_AR: AutoRecharge = { enabled: false, threshold: 100, credits: 1000, maxPerMonth: 3 };

async function rollPeriod(ws: Workspace) {
  if (Date.now() - new Date(ws.creditsPeriodStart).getTime() <= PERIOD_MS) return;
  const start = now();
  await db().update(T.workspaces).set({ creditsUsed: 0, creditsPeriodStart: start }).where(and(eq(T.workspaces.id, ws.id), lt(T.workspaces.creditsPeriodStart, new Date(Date.now() - PERIOD_MS).toISOString())));
  ws.creditsUsed = 0; ws.creditsPeriodStart = start;
}

export async function creditStatus(ws: Workspace) {
  await rollPeriod(ws);
  const plan = PLANS[ws.plan] || PLANS.free;
  const limit = plan.credits + (ws.creditsExtra || 0);
  return {
    plan: ws.plan, planName: plan.name, used: ws.creditsUsed, limit, extra: ws.creditsExtra || 0, remaining: Math.max(0, limit - ws.creditsUsed),
    metered: METERED, periodStart: ws.creditsPeriodStart, autoRecharge: ws.billing.autoRecharge || DEFAULT_AR,
    recharges: (ws.billing.recharges || []).slice(-15).reverse(), stripe: stripeEnabled(), freeBilling: freeBillingAllowed(),
    pricePer1000: Number(process.env.STRIPE_CREDIT_PRICE_PER_1000 || 1000),
  };
}
export async function hasCredits(ws: Workspace) {
  return !METERED || (await creditStatus(ws)).remaining > 0;
}
export async function consumeCredit(ws: Workspace, agentId: string, n = 1) {
  await rollPeriod(ws);
  const [r] = await db().update(T.workspaces).set({ creditsUsed: sql`${T.workspaces.creditsUsed} + ${n}` }).where(eq(T.workspaces.id, ws.id)).returning({ used: T.workspaces.creditsUsed });
  if (r) ws.creditsUsed = r.used;
  const day = now().slice(0, 10);
  await db().insert(T.usage).values({ workspaceId: ws.id, agentId, day, credits: n })
    .onConflictDoUpdate({ target: [T.usage.workspaceId, T.usage.agentId, T.usage.day], set: { credits: sql`${T.usage.credits} + ${n}` } });
  background(maybeRecharge(ws), "auto-recharge");
}

// ---------- credit top-ups & auto-recharge ----------
const STRIPE = () => process.env.STRIPE_API_BASE || "https://api.stripe.com";
export const creditPrice = (credits: number) => Math.round((credits / 1000) * Number(process.env.STRIPE_CREDIT_PRICE_PER_1000 || 1000)); // cents

export async function stripeApi(path: string, form?: Record<string, string>) {
  const r = await fetch(`${STRIPE()}/v1/${path}`, {
    method: form ? "POST" : "GET",
    headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: form ? new URLSearchParams(form) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error?.message || `Stripe HTTP ${r.status}`);
  return d;
}

async function addExtraCredits(ws: Workspace, credits: number, entry: RechargeEntry) {
  const [r] = await db().update(T.workspaces).set({
    creditsExtra: entry.ok ? sql`${T.workspaces.creditsExtra} + ${credits}` : T.workspaces.creditsExtra,
    billing: sql`jsonb_set(${T.workspaces.billing}, '{recharges}', (coalesce(${T.workspaces.billing}->'recharges', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb))`,
  }).where(eq(T.workspaces.id, ws.id)).returning();
  if (r) Object.assign(ws, r);
  // Keep the log short.
  if ((ws.billing.recharges?.length || 0) > 50) {
    ws.billing = { ...ws.billing, recharges: ws.billing.recharges!.slice(-50) };
    await db().update(T.workspaces).set({ billing: ws.billing }).where(eq(T.workspaces.id, ws.id));
  }
}

/** Add credits, charging the saved card when Stripe is configured. Returns the log entry. */
export async function recharge(ws: Workspace, creditsIn: number, reason = "auto") {
  const credits = Math.max(100, Math.min(1_000_000, Math.round(Number(creditsIn) || 0)));
  const entry: RechargeEntry = { id: newId("rch"), at: now(), credits, amountCents: 0, reason, ok: false };
  try {
    if (stripeEnabled()) {
      if (!ws.stripeCustomer) throw new Error("No customer on file yet. Subscribe to a plan or buy credits once first.");
      const pms = await stripeApi(`payment_methods?customer=${ws.stripeCustomer}&type=card&limit=1`);
      const pm = pms.data?.[0]?.id;
      if (!pm) throw new Error("No saved card on file.");
      entry.amountCents = creditPrice(credits);
      const pi = await stripeApi("payment_intents", { amount: String(entry.amountCents), currency: "usd", customer: ws.stripeCustomer, payment_method: pm, off_session: "true", confirm: "true", description: `Beyond credits: ${credits}`, "metadata[workspaceId]": ws.id, "metadata[credits]": String(credits) });
      entry.stripeId = pi.id;
      entry.ok = pi.status === "succeeded";
      if (!entry.ok) entry.error = `Payment ${pi.status}`;
    } else if (freeBillingAllowed()) {
      entry.ok = true;
      entry.note = "Self-hosted: credits added without payment";
    } else {
      throw new Error("Billing isn't set up on this server yet.");
    }
  } catch (e) { entry.error = errMsg(e); }
  await addExtraCredits(ws, credits, entry);
  await audit({ workspace: ws }, entry.ok ? "billing.recharge" : "billing.recharge_failed", String(credits), { reason, error: entry.error, amountCents: entry.amountCents });
  return entry;
}

export async function maybeRecharge(ws: Workspace) {
  const ar = ws.billing.autoRecharge;
  if (!METERED || !ar?.enabled) return null;
  if ((await creditStatus(ws)).remaining > Number(ar.threshold ?? 100)) return null;
  const month = now().slice(0, 7);
  const thisMonth = (ws.billing.recharges || []).filter((r) => r.reason === "auto" && r.at.startsWith(month));
  if (thisMonth.filter((r) => r.ok).length >= Number(ar.maxPerMonth ?? 3)) return { skipped: "monthly limit reached" };
  if (thisMonth.some((r) => !r.ok && Date.now() - new Date(r.at).getTime() < 3600_000)) return { skipped: "recent failure, retrying later" };
  // Claim the slot so concurrent requests don't double-charge.
  const { rateLimit, releaseLimit } = await import("./limits");
  const key = `recharge:${ws.id}`;
  if (!(await rateLimit(key, 1, 120_000))) return { skipped: "in progress" };
  try { return await recharge(ws, Number(ar.credits) || 1000, "auto"); } finally { await releaseLimit(key); }
}

/**
 * The agent on the marketing site: BEYOND_DEMO_AGENT, else the sample (or oldest) agent of whoever set this server up.
 * Contact messages go to its workspace, so it is never looked for among customers' agents.
 */
export async function siteAgentId(): Promise<string | null> {
  const wanted = env("DEMO_AGENT");
  if (wanted && (await db().select({ id: T.agents.id }).from(T.agents).where(eq(T.agents.id, wanted)))[0]) return wanted;
  const [first] = await db().select({ id: T.users.id }).from(T.users).orderBy(T.users.createdAt).limit(1);
  if (!first) return null;
  const list = await db().select({ id: T.agents.id, name: T.agents.name }).from(T.agents)
    .innerJoin(T.members, and(eq(T.members.workspaceId, T.agents.workspaceId), eq(T.members.userId, first.id), eq(T.members.role, "owner")))
    .orderBy(T.members.createdAt, T.agents.createdAt);
  return (list.find((a) => GUIDE_NAMES.includes(a.name)) || list[0])?.id || null;
}

type SampleCheck = Pick<Agent, "id" | "name" | "knowledgeVersion" | "createdAt" | "updatedAt" | "channels">;
/** Still the sample as seedAgent made it: it came with knowledge, and nothing has changed since. */
const untouchedSample = (a: SampleCheck) => GUIDE_NAMES.includes(a.name) && a.knowledgeVersion > 0 && a.updatedAt === a.createdAt && !Object.keys(a.channels || {}).length;

/** The sample agent is free only as a sample: with every slot in use, changing it would make it one agent too many. */
export async function sampleLocked(ws: Workspace, agent: SampleCheck) {
  if (!METERED || !untouchedSample(agent)) return false;
  const n = Number((await db().select({ n: count() }).from(T.agents).where(eq(T.agents.workspaceId, ws.id)))[0].n);
  return n > (PLANS[ws.plan] || PLANS.free).agents && agent.id !== (await siteAgentId());
}
export const SAMPLE_LOCKED = "The sample agent can't be changed while your plan's agents are all in use. Upgrade under Settings → Billing, or delete another agent first.";

export async function planAllows(ws: Workspace, what: "agent" | "member" | "whiteLabel") {
  const plan = PLANS[ws.plan] || PLANS.free;
  if (!METERED) return true;
  if (what === "agent") {
    const { id, name, knowledgeVersion, createdAt, updatedAt, channels } = T.agents;
    const list = await db().select({ id, name, knowledgeVersion, createdAt, updatedAt, channels }).from(T.agents).where(eq(T.agents.workspaceId, ws.id));
    const site = await siteAgentId();
    const sample = list.some((a) => a.id === site || untouchedSample(a)) ? 1 : 0; // neither the site's agent nor an unchanged sample uses up a slot
    return list.length - sample < plan.agents;
  }
  if (what === "member") return Number((await db().select({ n: count() }).from(T.members).where(eq(T.members.workspaceId, ws.id)))[0].n) < plan.members;
  if (what === "whiteLabel") return plan.whiteLabel;
  return true;
}

// ---------- safe outbound HTTP (blocks requests to private networks) ----------
const blocked = new net.BlockList();
for (const [addr, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(addr, bits, "ipv4");
// Includes the ranges that wrap IPv4 addresses: mapped (::ffff:0:0), NAT64 (64:ff9b::) and 6to4 (2002::).
for (const [addr, bits] of [["::", 96], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8], ["2001:db8::", 32]] as const) blocked.addSubnet(addr, bits, "ipv6");
export function privateIp(ip: string) {
  const v = net.isIP(ip);
  return !v || blocked.check(ip, v === 6 ? "ipv6" : "ipv4");
}
export async function assertPublicUrl(url: string) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http(s) URLs are allowed");
  if (env("ALLOW_PRIVATE_URLS") === "1") return u;
  await assertPublicHost(u.hostname.replace(/^\[|\]$/g, ""));
  return u;
}
/** For mail servers and other hosts that aren't URLs. */
export async function assertPublicHost(host: string) {
  if (env("ALLOW_PRIVATE_URLS") === "1") return;
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((r) => r.address);
  if (!ips.length || ips.some(privateIp)) throw new Error(`Refusing to call a private/internal address (${host})`);
}
export type SafeFetchOpts = RequestInit & { timeout?: number; hops?: number };
export async function safeFetch(url: string, opts: SafeFetchOpts = {}): Promise<Response> {
  await assertPublicUrl(url);
  const { timeout, hops = 0, ...init } = opts;
  const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeout || 15000), ...init });
  const loc = r.headers.get("location");
  if (r.status >= 300 && r.status < 400 && loc && hops < 4) {
    const method = r.status === 303 ? "GET" : init.method;
    const next = new URL(loc, url);
    const headers = new Headers(init.headers);
    // Never hand credentials to a different site than the one they were meant for.
    if (next.origin !== new URL(url).origin) {
      for (const h of [...headers.keys()]) if (!["accept", "accept-language", "content-type", "user-agent"].includes(h)) headers.delete(h);
    }
    return safeFetch(next.toString(), { ...opts, headers, method, body: method === "GET" ? undefined : init.body, hops: hops + 1 });
  }
  return r;
}

/** Read a response as text, giving up after `max` bytes so a huge page can't exhaust memory. */
export async function readText(r: Response, max = 3_000_000) {
  if (!r.body) return "";
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); size += value.length;
    if (size >= max) { await reader.cancel().catch(() => {}); break; }
  }
  return Buffer.concat(parts).subarray(0, max).toString("utf8");
}

// ---------- PII redaction ----------
export function redact(text: string) {
  return String(text)
    .replace(/\b(?:\d[ -]?){13,19}\b/g, "[card]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/(?:\+?\d[\s().-]?){9,15}\d/g, "[phone]");
}
