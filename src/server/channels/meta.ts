// Meta platforms: WhatsApp Cloud API, Facebook Messenger and Instagram DMs (Graph API webhooks).
import { json, text, type Router } from "../http";
import { reply } from "../engine";
import { background } from "../background";
import { errMsg } from "../util";
import { channelConfig, findOrStart, hmacHex, safeEqual, firstTime, allowSender, chunks } from "./common";

const GRAPH = () => process.env.META_GRAPH_BASE || "https://graph.facebook.com/v21.0";
export const META_KINDS = ["whatsapp", "messenger", "instagram"];

export async function send(kind: string, cfg: Record<string, any>, to: string, body: string) {
  for (const part of chunks(body, kind === "whatsapp" ? 4000 : 1900)) {
    const url = kind === "whatsapp" ? `${GRAPH()}/${cfg.phoneNumberId}/messages` : `${GRAPH()}/me/messages`;
    const payload = kind === "whatsapp"
      ? { messaging_product: "whatsapp", to, type: "text", text: { body: part, preview_url: true } }
      : { recipient: { id: to }, message: { text: part }, messaging_type: "RESPONSE" };
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${cfg.accessToken}` }, body: JSON.stringify(payload) });
    if (!r.ok) throw new Error(`${kind} send failed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
}

type Inbound = { id: string; from: string; text: string; contact: Record<string, string | undefined> };
function parse(kind: string, body: any): Inbound[] {
  const out: Inbound[] = [];
  for (const entry of body.entry || []) {
    if (kind === "whatsapp") {
      for (const ch of entry.changes || []) {
        const v = ch.value || {};
        const names = Object.fromEntries((v.contacts || []).map((c: any) => [c.wa_id, c.profile?.name]));
        for (const m of v.messages || []) {
          const t = m.type === "text" ? m.text?.body : m.type === "interactive" ? (m.interactive?.button_reply?.title || m.interactive?.list_reply?.title) : m.type === "button" ? m.button?.text : null;
          if (t) out.push({ id: m.id, from: m.from, text: t, contact: { phone: "+" + m.from, name: names[m.from] } });
        }
      }
    } else {
      for (const m of entry.messaging || []) {
        if (m.message?.is_echo || !m.message?.text) continue;
        out.push({ id: m.message.mid, from: m.sender.id, text: m.message.text, contact: {} });
      }
    }
  }
  return out;
}

export function mount(router: Router) {
  // Webhook verification handshake.
  router.get("/channels/:kind/:agentId/webhook", async (ctx) => {
    const { kind } = ctx.params;
    if (!META_KINDS.includes(kind)) return json({ error: "Unknown channel" }, 404);
    const { cfg } = await channelConfig(ctx.params.agentId, kind);
    const q = ctx.query;
    if (cfg && q.get("hub.mode") === "subscribe" && cfg.verifyToken && q.get("hub.verify_token") === cfg.verifyToken) return text(q.get("hub.challenge") || "");
    return text("Verification failed", 403);
  });

  router.post("/channels/:kind/:agentId/webhook", async (ctx) => {
    const { kind } = ctx.params;
    if (!META_KINDS.includes(kind)) return json({ error: "Unknown channel" }, 404);
    const { agent, cfg } = await channelConfig(ctx.params.agentId, kind);
    if (!agent) return json({ error: `${kind} channel not enabled` }, 404);
    const raw = await ctx.raw();
    const sig = ctx.req.headers.get("x-hub-signature-256") || "";
    if (!cfg.appSecret || !safeEqual(sig, "sha256=" + hmacHex("sha256", cfg.appSecret, raw))) return json({ error: "Bad signature" }, 401);
    let body: any;
    try { body = JSON.parse(raw.toString("utf8")); } catch { return json({ error: "Invalid JSON" }, 400); }
    const todo: Inbound[] = [];
    for (const m of parse(kind, body)) if ((await firstTime(`${kind}:${m.id}`)) && (await allowSender(agent.id, m.from))) todo.push(m);
    if (todo.length) background(async () => {
      for (const m of todo) {
        const conv = await findOrStart(agent, kind, m.from, m.contact);
        try {
          const r = await reply({ agent, conv, text: m.text });
          if (r.text && !r.queued) await send(kind, cfg, m.from, r.text);
        } catch (e) { console.warn(`[parley] ${kind} reply failed:`, errMsg(e)); }
      }
    }, kind);
    return json({ ok: true });
  });
}
