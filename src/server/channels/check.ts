// "Test connection": asks each platform whether the saved credentials work, in plain words.
import type { Agent } from "../repo";
import { errMsg, publicBase } from "../util";
import { assertPublicHost } from "../platform";
import { graph } from "./meta";
import { slackCall } from "./slack";
import { call as telegram } from "./telegram";
import { accountStatus } from "./twilio";

export type Check = { ok: boolean; message: string; hint?: string };

export async function checkChannel(agent: Agent, name: string): Promise<Check> {
  const c = agent.channels[name];
  if (!c) return { ok: false, message: "Not set up yet." };
  try {
    switch (name) {
      case "slack": { const d = await slackCall("auth.test", c.botToken); return { ok: true, message: `Connected to ${d.team || "Slack"}${d.user ? ` as @${d.user}` : ""}.` }; }
      case "whatsapp": {
        const d = await graph(`${c.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`, c.accessToken);
        return { ok: true, message: `Connected to ${d.display_phone_number || c.phoneNumberId}${d.verified_name ? ` (${d.verified_name})` : ""}.`, hint: !c.managed && !c.appSecret ? "Add the App secret too, or incoming messages will be rejected." : undefined };
      }
      case "messenger": { const d = await graph("me?fields=id,name", c.accessToken); return { ok: true, message: `Connected to the Page ${d.name || d.id || ""}.`.replace(" .", ".") }; }
      case "instagram": {
        const d = await graph("me?fields=id,name,instagram_business_account{username}", c.accessToken);
        const u = d.instagram_business_account?.username;
        return u ? { ok: true, message: `Connected to @${u}.` } : { ok: false, message: "This token works, but no Instagram professional account is linked to the Page." };
      }
      case "telegram": {
        const me = await telegram(c.botToken, "getMe", {});
        const w = await telegram(c.botToken, "getWebhookInfo", {});
        if (w?.last_error_message && Date.now() / 1000 - (w.last_error_date || 0) < 3600) return { ok: false, message: `Telegram can't reach this server: ${w.last_error_message}`, hint: "Check that PUBLIC_URL is a public HTTPS address." };
        return { ok: true, message: `Connected to @${me.username}.` };
      }
      case "voice": { const d = await accountStatus(c); return { ok: d.status === "active", message: d.status === "active" ? `Connected to ${d.friendly_name || "Twilio"}.` : `The Twilio account is ${d.status}.` }; }
      case "email": return await checkEmail(c);
      default: return { ok: true, message: "Nothing to test." };
    }
  } catch (e) { return { ok: false, message: errMsg(e).slice(0, 300) }; }
}

async function checkEmail(c: Record<string, any>): Promise<Check> {
  const done: string[] = [];
  if (c.smtpHost) {
    await assertPublicHost(c.smtpHost);
    const t = (await import("nodemailer")).default.createTransport({ host: c.smtpHost, port: Number(c.smtpPort || 587), secure: Number(c.smtpPort) === 465, auth: { user: c.smtpUser || c.imapUser, pass: c.smtpPass || c.imapPass }, connectionTimeout: 10_000, greetingTimeout: 10_000 });
    try { await t.verify(); done.push("sending"); } catch (e) { throw new Error(`Sending (SMTP) failed: ${errMsg(e)}`); } finally { t.close(); }
  }
  if (c.imapHost) {
    await assertPublicHost(c.imapHost);
    const { ImapFlow } = await import("imapflow");
    const port = Number(c.imapPort || 993);
    const client = new ImapFlow({ host: c.imapHost, port, secure: port === 993, auth: { user: c.imapUser, pass: c.imapPass }, logger: false, connectionTimeout: 10_000 });
    client.on("error", () => {});
    try { await client.connect(); done.push("receiving"); } catch (e: any) { throw new Error(`Receiving (IMAP) failed: ${e?.responseText || errMsg(e)}`); } finally { await client.logout().catch(() => client.close()); }
  }
  if (!done.length) return { ok: false, message: "Add your mail server details first." };
  return { ok: true, message: `Works for ${done.join(" and ")}.`, hint: !c.imapHost ? `Forward incoming mail to ${publicBase()}/channels/email/… or add IMAP details.` : undefined };
}
