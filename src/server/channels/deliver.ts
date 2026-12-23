// Deliver a teammate's reply back to the visitor on the channel they used.
import { mailConfigured, notifyEmail } from "../mail";
import { getAgent, type Conversation, type User } from "../repo";

export async function deliverToChannel(conv: Conversation, body: string, user: Pick<User, "id" | "name">) {
  const agent = await getAgent(conv.agentId);
  if (!agent) return;
  const ch = agent.channels || {};
  switch (conv.channel) {
    case "telegram": {
      if (ch.telegram?.enabled && conv.externalId) await (await import("./telegram")).send(ch.telegram, conv.externalId, body);
      return;
    }
    case "slack": {
      if (ch.slack?.enabled && conv.meta?.slackChannel) await (await import("./slack")).post(ch.slack, conv.meta.slackChannel, conv.meta.slackThread, `*${user?.name || "Team"}:* ${body}`);
      return;
    }
    case "whatsapp": case "messenger": case "instagram": {
      const cfg = ch[conv.channel];
      if (cfg?.enabled && conv.externalId) await (await import("./meta")).sendStaff(conv.channel, cfg, conv, body);
      return;
    }
    case "sms": {
      const cfg = ch.voice;
      if (cfg?.enabled && cfg.accountSid && cfg.fromNumber && conv.externalId) await (await import("./twilio")).sendSms(cfg, conv.externalId, body);
      return;
    }
    case "email": {
      const cfg = ch.email;
      if (!conv.contact?.email) return;
      if (!cfg?.enabled) {
        // Contact form messages arrive without an email channel: answer from Beyond's own address.
        if (!conv.meta?.contactForm) return;
        if (!mailConfigured()) throw new Error("This server can't send email yet. Set SMTP_URL.");
        if (!(await notifyEmail(conv.contact.email, `Re: ${conv.meta.subject || "Your message"}`, body))) throw new Error("The email could not be sent.");
        return;
      }
      await (await import("./email")).sendMail(cfg, { to: conv.contact.email, subject: `Re: ${conv.meta?.subject || "Your message"}`, text: body, inReplyTo: conv.meta?.lastMessageId, references: conv.meta?.references });
      return;
    }
  }
}
