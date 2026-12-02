// Email agent: polls an IMAP inbox (or receives an inbound webhook), replies in-thread over SMTP.
import { readJson, json } from "../http.js";
import { reply } from "../engine.js";
import { registerDelivery } from "../helpdesk.js";
import * as S from "../store.js";
import { channelConfig, findOrStart, safeEqual, firstTime, allowSender } from "./common.js";

const AUTOMATED = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce|notifications?)@/i;

function isAutomated({ from, headers }) {
  const h = (k) => String(headers?.get?.(k) ?? headers?.[k] ?? "").toLowerCase();
  return AUTOMATED.test(from) || (h("auto-submitted") && h("auto-submitted") !== "no") || ["bulk", "list", "junk"].includes(h("precedence")) || !!h("list-unsubscribe") || !!h("x-autoreply") || !!h("x-autorespond");
}

function stripQuoted(text) {
  return String(text || "")
    .split(/\n(?:On .{5,200} wrote:|-----Original Message-----|From: .+\nSent: )/)[0]
    .split("\n").filter((l) => !l.startsWith(">")).join("\n").trim().slice(0, 6000);
}

async function sendMail(cfg, { to, subject, text: body, inReplyTo, references }) {
  const nodemailer = (await import("nodemailer")).default;
  const t = nodemailer.createTransport({ host: cfg.smtpHost, port: Number(cfg.smtpPort || 587), secure: Number(cfg.smtpPort) === 465, auth: { user: cfg.smtpUser || cfg.imapUser, pass: cfg.smtpPass || cfg.imapPass } });
  return t.sendMail({ from: cfg.fromName ? `"${cfg.fromName}" <${cfg.fromAddress || cfg.imapUser}>` : cfg.fromAddress || cfg.imapUser, to, subject, text: body, inReplyTo, references, headers: { "Auto-Submitted": "auto-replied" } });
}

/** Shared handling for one inbound email (from IMAP or webhook). */
export async function handleInbound(agent, cfg, mail) {
  if (!mail.from || isAutomated(mail)) return { skipped: "automated" };
  if (mail.messageId && !firstTime(`mail:${mail.messageId}`)) return { skipped: "duplicate" };
  if (!allowSender(agent.id, mail.from)) return { skipped: "rate limited" };
  const refs = [].concat(mail.references || []).filter(Boolean);
  const threadId = refs[0] || mail.inReplyTo || mail.messageId || `${mail.from}:${mail.subject}`;
  const conv = findOrStart(agent, "email", threadId, { email: mail.from.toLowerCase(), name: mail.fromName || "" });
  conv.meta = { subject: mail.subject, lastMessageId: mail.messageId, references: [...refs, mail.messageId].filter(Boolean).slice(-20) };
  S.touch();
  const body = stripQuoted(mail.text);
  if (!body) return { skipped: "empty" };
  const r = await reply({ agent, conv, text: mail.subject && conv.messages.length <= 1 ? `Subject: ${mail.subject}\n\n${body}` : body });
  if (r.text && !r.queued) {
    await sendMail(cfg, { to: mail.from, subject: /^re:/i.test(mail.subject || "") ? mail.subject : `Re: ${mail.subject || "Your message"}`, text: r.text, inReplyTo: mail.messageId, references: conv.meta.references });
  }
  return { conversationId: conv.id, replied: !!r.text && !r.queued };
}

// ---------- IMAP polling ----------
const busy = new Set();
export async function pollAll() {
  for (const agent of S.all("agents")) {
    const cfg = agent.channels?.email;
    if (!cfg?.enabled || !cfg.imapHost || busy.has(agent.id)) continue;
    busy.add(agent.id);
    pollOne(agent, cfg).catch((e) => { cfg.lastError = e.message; S.touch(); console.warn(`[parley] email poll (${agent.name}):`, e.message); }).finally(() => busy.delete(agent.id));
  }
}

async function pollOne(agent, cfg) {
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const client = new ImapFlow({ host: cfg.imapHost, port: Number(cfg.imapPort || 993), secure: Number(cfg.imapPort || 993) === 993, auth: { user: cfg.imapUser, pass: cfg.imapPass }, logger: false });
  await client.connect();
  const lock = await client.getMailboxLock("INBOX");
  const todo = [];
  try {
    for await (const msg of client.fetch({ seen: false }, { source: true, uid: true })) todo.push(msg);
    for (const msg of todo.slice(0, 20)) {
      const p = await simpleParser(msg.source);
      const from = p.from?.value?.[0];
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
  cfg.lastPollAt = S.now();
  cfg.lastError = null;
  S.touch();
}

export function mount(router) {
  // Inbound webhook for providers that parse mail for you (Postmark, Mailgun, SendGrid…).
  // POST JSON { from, fromName, subject, text, messageId, inReplyTo, references } with ?token=
  router.post("/channels/email/:agentId/inbound", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "email");
    if (!agent) return json(ctx.res, 404, { error: "Email channel not enabled" });
    if (!cfg.inboundToken || !safeEqual(ctx.query.get("token") || "", cfg.inboundToken)) return json(ctx.res, 401, { error: "Bad token" });
    const b = await readJson(ctx.req);
    const mail = {
      from: b.from?.address || b.From || b.from || b.sender, fromName: b.fromName || b.FromName,
      subject: b.subject || b.Subject, text: b.text || b.TextBody || b["body-plain"] || b["stripped-text"],
      messageId: b.messageId || b.MessageID || b["Message-Id"], inReplyTo: b.inReplyTo, references: b.references,
      headers: b.headers || {},
    };
    const fromAddr = String(mail.from || "").match(/[\w.+-]+@[\w.-]+/)?.[0];
    if (!fromAddr) return json(ctx.res, 400, { error: "Missing sender" });
    mail.from = fromAddr;
    const r = await handleInbound(agent, cfg, mail).catch((e) => ({ error: e.message }));
    return json(ctx.res, r.error ? 502 : 200, r);
  });

  registerDelivery("email", async (conv, body, user) => {
    const cfg = S.get("agents", conv.agentId)?.channels?.email;
    if (!cfg?.enabled || !conv.contact?.email) return;
    await sendMail(cfg, { to: conv.contact.email, subject: `Re: ${conv.meta?.subject || "Your message"}`, text: body, inReplyTo: conv.meta?.lastMessageId, references: conv.meta?.references });
  });
}
