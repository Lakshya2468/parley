// Meta platforms: WhatsApp Cloud API, Facebook Messenger and Instagram DMs (Graph API webhooks).
import { readRaw, json, text } from "../http.js";
import { reply } from "../engine.js";
import { registerDelivery } from "../helpdesk.js";
import * as S from "../store.js";
import { channelConfig, findOrStart, hmacHex, safeEqual, firstTime, allowSender, chunks } from "./common.js";

const GRAPH = () => process.env.META_GRAPH_BASE || "https://graph.facebook.com/v21.0";
const KINDS = ["whatsapp", "messenger", "instagram"];

async function send(kind, cfg, to, body) {
  for (const part of chunks(body, kind === "whatsapp" ? 4000 : 1900)) {
    const url = kind === "whatsapp" ? `${GRAPH()}/${cfg.phoneNumberId}/messages` : `${GRAPH()}/me/messages`;
    const payload = kind === "whatsapp"
      ? { messaging_product: "whatsapp", to, type: "text", text: { body: part, preview_url: true } }
      : { recipient: { id: to }, message: { text: part }, messaging_type: "RESPONSE" };
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${cfg.accessToken}` }, body: JSON.stringify(payload) });
    if (!r.ok) throw new Error(`${kind} send failed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
}

function parse(kind, body) {
  const out = [];
  for (const entry of body.entry || []) {
    if (kind === "whatsapp") {
      for (const ch of entry.changes || []) {
        const v = ch.value || {};
        const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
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

export function mount(router) {
  // Webhook verification handshake.
  router.get("/channels/:kind/:agentId/webhook", (ctx) => {
    const { kind } = ctx.params;
    if (!KINDS.includes(kind)) return json(ctx.res, 404, { error: "Unknown channel" });
    const { cfg } = channelConfig(ctx.params.agentId, kind);
    const q = ctx.query;
    if (cfg && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === cfg.verifyToken) return text(ctx.res, 200, q.get("hub.challenge") || "");
    return text(ctx.res, 403, "Verification failed");
  });

  router.post("/channels/:kind/:agentId/webhook", async (ctx) => {
    const { kind } = ctx.params;
    if (!KINDS.includes(kind)) return json(ctx.res, 404, { error: "Unknown channel" });
    const { agent, cfg } = channelConfig(ctx.params.agentId, kind);
    if (!agent) return json(ctx.res, 404, { error: `${kind} channel not enabled` });
    const raw = await readRaw(ctx.req);
    const sig = ctx.req.headers["x-hub-signature-256"] || "";
    if (!cfg.appSecret || !safeEqual(sig, "sha256=" + hmacHex("sha256", cfg.appSecret, raw))) return json(ctx.res, 401, { error: "Bad signature" });
    json(ctx.res, 200, { ok: true });
    for (const m of parse(kind, JSON.parse(raw.toString("utf8")))) {
      if (!firstTime(`${kind}:${m.id}`) || !allowSender(agent.id, m.from)) continue;
      const conv = findOrStart(agent, kind, m.from, m.contact);
      try {
        const r = await reply({ agent, conv, text: m.text });
        if (r.text && !r.queued) await send(kind, cfg, m.from, r.text);
      } catch (e) { console.warn(`[parley] ${kind} reply failed:`, e.message); }
    }
  });

  for (const kind of KINDS) registerDelivery(kind, async (conv, body) => {
    const cfg = S.get("agents", conv.agentId)?.channels?.[kind];
    if (cfg?.enabled) await send(kind, cfg, conv.externalId, body);
  });
}
