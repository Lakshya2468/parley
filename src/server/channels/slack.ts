// Slack: Events API → agent → chat.postMessage in the same thread.
import { json, text, type Router } from "../http";
import { reply } from "../engine";
import { patchConv } from "../repo";
import { background } from "../background";
import { errMsg } from "../util";
import { channelConfig, findOrStart, hmacHex, safeEqual, firstTime, allowSender } from "./common";

const API = () => process.env.SLACK_API_BASE || "https://slack.com/api";

export async function post(cfg: Record<string, any>, channel: string, thread_ts: string, body: string) {
  const r = await fetch(`${API()}/chat.postMessage`, {
    method: "POST", headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${cfg.botToken}` },
    body: JSON.stringify({ channel, thread_ts, text: body, unfurl_links: false }),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Slack: ${d.error || r.status}`);
}

export function mount(router: Router) {
  router.post("/channels/slack/:agentId/events", async (ctx) => {
    const { agent, cfg } = await channelConfig(ctx.params.agentId, "slack");
    if (!agent) return json({ error: "Slack channel not enabled" }, 404);
    const raw = (await ctx.raw()).toString("utf8");
    const ts = ctx.req.headers.get("x-slack-request-timestamp");
    const sig = ctx.req.headers.get("x-slack-signature");
    if (!ts || !cfg.signingSecret || Math.abs(Date.now() / 1000 - Number(ts)) > 300 || !safeEqual(sig, "v0=" + hmacHex("sha256", cfg.signingSecret, `v0:${ts}:${raw}`))) {
      return json({ error: "Bad signature" }, 401);
    }
    let body: any;
    try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
    if (body.type === "url_verification") return text(String(body.challenge || ""));

    const ev = body.event || {};
    if (body.type !== "event_callback" || !(await firstTime(`slack:${body.event_id}`))) return json({ ok: true });
    if (ev.bot_id || ev.subtype || !ev.text) return json({ ok: true });
    if (ev.type === "message" && ev.channel_type !== "im") return json({ ok: true }); // channels: only respond to @mentions
    if (!["message", "app_mention"].includes(ev.type)) return json({ ok: true });
    if (!(await allowSender(agent.id, ev.user))) return json({ ok: true });
    // Ack within 3s, work in the background.
    background(async () => {
      const textIn = String(ev.text).replace(/<@[A-Z0-9]+>/g, "").trim();
      const thread = ev.thread_ts || ev.ts;
      const conv = await findOrStart(agent, "slack", `${ev.channel}:${thread}`, { userId: ev.user });
      await patchConv(conv, { meta: { ...conv.meta, slackChannel: ev.channel, slackThread: thread } });
      try {
        const r = await reply({ agent, conv, text: textIn });
        if (r.text && !r.queued) await post(cfg, ev.channel, thread, r.text);
      } catch (e) { console.warn("[parley] slack reply failed:", errMsg(e)); }
    }, "slack");
    return json({ ok: true });
  });
}
