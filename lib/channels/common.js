// Shared helpers for messaging channels.
import crypto from "node:crypto";
import * as S from "../store.js";
import { startConversation } from "../engine.js";
import { rateLimit } from "../http.js";

export function channelConfig(agentId, name) {
  const agent = S.get("agents", agentId);
  const cfg = agent?.channels?.[name];
  if (!agent || !cfg?.enabled) return { agent: null, cfg: null };
  return { agent, cfg };
}

export function findOrStart(agent, channel, externalId, contact = {}) {
  let conv = S.one("conversations", (c) => c.agentId === agent.id && c.channel === channel && c.externalId === externalId && c.status !== "closed");
  if (!conv) conv = startConversation(agent, channel, { externalId, contact });
  else if (contact && Object.keys(contact).length) { conv.contact = { ...contact, ...conv.contact }; S.touch(conv); }
  return conv;
}

export const hmacHex = (algo, key, data) => crypto.createHmac(algo, key).update(data).digest("hex");
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Drop duplicate webhook deliveries (platforms retry on slow responses).
const seen = new Map();
export function firstTime(key) {
  const t = Date.now();
  if (seen.has(key)) return false;
  seen.set(key, t);
  if (seen.size > 5000) for (const [k, v] of seen) if (t - v > 3600_000) seen.delete(k);
  return true;
}

export const allowSender = (agentId, sender) => rateLimit(`ch:${agentId}:${sender}`, 15);

export const publicBase = () => (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4321}`).replace(/\/$/, "");

// Split long replies for channels with message size limits.
export function chunks(text, max) {
  const out = [];
  let s = String(text);
  while (s.length > max) {
    let cut = s.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = s.lastIndexOf(" ", max);
    if (cut <= 0) cut = max;
    out.push(s.slice(0, cut));
    s = s.slice(cut).trimStart();
  }
  if (s) out.push(s);
  return out;
}
