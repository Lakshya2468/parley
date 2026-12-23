// Telegram bots: webhook → agent → sendMessage.
import { json, type Router } from "../http";
import { reply } from "../engine";
import { patchAgent, type Agent } from "../repo";
import { background } from "../background";
import { randomHex, errMsg } from "../util";
import type { UiBlock } from "../types";
import { channelConfig, findOrStart, safeEqual, firstTime, allowSender, chunks, publicBase } from "./common";

const API = () => process.env.TELEGRAM_API_BASE || "https://api.telegram.org";
export const call = async (token: string, method: string, body: unknown) => {
  const r = await fetch(`${API()}/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d: any = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Telegram ${method}: ${d.description || r.status}`);
  return d.result;
};

export async function send(cfg: Record<string, any>, chatId: string | number, body: string, options: string[] = []) {
  const parts = chunks(body, 4000);
  // Options become a tap-to-answer keyboard that disappears after use.
  for (const [i, part] of parts.entries()) await call(cfg.botToken, "sendMessage", { chat_id: chatId, text: part, ...(i === parts.length - 1 && options.length ? { reply_markup: { keyboard: options.slice(0, 12).map((o) => [{ text: o }]), one_time_keyboard: true, resize_keyboard: true } } : {}) });
}
const optionsOf = (ui: UiBlock[]) => ui.flatMap((b) => (b.type === "confirm" ? ["Yes", "No"] : (b.buttons || []).filter((x) => !x.url).map((x) => x.label)));
const TG_MEDIA: Record<string, string> = { photo: "an image", video: "a video", voice: "a voice message", audio: "an audio file", document: "a document", sticker: "a sticker" };
const textOf = (m: any): string | null => {
  if (m?.text) return m.text;
  if (m?.location) return `My location: ${m.location.latitude}, ${m.location.longitude}`;
  const kind = Object.keys(TG_MEDIA).find((k) => m?.[k]);
  return kind ? `[Sent ${TG_MEDIA[kind]}]${m.caption ? ` ${m.caption}` : ""}` : null;
};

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
    const said = textOf(m);
    if (!said || !(await firstTime(`tg:${agent.id}:${u.update_id}`)) || !(await allowSender(agent.id, m.chat.id))) return json({ ok: true });
    background(async () => {
      if (said === "/start") return send(cfg, m.chat.id, agent.appearance.welcome);
      const conv = await findOrStart(agent, "telegram", String(m.chat.id), { name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || undefined });
      call(cfg.botToken, "sendChatAction", { chat_id: m.chat.id, action: "typing" }).catch(() => {});
      try {
        const r = await reply({ agent, conv, text: said });
        if (r.text && !r.queued) await send(cfg, m.chat.id, r.text, optionsOf(r.ui));
      } catch (e) { console.warn("[beyond] telegram reply failed:", errMsg(e)); }
    }, "telegram");
    return json({ ok: true });
  });
}
