// Slack: Events API → agent → chat.postMessage in the same thread.
// "Add to Slack" installs share one endpoint (/channels/slack/events, routed by team); a customer's own Slack app
// uses the per-agent one.
import { desc, sql } from "drizzle-orm";
import { json, text, type Router, type Ctx } from "../http";
import { reply } from "../engine";
import { db, T, getAgent, patchAgent, patchConv, type Agent } from "../repo";
import { background } from "../background";
import { errMsg, now, publicBase } from "../util";
import { channelConfig, findOrStart, hmacHex, safeEqual, firstTime, allowSender } from "./common";

const API = () => process.env.SLACK_API_BASE || "https://slack.com/api";

/** Slack writes *bold* and <url|label>, not Markdown. */
export const toMrkdwn = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "*$1*").replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "<$2|$1>").replace(/^#{1,6}\s+(.+)$/gm, "*$1*");

export async function slackCall(method: string, botToken: string, body: Record<string, unknown> = {}) {
  const r = await fetch(`${API()}/${method}`, { method: "POST", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${botToken}` }, body: JSON.stringify(body) });
  const d: any = await r.json().catch(() => ({}));
  if (!d.ok) throw new Error(`Slack: ${({ invalid_auth: "the bot token isn't valid", token_revoked: "the app was removed from Slack", not_in_channel: "invite the bot to that channel first" } as Record<string, string>)[d.error] || d.error || r.status}`);
  return d;
}
export const post = (cfg: Record<string, any>, channel: string, thread_ts: string, body: string) =>
  slackCall("chat.postMessage", cfg.botToken, { channel, thread_ts, text: toMrkdwn(body), unfurl_links: false });

// ---------- Add to Slack ----------
export const slackConfigured = () => !!(process.env.SLACK_CLIENT_ID && process.env.SLACK_CLIENT_SECRET && process.env.SLACK_SIGNING_SECRET);
const redirect = () => `${publicBase()}/auth/connect/slack/callback`;
export const slackAuthUrl = (state: string) => "https://slack.com/oauth/v2/authorize?" + new URLSearchParams({ client_id: process.env.SLACK_CLIENT_ID!, scope: "app_mentions:read,chat:write,im:history,im:read,im:write", redirect_uri: redirect(), state });

async function managedAgent(teamId: string) {
  const [row] = await db().select({ id: T.agents.id }).from(T.agents)
    .where(sql`${T.agents.channels}->'slack'->>'teamId' = ${teamId} and ${T.agents.channels}->'slack'->>'managed' = 'true'`).orderBy(desc(T.agents.updatedAt)).limit(1);
  return row ? getAgent(row.id) : null;
}

export async function slackFinish(agent: Agent, code: string) {
  const r = await fetch(`${API()}/oauth.v2.access`, { method: "POST", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.SLACK_CLIENT_ID!, client_secret: process.env.SLACK_CLIENT_SECRET!, code, redirect_uri: redirect() }) });
  const d: any = await r.json().catch(() => ({}));
  if (!d.ok || !d.access_token || !d.team?.id) throw new Error(`Slack sign-in failed: ${d.error || r.status}`);
  for (let i = 0; i < 20; i++) {
    const other = await managedAgent(d.team.id);
    if (!other || other.id === agent.id) break;
    await patchAgent(other, { channels: { ...other.channels, slack: { enabled: false } } });
  }
  await patchAgent(agent, { channels: { ...agent.channels, slack: { enabled: true, managed: true, botToken: d.access_token, teamId: d.team.id, account: d.team.name, connectedAt: now() } }, updatedAt: now() });
  return d.team.name as string;
}

// ---------- events ----------
async function verified(ctx: Ctx, secret: string | undefined) {
  const raw = (await ctx.raw()).toString("utf8");
  const ts = ctx.req.headers.get("x-slack-request-timestamp");
  if (!ts || !secret || !(Math.abs(Date.now() / 1000 - Number(ts)) <= 300) || !safeEqual(ctx.req.headers.get("x-slack-signature"), "v0=" + hmacHex("sha256", secret, `v0:${ts}:${raw}`))) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function onEvent(agent: Agent, cfg: Record<string, any>, body: any) {
  const ev = body.event || {};
  if (ev.bot_id || ev.subtype || !ev.text) return;
  if (ev.type === "message" && ev.channel_type !== "im") return; // channels: only respond to @mentions
  if (!["message", "app_mention"].includes(ev.type)) return;
  if (!(await allowSender(agent.id, ev.user))) return;
  // Ack within 3s, work in the background.
  background(async () => {
    const textIn = String(ev.text).replace(/<@[A-Z0-9]+>/g, "").trim() || "Hi";
    const thread = ev.thread_ts || ev.ts;
    const conv = await findOrStart(agent, "slack", `${ev.channel}:${thread}`, { userId: ev.user });
    await patchConv(conv, { meta: { ...conv.meta, slackChannel: ev.channel, slackThread: thread } });
    try {
      const r = await reply({ agent, conv, text: textIn });
      if (r.text && !r.queued) await post(cfg, ev.channel, thread, r.text);
    } catch (e) { console.warn("[beyond] slack reply failed:", errMsg(e)); }
  }, "slack");
}

export function mount(router: Router) {
  router.post("/channels/slack/events", async (ctx) => {
    const body = await verified(ctx, process.env.SLACK_SIGNING_SECRET);
    if (!body) return json({ error: "Bad signature" }, 401);
    if (body.type === "url_verification") return text(String(body.challenge || ""));
    if (body.type !== "event_callback" || !(await firstTime(`slack:${body.event_id}`))) return json({ ok: true });
    const agent = await managedAgent(String(body.team_id || ""));
    const cfg = agent?.channels.slack;
    if (!agent || !cfg?.enabled) return json({ ok: true });
    if (body.event?.type === "app_uninstalled") await patchAgent(agent, { channels: { ...agent.channels, slack: { enabled: false } } });
    else await onEvent(agent, cfg, body);
    return json({ ok: true });
  });

  router.post("/channels/slack/:agentId/events", async (ctx) => {
    const { agent, cfg } = await channelConfig(ctx.params.agentId, "slack");
    if (!agent) return json({ error: "Slack channel not enabled" }, 404);
    const body = await verified(ctx, cfg.signingSecret);
    if (!body) return json({ error: "Bad signature" }, 401);
    if (body.type === "url_verification") return text(String(body.challenge || ""));
    if (body.type !== "event_callback" || !(await firstTime(`slack:${body.event_id}`))) return json({ ok: true });
    await onEvent(agent, cfg, body);
    return json({ ok: true });
  });
}
