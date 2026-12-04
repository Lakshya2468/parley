// Telegram bots: webhook → agent → sendMessage.
import { json, type Router } from "../http";
import { reply } from "../engine";
import { patchAgent, type Agent } from "../repo";
import { background } from "../background";
import { randomHex, errMsg } from "../util";
import { channelConfig, findOrStart, safeEqual, firstTime, allowSender, chunks, publicBase } from "./common";

const API = () => process.env.TELEGRAM_API_BASE || "https://api.telegram.org";
const call = async (token: string, method: string, body: unknown) => {
  const r = await fetch(`${API()}/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d: any = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram ${method}: ${d.description || r.status}`);
  return d.result;
};

export async function send(cfg: Record<string, any>, chatId: string | number, body: string) {
  for (const part of chunks(body, 4000)) await call(cfg.botToken, "sendMessage", { chat_id: chatId, text: part });
}

/** Called from the dashboard: registers this server as the bot's webhook. */
export async function connect(agent: Agent) {
  const cfg = { ...agent.channels.telegram };
  cfg.secret ||= randomHex(16);
  const me = await call(cfg.botToken, "getMe", {});
  await call(cfg.botToken, "setWebhook", { url: `${publicBase()}/channels/telegram/${agent.id}`, secret_token: cfg.secret, allowed_updates: ["message"] });
  cfg.username = me.username;
  await patchAgent(agent, { channels: { ...agent.channels, telegram: cfg } });
  return { username: me.username as string };
}

export function mount(router: Router) {
  router.post("/channels/telegram/:agentId", async (ctx) => {
    const { agent, cfg } = await channelConfig(ctx.params.agentId, "telegram");
    if (!agent) return json({ error: "Telegram channel not enabled" }, 404);
    if (!cfg.secret || !safeEqual(ctx.req.headers.get("x-telegram-bot-api-secret-token") || "", cfg.secret)) return json({ error: "Bad secret" }, 401);
    const u = await ctx.body();
    const m = u.message;
    if (!m?.text || !(await firstTime(`tg:${agent.id}:${u.update_id}`)) || !(await allowSender(agent.id, m.chat.id))) return json({ ok: true });
    background(async () => {
      if (m.text === "/start") return send(cfg, m.chat.id, agent.appearance.welcome);
      const conv = await findOrStart(agent, "telegram", String(m.chat.id), { name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || undefined });
      call(cfg.botToken, "sendChatAction", { chat_id: m.chat.id, action: "typing" }).catch(() => {});
      try {
        const r = await reply({ agent, conv, text: m.text });
        if (r.text && !r.queued) await send(cfg, m.chat.id, r.text);
      } catch (e) { console.warn("[parley] telegram reply failed:", errMsg(e)); }
    }, "telegram");
    return json({ ok: true });
  });
}
