// Shared helpers for messaging channels.
import { getAgent, getConv, patchConv, type Agent, type Conversation } from "../repo";
import { startConversation } from "../engine";
import { findByExternal } from "../helpdesk";
import { rateLimit } from "../limits";
import type { Contact } from "../types";
export { hmacHex, safeEqual, publicBase } from "../util";
export { firstTime } from "../limits";

export async function channelConfig(agentId: string, name: string): Promise<{ agent: Agent; cfg: Record<string, any> } | { agent: null; cfg: null }> {
  const agent = await getAgent(agentId);
  const cfg = agent?.channels?.[name];
  if (!agent || !cfg?.enabled) return { agent: null, cfg: null };
  return { agent, cfg };
}

export async function findOrStart(agent: Agent, channel: string, externalId: string, contact: Contact = {}): Promise<Conversation> {
  const id = await findByExternal(agent.id, channel, externalId);
  const existing = id ? await getConv(id) : null;
  if (!existing) return startConversation(agent, channel, { externalId, contact });
  const fresh = Object.fromEntries(Object.entries(contact).filter(([, v]) => v !== undefined && v !== ""));
  if (Object.keys(fresh).length) await patchConv(existing, { contact: { ...fresh, ...existing.contact } });
  return existing;
}

export const allowSender = (agentId: string, sender: unknown) => rateLimit(`ch:${agentId}:${sender}`, 15);

// Split long replies for channels with message size limits.
export function chunks(text: string, max: number) {
  const out: string[] = [];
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
