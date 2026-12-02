// Slack: Events API → agent → chat.postMessage in the same thread.
import { readRaw, json, text } from "../http.js";
import { reply } from "../engine.js";
import { registerDelivery } from "../helpdesk.js";
import * as S from "../store.js";
import { channelConfig, findOrStart, hmacHex, safeEqual, firstTime, allowSender } from "./common.js";

const API = () => process.env.SLACK_API_BASE || "https://slack.com/api";

async function post(cfg, channel, thread_ts, body) {
  const r = await fetch(`${API()}/chat.postMessage`, {
    method: "POST", headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${cfg.botToken}` },
    body: JSON.stringify({ channel, thread_ts, text: body, unfurl_links: false }),
  });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Slack: ${d.error || r.status}`);
}

export function mount(router) {
  router.post("/channels/slack/:agentId/events", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "slack");
    if (!agent) return json(ctx.res, 404, { error: "Slack channel not enabled" });
    const raw = (await readRaw(ctx.req)).toString("utf8");
    const ts = ctx.req.headers["x-slack-request-timestamp"];
    const sig = ctx.req.headers["x-slack-signature"];
    if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300 || !safeEqual(sig, "v0=" + hmacHex("sha256", cfg.signingSecret, `v0:${ts}:${raw}`))) {
      return json(ctx.res, 401, { error: "Bad signature" });
    }
    const body = JSON.parse(raw);
    if (body.type === "url_verification") return text(ctx.res, 200, body.challenge);
    json(ctx.res, 200, { ok: true }); // ack within 3s, work async

    const ev = body.event || {};
    if (body.type !== "event_callback" || !firstTime(`slack:${body.event_id}`)) return;
    if (ev.bot_id || ev.subtype || !ev.text) return;
    if (ev.type === "message" && ev.channel_type !== "im") return; // channels: only respond to @mentions
    if (!["message", "app_mention"].includes(ev.type)) return;
    if (!allowSender(agent.id, ev.user)) return;
    const textIn = ev.text.replace(/<@[A-Z0-9]+>/g, "").trim();
    const thread = ev.thread_ts || ev.ts;
    const conv = findOrStart(agent, "slack", `${ev.channel}:${thread}`, { userId: ev.user });
    conv.meta = { slackChannel: ev.channel, slackThread: thread };
    S.touch();
    try {
      const r = await reply({ agent, conv, text: textIn });
      if (r.text && !r.queued) await post(cfg, ev.channel, thread, r.text);
    } catch (e) { console.warn("[parley] slack reply failed:", e.message); }
  });

  registerDelivery("slack", async (conv, body, user) => {
    const agent = S.get("agents", conv.agentId);
    const cfg = agent?.channels?.slack;
    if (cfg?.enabled && conv.meta?.slackChannel) await post(cfg, conv.meta.slackChannel, conv.meta.slackThread, `*${user?.name || "Team"}:* ${body}`);
  });
}
