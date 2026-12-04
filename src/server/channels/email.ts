// Email agent: polls an IMAP inbox (or receives an inbound webhook), replies in-thread over SMTP.
import { json, type Router } from "../http";
import { reply } from "../engine";
import { patchAgent, patchConv, db, T, type Agent } from "../repo";
import { now, errMsg } from "../util";
import { channelConfig, findOrStart, safeEqual, firstTime, allowSender } from "./common";

const AUTOMATED = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce|notifications?)@/i;

type Mail = { from?: string; fromName?: string; subject?: string; text?: string; messageId?: string; inReplyTo?: string; references?: string | string[]; headers?: any };

function isAutomated({ from, headers }: Mail) {
  const h = (k: string) => String(headers?.get?.(k) ?? headers?.[k] ?? "").toLowerCase();
  return AUTOMATED.test(from || "") || (!!h("auto-submitted") && h("auto-submitted") !== "no") || ["bulk", "list", "junk"].includes(h("precedence")) || !!h("list-unsubscribe") || !!h("x-autoreply") || !!h("x-autorespond");
}

function stripQuoted(text: unknown) {
  return String(text || "")
    .split(/\n(?:On .{5,200} wrote:|-----Original Message-----|From: .+\nSent: )/)[0]
    .split("\n").filter((l) => !l.startsWith(">")).join("\n").trim().slice(0, 6000);
}

export async function sendMail(cfg: Record<string, any>, { to, subject, text: body, inReplyTo, references }: { to: string; subject: string; text: string; inReplyTo?: string; references?: string[] }) {
  const nodemailer = (await import("nodemailer")).default;
  const t = nodemailer.createTransport({ host: cfg.smtpHost, port: Number(cfg.smtpPort || 587), secure: Number(cfg.smtpPort) === 465, auth: { user: cfg.smtpUser || cfg.imapUser, pass: cfg.smtpPass || cfg.imapPass } });
  return t.sendMail({ from: cfg.fromName ? `"${cfg.fromName}" <${cfg.fromAddress || cfg.imapUser}>` : cfg.fromAddress || cfg.imapUser, to, subject, text: body, inReplyTo, references, headers: { "Auto-Submitted": "auto-replied" } });
}

/** Shared handling for one inbound email (from IMAP or webhook). */
export async function handleInbound(agent: Agent, cfg: Record<string, any>, mail: Mail) {
  if (!mail.from || isAutomated(mail)) return { skipped: "automated" };
  if (mail.messageId && !(await firstTime(`mail:${agent.id}:${mail.messageId}`))) return { skipped: "duplicate" };
  if (!(await allowSender(agent.id, mail.from))) return { skipped: "rate limited" };
  const refs = ([] as string[]).concat(mail.references || []).filter(Boolean);
  const threadId = refs[0] || mail.inReplyTo || mail.messageId || `${mail.from}:${mail.subject}`;
  const conv = await findOrStart(agent, "email", threadId, { email: mail.from.toLowerCase(), name: mail.fromName || undefined });
  await patchConv(conv, { meta: { ...conv.meta, subject: mail.subject, lastMessageId: mail.messageId, references: [...refs, mail.messageId].filter(Boolean).slice(-20) } });
  const body = stripQuoted(mail.text);
  if (!body) return { skipped: "empty" };
  const r = await reply({ agent, conv, text: mail.subject && conv.messages.length <= 1 ? `Subject: ${mail.subject}\n\n${body}` : body });
  if (r.text && !r.queued) {
    await sendMail(cfg, { to: mail.from, subject: /^re:/i.test(mail.subject || "") ? mail.subject! : `Re: ${mail.subject || "Your message"}`, text: r.text, inReplyTo: mail.messageId, references: conv.meta.references });
  }
  return { conversationId: conv.id, replied: !!r.text && !r.queued };
}

// ---------- IMAP polling ----------
export async function pollAll() {
  const all = await db().select().from(T.agents);
  const { rateLimit } = await import("../limits");
  await Promise.all(all.map(async (agent) => {
    const cfg = agent.channels?.email;
    if (!cfg?.enabled || !cfg.imapHost) return;
    if (!(await rateLimit(`imap:${agent.id}`, 1, 45_000))) return; // one poller at a time per inbox
    try { await pollOne(agent, cfg); await setPollState(agent, { lastPollAt: now(), lastError: null }); }
    catch (e) { await setPollState(agent, { lastError: errMsg(e) }); console.warn(`[parley] email poll (${agent.name}):`, errMsg(e)); }
  }));
}
async function setPollState(agent: Agent, patch: Record<string, unknown>) {
  await patchAgent(agent, { channels: { ...agent.channels, email: { ...agent.channels.email, ...patch } } });
}

async function pollOne(agent: Agent, cfg: Record<string, any>) {
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const client = new ImapFlow({ host: cfg.imapHost, port: Number(cfg.imapPort || 993), secure: Number(cfg.imapPort || 993) === 993, auth: { user: cfg.imapUser, pass: cfg.imapPass }, logger: false });
  await client.connect();
  const lock = await client.getMailboxLock("INBOX");
  const todo: any[] = [];
  try {
    for await (const msg of client.fetch({ seen: false }, { source: true, uid: true })) todo.push(msg);
    for (const msg of todo.slice(0, 20)) {
      const p = await simpleParser(msg.source);
      const from = (p.from as any)?.value?.[0];
      try {
        await handleInbound(agent, cfg, { from: from?.address, fromName: from?.name, subject: p.subject, text: p.text, messageId: p.messageId, inReplyTo: p.inReplyTo, references: p.references, headers: p.headers });
      } finally {
        await client.messageFlagsAdd({ uid: msg.uid }, ["\\Seen"], { uid: true });
      }
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
}

export function mount(router: Router) {
  // Inbound webhook for providers that parse mail for you (Postmark, Mailgun, SendGrid…).
  // POST JSON { from, fromName, subject, text, messageId, inReplyTo, references } with ?token=
  router.post("/channels/email/:agentId/inbound", async (ctx) => {
    const { agent, cfg } = await channelConfig(ctx.params.agentId, "email");
    if (!agent) return json({ error: "Email channel not enabled" }, 404);
    if (!cfg.inboundToken || !safeEqual(ctx.query.get("token") || "", cfg.inboundToken)) return json({ error: "Bad token" }, 401);
    const b = await ctx.body();
    const mail: Mail = {
      from: b.from?.address || b.From || b.from || b.sender, fromName: b.fromName || b.FromName,
      subject: b.subject || b.Subject, text: b.text || b.TextBody || b["body-plain"] || b["stripped-text"],
      messageId: b.messageId || b.MessageID || b["Message-Id"], inReplyTo: b.inReplyTo, references: b.references,
      headers: b.headers || {},
    };
    const fromAddr = String(mail.from || "").match(/[\w.+-]+@[\w.-]+/)?.[0];
    if (!fromAddr) return json({ error: "Missing sender" }, 400);
    mail.from = fromAddr;
    const r: any = await handleInbound(agent, cfg, mail).catch((e) => ({ error: errMsg(e) }));
    return json(r, r.error ? 502 : 200);
  });
}
