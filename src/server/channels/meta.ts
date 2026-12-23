// Meta platforms: WhatsApp Cloud API, Facebook Messenger and Instagram DMs (Graph API webhooks).
// Two ways in: "Connect" (OAuth; every account shares one app webhook, /channels/meta/webhook) or a customer's
// own Meta app with pasted credentials (one webhook per agent, /channels/<kind>/<agentId>/webhook).
import { and, desc, sql } from "drizzle-orm";
import { json, text, type Router } from "../http";
import { reply, blockText } from "../engine";
import { background } from "../background";
import { addMessage, findByExternal } from "../helpdesk";
import { db, T, getConv, getAgent, type Agent, type Conversation } from "../repo";
import { errMsg } from "../util";
import type { UiBlock } from "../types";
import { channelConfig, findOrStart, hmacHex, safeEqual, firstTime, allowSender, chunks } from "./common";

export const GRAPH = () => process.env.META_GRAPH_BASE || `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v24.0"}`;
export const META_KINDS = ["whatsapp", "messenger", "instagram"];
const DAY = 864e5;

export async function graph(path: string, token: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const r = await fetch(`${GRAPH()}/${path}`, {
    method: init.method || "GET", signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw Object.assign(new Error(friendly(d.error, r.status)), { code: d.error?.code });
  return d;
}
function friendly(e: any, status?: number) {
  const code = Number(e?.code);
  if (code === 190) return "Meta says the access token expired or was revoked. Connect the account again.";
  if (code === 131047) return "WhatsApp only allows free-form replies within 24 hours of the customer's last message. Add a template in Channels → WhatsApp to write later.";
  if (code === 131026) return "This number can't receive WhatsApp messages.";
  return e?.error_data?.details || e?.message || e?.title || `Meta returned HTTP ${status}`;
}

const target = (kind: string, cfg: Record<string, any>) => (kind === "whatsapp" ? `${cfg.phoneNumberId}/messages` : "me/messages");
type Extra = { messaging_type?: string; tag?: string };
const sendRaw = (kind: string, cfg: Record<string, any>, to: string, message: any, extra: Extra = {}) =>
  graph(target(kind, cfg), cfg.accessToken, { method: "POST", body: kind === "whatsapp" ? { messaging_product: "whatsapp", to, ...message } : { recipient: { id: to }, message, messaging_type: "RESPONSE", ...extra } });

export async function send(kind: string, cfg: Record<string, any>, to: string, body: string, extra?: Extra) {
  for (const part of chunks(body, kind === "whatsapp" ? 4000 : kind === "instagram" ? 950 : 1900)) {
    await sendRaw(kind, cfg, to, kind === "whatsapp" ? { type: "text", text: { body: part, preview_url: true } } : { text: part }, extra);
  }
}

// ---------- rich replies: tappable options instead of "reply with a number" ----------
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
type Option = { id: string; label: string };
function options(b: UiBlock): Option[] {
  if (b.type === "confirm") return [{ id: "YES", label: "Confirm" }, { id: "NO", label: "Cancel" }];
  return b.buttons?.length && b.buttons.every((x) => !x.url) ? b.buttons.slice(0, 10).map((x) => ({ id: x.label.slice(0, 200), label: x.label })) : [];
}

export async function sendReply(kind: string, cfg: Record<string, any>, to: string, r: { plain: string; ui: UiBlock[] }) {
  let body = r.plain;
  const taps: { body: string; opts: Option[] }[] = [];
  for (const b of r.ui) {
    const opts = options(b);
    if (opts.length) taps.push({ body: [b.title, b.text].filter(Boolean).join("\n") || "Choose an option", opts });
    else { const t = blockText(b, kind); if (t && !body.includes(t)) body += `\n\n${t}`; }
  }
  if (body.trim()) await send(kind, cfg, to, body.trim());
  for (const t of taps) {
    if (kind !== "whatsapp") await sendRaw(kind, cfg, to, { text: cut(t.body, 900), quick_replies: t.opts.map((o) => ({ content_type: "text", title: cut(o.label, 20), payload: o.id })) });
    else await sendRaw(kind, cfg, to, { type: "interactive", interactive: t.opts.length <= 3 && t.opts.every((o) => o.label.length <= 20)
      ? { type: "button", body: { text: cut(t.body, 1000) }, action: { buttons: t.opts.map((o) => ({ type: "reply", reply: { id: o.id, title: o.label } })) } }
      : { type: "list", body: { text: cut(t.body, 1000) }, action: { button: "See options", sections: [{ title: "Options", rows: t.opts.map((o) => ({ id: o.id, title: cut(o.label, 24), ...(o.label.length > 24 ? { description: cut(o.label, 72) } : {}) })) }] } } });
  }
}

/** A teammate's reply. Meta limits what can be sent once the customer has been quiet for 24 hours. */
export async function sendStaff(kind: string, cfg: Record<string, any>, conv: Conversation, body: string) {
  const last = [...conv.messages].reverse().find((m) => m.role === "user");
  const late = !!last && Date.now() - new Date(last.at).getTime() > DAY;
  if (!late) return send(kind, cfg, conv.externalId!, body);
  if (kind !== "whatsapp") return send(kind, cfg, conv.externalId!, body, { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
  if (!cfg.templateName) throw new Error(friendly({ code: 131047 }));
  await sendRaw(kind, cfg, conv.externalId!, { type: "template", template: { name: cfg.templateName, language: { code: cfg.templateLanguage || "en" }, components: [{ type: "body", parameters: [{ type: "text", text: body.replace(/\s*\n\s*/g, " ").slice(0, 1000) }] }] } });
}

// ---------- inbound ----------
type Inbound = { id: string; from: string; text: string; contact: Record<string, string | undefined> };
type Failure = { to: string; error: string; id: string };
const MEDIA: Record<string, string> = { image: "an image", video: "a video", audio: "a voice message", document: "a document", file: "a file", sticker: "a sticker", contacts: "a contact card", share: "a shared post", story_mention: "a story mention" };
const media = (type: string, caption?: string) => (MEDIA[type] ? `[Sent ${MEDIA[type]}]${caption ? ` ${caption}` : ""}` : null);

function waText(m: any): string | null {
  switch (m.type) {
    case "text": return m.text?.body;
    case "interactive": { const r = m.interactive?.button_reply || m.interactive?.list_reply; return r?.id || r?.title; }
    case "button": return m.button?.text;
    case "location": return `My location: ${[m.location?.name, m.location?.address].filter(Boolean).join(", ")} (${m.location?.latitude}, ${m.location?.longitude})`;
    default: return media(m.type, m[m.type]?.caption);
  }
}
function parseChange(v: any) {
  const names = Object.fromEntries((v.contacts || []).map((c: any) => [c.wa_id, c.profile?.name]));
  const messages: Inbound[] = [];
  for (const m of v.messages || []) { const t = waText(m); if (t) messages.push({ id: m.id, from: m.from, text: t, contact: { phone: "+" + m.from, name: names[m.from] } }); }
  const failures: Failure[] = (v.statuses || []).filter((s: any) => s.status === "failed").map((s: any) => ({ id: s.id, to: s.recipient_id, error: friendly(s.errors?.[0]) }));
  return { messages, failures };
}
function parseEntry(entry: any): Inbound[] {
  const out: Inbound[] = [];
  for (const m of entry.messaging || []) {
    if (m.message?.is_echo || !m.sender?.id) continue;
    const t = m.message?.quick_reply?.payload || m.message?.text || m.postback?.title || media(m.message?.attachments?.[0]?.type);
    if (t) out.push({ id: m.message?.mid || m.postback?.mid || `${m.sender.id}:${m.timestamp}`, from: m.sender.id, text: t, contact: {} });
  }
  return out;
}

async function handle(kind: string, agent: Agent, cfg: Record<string, any>, messages: Inbound[], failures: Failure[] = []) {
  for (const f of failures) {
    if (!f.to || !(await firstTime(`wafail:${f.id}`))) continue;
    const id = await findByExternal(agent.id, kind, f.to);
    const conv = id && (await getConv(id));
    if (conv) await addMessage(conv, { role: "system", content: `Not delivered: ${f.error}`, trace: { delivery: { ok: false, error: f.error } } });
  }
  for (const m of messages) {
    if (!(await firstTime(`${kind}:${m.id}`)) || !(await allowSender(agent.id, m.from))) continue;
    // Blue ticks and "typing…" while the agent thinks.
    if (kind === "whatsapp") graph(target(kind, cfg), cfg.accessToken, { method: "POST", body: { messaging_product: "whatsapp", status: "read", message_id: m.id, typing_indicator: { type: "text" } } }).catch(() => {});
    else graph(target(kind, cfg), cfg.accessToken, { method: "POST", body: { recipient: { id: m.from }, sender_action: "typing_on" } }).catch(() => {});
    try {
      const conv = await findOrStart(agent, kind, m.from, m.contact);
      if (kind !== "whatsapp" && !conv.contact?.name) {
        const p = await graph(`${m.from}?fields=name`, cfg.accessToken).catch(() => null);
        if (p?.name) await (await import("../repo")).patchConv(conv, { contact: { ...conv.contact, name: String(p.name).slice(0, 80) } });
      }
      const r = await reply({ agent, conv, text: m.text });
      if (r.text && !r.queued) await sendReply(kind, cfg, m.from, r);
    } catch (e) { console.warn(`[beyond] ${kind} reply failed:`, errMsg(e)); }
  }
}

// ---------- accounts connected with OAuth ----------
export const metaConfigured = () => !!(process.env.META_APP_ID && process.env.META_APP_SECRET);
/** The verify token to paste into the Meta app's webhook settings. */
export const metaVerifyToken = () => process.env.META_VERIFY_TOKEN || (process.env.META_APP_SECRET ? hmacHex("sha256", process.env.META_APP_SECRET, "beyond-verify").slice(0, 32) : "");
const idField = (kind: string) => (kind === "whatsapp" ? "phoneNumberId" : kind === "messenger" ? "pageId" : "igId");

export async function managedAgent(kind: string, id: string) {
  const ch = sql`${T.agents.channels}->${sql.raw(`'${META_KINDS.find((k) => k === kind)}'`)}`;
  const [row] = await db().select({ id: T.agents.id }).from(T.agents)
    .where(and(sql`${ch}->>${sql.raw(`'${idField(kind)}'`)} = ${id}`, sql`${ch}->>'managed' = 'true'`)).orderBy(desc(T.agents.updatedAt)).limit(1);
  return row ? getAgent(row.id) : null;
}

const signed = (secret: string | undefined, header: string | null, raw: Buffer) => !!secret && safeEqual(header || "", "sha256=" + hmacHex("sha256", secret, raw));

export function mount(router: Router) {
  router.get("/channels/meta/webhook", (ctx) => {
    const q = ctx.query;
    if (metaVerifyToken() && q.get("hub.mode") === "subscribe" && safeEqual(q.get("hub.verify_token") || "", metaVerifyToken())) return text(q.get("hub.challenge") || "");
    return text("Verification failed", 403);
  });
  router.post("/channels/meta/webhook", async (ctx) => {
    const raw = await ctx.raw();
    if (!signed(process.env.META_APP_SECRET, ctx.req.headers.get("x-hub-signature-256"), raw)) return json({ error: "Bad signature" }, 401);
    let body: any;
    try { body = JSON.parse(raw.toString("utf8")); } catch { return json({ error: "Invalid JSON" }, 400); }
    const kind = ({ whatsapp_business_account: "whatsapp", page: "messenger", instagram: "instagram" } as Record<string, string>)[body.object];
    if (kind) background(async () => {
      const run = async (id: unknown, messages: Inbound[], failures: Failure[] = []) => {
        if (!id || !(messages.length + failures.length)) return;
        const agent = await managedAgent(kind, String(id));
        const cfg = agent?.channels[kind];
        if (agent && cfg?.enabled) await handle(kind, agent, cfg, messages, failures);
      };
      for (const e of body.entry || []) {
        if (kind !== "whatsapp") { await run(e.id, parseEntry(e)); continue; }
        for (const ch of e.changes || []) { const p = parseChange(ch.value || {}); await run(ch.value?.metadata?.phone_number_id, p.messages, p.failures); }
      }
    }, "meta");
    return json({ ok: true });
  });

  // Webhook verification handshake.
  router.get("/channels/:kind/:agentId/webhook", async (ctx) => {
    const { kind } = ctx.params;
    if (!META_KINDS.includes(kind)) return json({ error: "Unknown channel" }, 404);
    const { cfg } = await channelConfig(ctx.params.agentId, kind);
    const q = ctx.query;
    if (cfg && q.get("hub.mode") === "subscribe" && cfg.verifyToken && safeEqual(q.get("hub.verify_token") || "", cfg.verifyToken)) return text(q.get("hub.challenge") || "");
    return text("Verification failed", 403);
  });

  router.post("/channels/:kind/:agentId/webhook", async (ctx) => {
    const { kind } = ctx.params;
    if (!META_KINDS.includes(kind)) return json({ error: "Unknown channel" }, 404);
    const { agent, cfg } = await channelConfig(ctx.params.agentId, kind);
    if (!agent) return json({ error: `${kind} channel not enabled` }, 404);
    const raw = await ctx.raw();
    if (!signed(cfg.appSecret, ctx.req.headers.get("x-hub-signature-256"), raw)) return json({ error: "Bad signature" }, 401);
    let body: any;
    try { body = JSON.parse(raw.toString("utf8")); } catch { return json({ error: "Invalid JSON" }, 400); }
    const messages: Inbound[] = [], failures: Failure[] = [];
    for (const e of body.entry || []) {
      if (kind !== "whatsapp") messages.push(...parseEntry(e));
      else for (const ch of e.changes || []) { const p = parseChange(ch.value || {}); messages.push(...p.messages); failures.push(...p.failures); }
    }
    if (messages.length + failures.length) background(() => handle(kind, agent, cfg, messages, failures), kind);
    return json({ ok: true });
  });
}
