// Helpdesk: conversation messages, human handoff, routing rules, schedules, leads, CSAT.
import { and, desc, eq } from "drizzle-orm";
import { db, T, getWorkspace, patchConv, patchWorkspace, insertLead, membersOf, type Conversation, type Message, type Workspace, type Lead, type User } from "./repo";
import * as RT from "./realtime";
import { emit, redact, safeFetch } from "./platform";
import { createTicket } from "./integrations/helpdesks";
import { newId, now, errMsg } from "./util";
import { background } from "./background";
import type { UiBlock, AgentAction, Contact } from "./types";

export function publicMessage(m: Message) {
  return { id: m.id, role: m.role, content: m.content, at: m.at, ui: m.ui, sources: m.sources, author: m.author, rating: m.rating };
}

function titleFor(c: Conversation) {
  const first = c.messages.find((m) => m.role === "user");
  return first?.content?.slice(0, 120) || (c.meta?.purpose ? `Outbound call: ${c.meta.purpose}`.slice(0, 120) : "(no messages)");
}

export function summary(c: Conversation) {
  return {
    id: c.id, agentId: c.agentId, channel: c.channel, status: c.status, assigneeId: c.assigneeId, teamId: c.teamId, priority: c.priority,
    tags: c.tags, contact: c.contact, csat: c.csat, unread: c.unread, createdAt: c.createdAt, updatedAt: c.updatedAt,
    title: c.title || titleFor(c), preview: c.preview, count: c.messageCount, handoff: c.handoff,
  };
}

const privacyCache = new Map<string, { at: number; redact: boolean }>();
async function shouldRedact(workspaceId: string) {
  const hit = privacyCache.get(workspaceId);
  if (hit && Date.now() - hit.at < 30_000) return hit.redact;
  const ws = await getWorkspace(workspaceId);
  const v = !!ws?.privacy?.redactPII;
  privacyCache.set(workspaceId, { at: Date.now(), redact: v });
  return v;
}
export const forgetPrivacy = (workspaceId: string) => privacyCache.delete(workspaceId);

/** The AI answers these; in every other status (including custom ones) a person owns the conversation. */
export const AI_STATUSES = ["bot", "resolved", "closed"];

const TRUSTED = ["verified", "emailVerified", "userId", "metadata"];
/**
 * Merge details a customer (or the AI on their behalf) typed in. These are claims, not proof: they can never
 * mark someone as verified, nor change the identity of a customer the website has already verified.
 */
export function mergeClaimed(contact: Contact, claimed: Record<string, unknown>): Contact {
  const fresh = Object.fromEntries(Object.entries(claimed).filter(([k, v]) => !TRUSTED.includes(k) && v !== undefined && v !== ""));
  return contact.verified ? { ...fresh, ...contact } : { ...contact, ...fresh };
}

export async function addMessage(conv: Conversation, msg: Omit<Message, "id" | "at"> & Partial<Pick<Message, "id" | "at">>) {
  const m: Message = { id: newId("msg"), at: now(), ...msg } as Message;
  if (!conv.ephemeral && (m.role === "user" || m.role === "human") && typeof m.content === "string" && (await shouldRedact(conv.workspaceId))) m.content = redact(m.content);
  conv.messages.push(m);
  const patch: Partial<Conversation> = {
    updatedAt: m.at, messageCount: conv.messages.length, preview: (m.content || "").slice(0, 140), title: titleFor(conv),
  };
  if (m.role === "user") patch.hasUserMessage = true;
  // Writing again after a conversation was resolved starts it up again with the AI.
  if (m.role === "user" && ["resolved", "closed"].includes(conv.status)) { patch.status = "bot"; patch.resolvedAt = null; }
  else if (m.role === "user" && conv.status !== "bot") patch.unread = (conv.unread || 0) + 1;
  if (conv.ephemeral || conv.channel === "test") { Object.assign(conv, patch); return m; } // test runs stay private
  await db().insert(T.messages).values({ ...m, conversationId: conv.id, workspaceId: conv.workspaceId, content: m.content || "" } as any);
  await patchConv(conv, patch);
  await RT.toWorkspace(conv.workspaceId, "message", { conversationId: conv.id, message: m, conversation: summary(conv) });
  if (m.role === "human" || m.role === "system") await RT.toConversation(conv.id, "message", { message: publicMessage(m) });
  emit(conv.workspaceId, "message.created", { conversationId: conv.id, agentId: conv.agentId, message: publicMessage(m) });
  if ((m.role === "human" || m.role === "assistant") && conv.channel !== "playground") background(async () => (await import("./promises")).observe(conv, m), "promise tracking");
  return m;
}

export async function setStatus(conv: Conversation, status: string, by?: string | null) {
  const prev = conv.status;
  const patch: Partial<Conversation> = { status, updatedAt: now() };
  if (status === "resolved" && prev !== "resolved") patch.resolvedAt = now();
  await patchConv(conv, patch);
  if (conv.ephemeral) return;
  await RT.toWorkspace(conv.workspaceId, "conversation", summary(conv));
  await RT.toConversation(conv.id, "status", { status, csat: status === "resolved" && conv.channel === "web" && !conv.csat });
  if (status === "resolved" && prev !== "resolved") emit(conv.workspaceId, "conversation.resolved", { conversationId: conv.id, agentId: conv.agentId, by: by || null });
}

// ---------- presence & schedule ----------
export function withinHours(ws: Workspace, date = new Date()) {
  const sch = ws.schedule;
  if (!sch?.enabled) return true;
  let parts: Record<string, string>;
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: sch.timezone || "UTC", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date).map((p) => [p.type, p.value]));
  } catch { return true; }
  const day = parts.weekday.slice(0, 3).toLowerCase();
  const hm = `${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`;
  return (sch.days[day] || []).some(([a, b]) => hm >= a && hm < b);
}
export async function teamAvailable(ws: Workspace) {
  if (!withinHours(ws)) return false;
  const online = new Set(await RT.onlineUsers(ws.id));
  return (await membersOf(ws.id)).some((m) => online.has(m.userId) && m.role !== "viewer");
}

// ---------- routing rules ----------
export async function applyRules(conv: Conversation, event: "created" | "escalated") {
  if (conv.ephemeral) return;
  const ws = await getWorkspace(conv.workspaceId);
  if (!ws || !(ws.rules || []).length) return;
  const textAll = conv.messages.filter((m) => m.role === "user").map((m) => m.content).join(" ").toLowerCase();
  const patch: Partial<Conversation> = {};
  const tags = [...conv.tags];
  let teamsChanged = false;
  for (const r of ws.rules || []) {
    if (!r.enabled || r.event !== event) continue;
    const m = r.match || {};
    if (m.agentId && m.agentId !== conv.agentId) continue;
    if (m.channel && m.channel !== conv.channel) continue;
    if (m.keyword && !m.keyword.toLowerCase().split(",").some((k) => k.trim() && textAll.includes(k.trim()))) continue;
    if (m.tag && !tags.includes(m.tag)) continue;
    const t = r.then || {};
    if (t.addTag && !tags.includes(t.addTag)) { tags.push(t.addTag); patch.tags = tags; }
    if (t.priority) patch.priority = t.priority;
    if (t.teamId) {
      patch.teamId = t.teamId;
      const team = ws.teams.find((x) => x.id === t.teamId);
      if (team?.memberIds?.length && !(patch.assigneeId ?? conv.assigneeId)) {
        const online = await RT.onlineUsers(ws.id);
        const pool = team.memberIds.filter((id) => online.includes(id));
        const list = pool.length ? pool : team.memberIds;
        team.rr = ((team.rr ?? -1) + 1) % list.length;
        patch.assigneeId = list[team.rr];
        teamsChanged = true;
      }
    }
    if (t.assignTo) patch.assigneeId = t.assignTo;
  }
  if (teamsChanged) await patchWorkspace(ws, { teams: ws.teams });
  if (Object.keys(patch).length) await patchConv(conv, patch);
}

// ---------- escalation ----------
export async function escalate(conv: Conversation, { reason, summary: sum, by = "ai", action = null, test = false, ui = () => {} }: { reason?: string; summary?: string; by?: string; action?: AgentAction | null; test?: boolean; ui?: (b: UiBlock) => void }) {
  if (test || conv.ephemeral) return { simulated: true, note: "Test mode: would hand off to a human." };
  const ws = (await getWorkspace(conv.workspaceId))!;
  await patchConv(conv, { handoff: { reason: reason || "", summary: sum || "", by, at: now() } });
  await applyRules(conv, "escalated");
  const live = await teamAvailable(ws);
  await setStatus(conv, live ? "open" : "pending");
  await addMessage(conv, { role: "system", content: live ? "A teammate has been notified and will join shortly." : "Our team is offline right now. We'll reply as soon as we're back." });
  emit(conv.workspaceId, "conversation.escalated", { conversationId: conv.id, agentId: conv.agentId, reason, summary: sum, live });
  background(notifyTeam(ws, conv, `New handoff: ${reason || "visitor asked for a human"}`), "slack notify");

  const target = action?.config?.target || "inbox";
  if (target !== "inbox") background(createExternalTicket(target, action!.config, conv, sum), "external ticket");

  if (!live && !conv.contact?.email && conv.channel === "web") {
    ui({ type: "form", formType: "handoff_contact", title: "How can we reach you?", text: "Leave your email and we'll reply there.", submitLabel: "Send", fields: [{ name: "email", label: "Email", type: "email", required: true }, { name: "name", label: "Name", type: "text" }] });
  }
  return { handedOff: true, teamOnline: live, note: live ? "Tell the visitor a teammate will join in a moment." : "Tell the visitor the team is offline and will follow up" + (conv.contact?.email ? ` at ${conv.contact.email}.` : "; ask them to leave their email in the form.") };
}

async function notifyTeam(ws: Workspace, conv: Conversation, title: string) {
  const url = ws.notifications?.slackWebhook;
  if (url) await safeFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `🙋 ${title}\nConversation ${conv.id} · ${conv.channel}${conv.contact?.email ? ` · ${conv.contact.email}` : ""}` }) });
}

export async function createExternalTicket(target: string, cfg: Record<string, any>, conv: Conversation, sum?: string) {
  const transcript = conv.messages.filter((m) => m.role !== "system").map((m) => `${m.role === "user" ? "Customer" : m.role === "human" ? "Teammate" : "AI"}: ${m.content}`).join("\n").slice(-8000);
  const t = {
    subject: (conv.handoff?.reason || "Support request").slice(0, 140),
    description: `${sum || ""}\n\n--- Conversation (${conv.channel}, ${conv.id}) ---\n${transcript}`.trim(),
    email: conv.contact?.email, name: conv.contact?.name, priority: conv.priority,
  };
  const handoff = { ...(conv.handoff || { at: now() }) };
  try {
    const r = await createTicket(target, cfg, t);
    handoff.external = { target, ok: true, id: r.id ?? null, url: r.url || null, at: now() };
  } catch (e) {
    handoff.external = { target, ok: false, error: errMsg(e).slice(0, 300), at: now() };
    console.warn(`[beyond] ${target} ticket failed:`, errMsg(e));
  }
  await patchConv(conv, { handoff });
  await RT.toWorkspace(conv.workspaceId, "conversation", summary(conv));
  return handoff.external!;
}

// ---------- staff actions ----------
export async function staffReply(conv: Conversation, user: Pick<User, "id" | "name">, content: string) {
  if (conv.status !== "open") await setStatus(conv, "open");
  const patch: Partial<Conversation> = { unread: 0 };
  if (!conv.assigneeId) patch.assigneeId = user.id;
  if (!conv.firstResponseAt) patch.firstResponseAt = now();
  await patchConv(conv, patch);
  const m = await addMessage(conv, { role: "human", content, by: user.id, author: { name: user.name } });
  try {
    const { deliverToChannel } = await import("./channels/deliver");
    await deliverToChannel(conv, content, user);
  } catch (e) {
    // Tell the teammate: silently dropping a reply is worse than an error.
    console.warn(`[beyond] delivery to ${conv.channel} failed:`, errMsg(e));
    m.trace = { delivery: { ok: false, error: errMsg(e).slice(0, 300) } };
    await db().update(T.messages).set({ trace: m.trace }).where(eq(T.messages.id, m.id));
    await RT.toWorkspace(conv.workspaceId, "message", { conversationId: conv.id, message: m, conversation: summary(conv) });
  }
  return m;
}

export async function handBackToAi(conv: Conversation) {
  await patchConv(conv, { handoff: conv.handoff ? { ...conv.handoff, returnedAt: now() } : null });
  await setStatus(conv, "bot");
  await addMessage(conv, { role: "system", content: "You're chatting with our AI assistant again." });
}

// ---------- leads ----------
const pick = (o: Record<string, string>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));
export async function saveLead(conv: Conversation, data: Record<string, unknown>, source = "form") {
  const clean = Object.fromEntries(Object.entries(data || {}).filter(([, v]) => v && typeof v === "string").map(([k, v]) => [k.slice(0, 40), (v as string).slice(0, 500)]));
  await patchConv(conv, { contact: mergeClaimed(conv.contact, pick(clean, ["name", "email", "phone"])) });
  if (conv.ephemeral) return null;
  const lead: Lead = { id: newId("led"), workspaceId: conv.workspaceId, agentId: conv.agentId, conversationId: conv.id, channel: conv.channel, source, ...clean, createdAt: now() };
  await insertLead(lead);
  emit(conv.workspaceId, "lead.created", lead);
  await RT.toWorkspace(conv.workspaceId, "lead", lead);
  return lead;
}

export async function submitCsat(conv: Conversation, score: unknown, comment: unknown) {
  await patchConv(conv, { csat: { score: Math.max(1, Math.min(5, Number(score) || 0)), comment: String(comment || "").slice(0, 1000), at: now() } });
  emit(conv.workspaceId, "csat.submitted", { conversationId: conv.id, agentId: conv.agentId, ...conv.csat });
  await RT.toWorkspace(conv.workspaceId, "conversation", summary(conv));
}

/** Find an open conversation with a channel's thread id. */
export async function findByExternal(agentId: string, channel: string, externalId: string) {
  const { ne } = await import("drizzle-orm");
  const [row] = await db().select({ id: T.conversations.id }).from(T.conversations)
    .where(and(eq(T.conversations.agentId, agentId), eq(T.conversations.channel, channel), eq(T.conversations.externalId, externalId), ne(T.conversations.status, "closed")))
    .orderBy(desc(T.conversations.createdAt)).limit(1);
  return row?.id ?? null;
}
