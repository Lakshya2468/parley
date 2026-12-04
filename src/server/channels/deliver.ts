// Deliver a teammate's reply back to the visitor on the channel they used.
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
      if (cfg?.enabled && conv.externalId) await (await import("./meta")).send(conv.channel, cfg, conv.externalId, body);
      return;
    }
    case "sms": {
      const cfg = ch.voice;
      if (cfg?.enabled && cfg.accountSid && cfg.fromNumber && conv.externalId) await (await import("./twilio")).sendSms(cfg, conv.externalId, body);
      return;
    }
    case "email": {
      const cfg = ch.email;
      if (!cfg?.enabled || !conv.contact?.email) return;
      await (await import("./email")).sendMail(cfg, { to: conv.contact.email, subject: `Re: ${conv.meta?.subject || "Your message"}`, text: body, inReplyTo: conv.meta?.lastMessageId, references: conv.meta?.references });
      return;
    }
  }
}
