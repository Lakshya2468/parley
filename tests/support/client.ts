// Helpers shared by the end-to-end tests.
import crypto from "node:crypto";
import fs from "node:fs";
import { inject } from "vitest";

export const B = inject("baseUrl");
export const H = { cookie: inject("cookie"), "content-type": "application/json", "x-requested-with": "beyond" };

export async function api(method: string, path: string, body?: unknown) {
  const r = await fetch(B + path, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: (await r.json().catch(() => null)) as any };
}

export const mockLog = () => fs.readFileSync(inject("mockLog"), "utf8");
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(fn: () => boolean, ms = 40_000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (fn()) return true;
    await wait(250);
  }
  return false;
}

/** Twilio's request signature: HMAC-SHA1 over the full URL plus the sorted form params. */
export const twilioSign = (authToken: string, path: string, params: Record<string, string>) =>
  crypto.createHmac("sha1", authToken).update(B + path + Object.keys(params).sort().map((k) => k + params[k]).join("")).digest("base64");

export async function twilioPost(authToken: string, path: string, params: Record<string, string>, sig?: string) {
  return fetch(B + path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig ?? twilioSign(authToken, path, params) },
    body: new URLSearchParams(params),
  });
}

/** Starts a web conversation through the public chat API (demo mode answers instantly). */
export async function newConversation(agentId: string, text: string): Promise<string> {
  const t = await (await fetch(`${B}/api/public/${agentId}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text }) })).text();
  return JSON.parse(t.match(/event: meta\ndata: (.+)/)![1]).conversationId;
}

export async function firstAgentId(): Promise<string> {
  return (await api("GET", "/api/agents")).data[0].id;
}
