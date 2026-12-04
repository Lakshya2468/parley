import crypto from "node:crypto";

export const newId = (prefix: string, bytes = 6) => `${prefix}_${crypto.randomBytes(bytes).toString("hex")}`;
export const now = () => new Date().toISOString();
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const hmacHex = (algo: string, key: string, data: string | Buffer) => crypto.createHmac(algo, key).update(data).digest("hex");
export function safeEqual(a: unknown, b: unknown) {
  const x = Buffer.from(String(a ?? "")), y = Buffer.from(String(b ?? ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export const randomHex = (bytes: number) => crypto.randomBytes(bytes).toString("hex");
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const publicBase = () => (process.env.PUBLIC_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${process.env.PORT || 4321}`)).replace(/\/$/, "");
