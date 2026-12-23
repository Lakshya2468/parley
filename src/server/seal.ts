// Encryption at rest for third-party credentials (AES-256-GCM). Set BEYOND_ENCRYPTION_KEY to turn it on.
import crypto from "node:crypto";
import { env } from "./env";

const PREFIX = "enc:v1:";
export const SECRET_KEYS = /token|secret|pass|key|webhookUrl/i;
export const canSeal = () => !!env("ENCRYPTION_KEY");
const key = () => crypto.createHash("sha256").update(`beyond-seal:${env("ENCRYPTION_KEY")}`).digest();

export function seal(plain: string) {
  if (!canSeal() || !plain || plain.startsWith(PREFIX)) return plain;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function open(value: string) {
  if (!value.startsWith(PREFIX)) return value; // stored before encryption was turned on
  if (!canSeal()) return "";
  try {
    const b = Buffer.from(value.slice(PREFIX.length), "base64url");
    const d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    console.warn("[beyond] a stored credential couldn't be decrypted. Did BEYOND_ENCRYPTION_KEY change?");
    return "";
  }
}

function walk(v: any, fn: (s: string) => string, secret = false): any {
  if (typeof v === "string") return secret ? fn(v) : v;
  if (Array.isArray(v)) return v.map((x) => walk(x, fn, secret));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, fn, typeof x === "string" ? SECRET_KEYS.test(k) || k === "Authorization" || k === "authorization" : false)]));
  return v;
}
export const sealSecrets = (v: unknown) => (canSeal() ? walk(v, seal) : v);
export const openSecrets = (v: unknown) => walk(v, open);

/** Signed, expiring values for OAuth `state` parameters. */
const signingKey = () => env("ENCRYPTION_KEY") || process.env.CRON_SECRET || process.env.GOOGLE_CLIENT_SECRET || process.env.META_APP_SECRET || process.env.SLACK_CLIENT_SECRET || "";
export function signState(data: Record<string, unknown>, minutes = 15) {
  if (!signingKey()) throw new Error("Set BEYOND_ENCRYPTION_KEY first.");
  const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + minutes * 60_000 })).toString("base64url");
  return `${body}.${crypto.createHmac("sha256", signingKey()).update(`state:${body}`).digest("base64url")}`;
}
export function readState<T = Record<string, any>>(v: string | null): T | null {
  const [body, sig] = String(v || "").split(".");
  if (!body || !sig || !signingKey()) return null;
  const want = Buffer.from(crypto.createHmac("sha256", signingKey()).update(`state:${body}`).digest("base64url"));
  const got = Buffer.from(sig);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try { const d = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); return d.exp > Date.now() ? d : null; } catch { return null; }
}
