// Beyond's own email (invites, password resets, promise reminders), separate from the agents' email channel.
import { errMsg } from "./util";

export const mailConfigured = () => !!(process.env.SMTP_URL || process.env.SMTP_HOST);

/** Sends a plain-text email. Returns false instead of throwing: email is never the only way to finish a task. */
export async function notifyEmail(to: string, subject: string, text: string) {
  if (!mailConfigured()) return false;
  try {
    const nodemailer = (await import("nodemailer")).default;
    const port = Number(process.env.SMTP_PORT || 587);
    const t = process.env.SMTP_URL
      ? nodemailer.createTransport(process.env.SMTP_URL)
      : nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
    await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER || "Beyond <no-reply@localhost>", to, subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200), text });
    return true;
  } catch (e) { console.warn("[beyond] email failed:", errMsg(e)); return false; }
}
