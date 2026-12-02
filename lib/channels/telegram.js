// Telegram bots: webhook → agent → sendMessage.
import crypto from "node:crypto";
import { readJson, json } from "../http.js";
import { reply } from "../engine.js";
import { registerDelivery } from "../helpdesk.js";
import * as S from "../store.js";
import { channelConfig, findOrStart, safeEqual, firstTime, allowSender, chunks, publicBase } from "./common.js";

const API = () => process.env.TELEGRAM_API_BASE || "https://api.telegram.org";
const call = async (token, method, body) => {
  const r = await fetch(`${API()}/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram ${method}: ${d.description || r.status}`);
  return d.result;
};

async function send(cfg, chatId, body) {
  for (const part of chunks(body, 4000)) await call(cfg.botToken, "sendMessage", { chat_id: chatId, text: part });
}

/** Called from the dashboard: registers this server as the bot's webhook. */
export async function connect(agent) {
  const cfg = agent.channels.telegram;
  cfg.secret ||= crypto.randomBytes(16).toString("hex");
  const me = await call(cfg.botToken, "getMe", {});
  await call(cfg.botToken, "setWebhook", { url: `${publicBase()}/channels/telegram/${agent.id}`, secret_token: cfg.secret, allowed_updates: ["message"] });
  cfg.username = me.username;
  S.touch();
  return { username: me.username };
}

export function mount(router) {
  router.post("/channels/telegram/:agentId", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "telegram");
    if (!agent) return json(ctx.res, 404, { error: "Telegram channel not enabled" });
    if (!cfg.secret || !safeEqual(ctx.req.headers["x-telegram-bot-api-secret-token"] || "", cfg.secret)) return json(ctx.res, 401, { error: "Bad secret" });
    const u = await readJson(ctx.req);
    json(ctx.res, 200, { ok: true });
    const m = u.message;
    if (!m?.text || !firstTime(`tg:${u.update_id}`) || !allowSender(agent.id, m.chat.id)) return;
    if (m.text === "/start") return send(cfg, m.chat.id, agent.appearance.welcome).catch(() => {});
    const conv = findOrStart(agent, "telegram", String(m.chat.id), { name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") });
    call(cfg.botToken, "sendChatAction", { chat_id: m.chat.id, action: "typing" }).catch(() => {});
    try {
      const r = await reply({ agent, conv, text: m.text });
      if (r.text && !r.queued) await send(cfg, m.chat.id, r.text);
    } catch (e) { console.warn("[parley] telegram reply failed:", e.message); }
  });

  registerDelivery("telegram", async (conv, body) => {
    const cfg = S.get("agents", conv.agentId)?.channels?.telegram;
    if (cfg?.enabled) await send(cfg, conv.externalId, body);
  });
}
