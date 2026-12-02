// Helpdesk: conversation messages, human handoff, routing rules, schedules, leads, CSAT.
import * as S from "./store.js";
import * as RT from "./realtime.js";
import { emit, redact, safeFetch } from "./platform.js";
import { createTicket } from "./integrations/helpdesks.js";

// Channel adapters register how to deliver a human reply back to the visitor.
const deliverers = new Map();
export const registerDelivery = (channel, fn) => deliverers.set(channel, fn);

export function addMessage(conv, msg) {
  const ws = S.get("workspaces", conv.workspaceId);
  const m = { id: S.newId("msg"), at: S.now(), ...msg };
  if (ws?.privacy?.redactPII && (m.role === "user" || m.role === "human") && typeof m.content === "string") m.content = redact(m.content);
  conv.messages.push(m);
  conv.updatedAt = m.at;
  if (m.role === "user" && conv.status !== "bot") conv.unread = (conv.unread || 0) + 1;
  if (conv.channel === "test") return m; // test runs stay private
  S.touch(conv);
  RT.toWorkspace(conv.workspaceId, "message", { conversationId: conv.id, message: m, conversation: summary(conv) });
  if (m.role === "human" || m.role === "system") RT.toConversation(conv.id, "message", { message: publicMessage(m) });
  if (conv.channel !== "test") emit(conv.workspaceId, "message.created", { conversationId: conv.id, agentId: conv.agentId, message: publicMessage(m) });
  return m;
}

export function publicMessage(m) {
  return { id: m.id, role: m.role, content: m.content, at: m.at, ui: m.ui, sources: m.sources, author: m.author, rating: m.rating };
}

export function summary(c) {
  const last = c.messages[c.messages.length - 1];
  const first = c.messages.find((m) => m.role === "user");
  return {
    id: c.id, agentId: c.agentId, channel: c.channel, status: c.status, assigneeId: c.assigneeId, teamId: c.teamId, priority: c.priority,
    tags: c.tags, contact: c.contact, csat: c.csat, unread: c.unread, createdAt: c.createdAt, updatedAt: c.updatedAt,
    title: first?.content?.slice(0, 120) || (c.meta?.purpose ? `Outbound call: ${c.meta.purpose}`.slice(0, 120) : "(no messages)"), preview: last?.content?.slice(0, 140) || "", count: c.messages.length,
    handoff: c.handoff,
  };
}

export function setStatus(conv, status, by) {
  const prev = conv.status;
  conv.status = status;
  conv.updatedAt = S.now();
  S.touch(conv);
  RT.toWorkspace(conv.workspaceId, "conversation", summary(conv));
  RT.toConversation(conv.id, "status", { status, csat: status === "resolved" && conv.channel === "web" && !conv.csat });
  if (status === "resolved" && prev !== "resolved") {
    conv.resolvedAt = S.now();
    emit(conv.workspaceId, "conversation.resolved", { conversationId: conv.id, agentId: conv.agentId, by: by || null });
  }
}

// ---------- presence & schedule ----------
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function withinHours(ws, date = new Date()) {
  const sch = ws.schedule;
  if (!sch?.enabled) return true;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: sch.timezone || "UTC", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date).map((p) => [p.type, p.value]));
  const day = parts.weekday.slice(0, 3).toLowerCase();
  const hm = `${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`;
  return (sch.days[day] || []).some(([a, b]) => hm >= a && hm < b);
}
export function teamAvailable(ws) {
  return withinHours(ws) && RT.onlineUsers(ws.id).some((uid) => {
    const m = S.one("members", (x) => x.userId === uid && x.workspaceId === ws.id);
    return m && m.role !== "viewer";
  });
}

// ---------- routing rules ----------
// rule: { id, name, enabled, event: "escalated"|"created", match: { agentId, channel, keyword, tag }, then: { assignTo, teamId, addTag, priority } }
export function applyRules(conv, event) {
  const ws = S.get("workspaces", conv.workspaceId);
  if (!ws) return;
  const textAll = conv.messages.filter((m) => m.role === "user").map((m) => m.content).join(" ").toLowerCase();
  for (const r of ws.rules || []) {
    if (!r.enabled || r.event !== event) continue;
    const m = r.match || {};
    if (m.agentId && m.agentId !== conv.agentId) continue;
    if (m.channel && m.channel !== conv.channel) continue;
    if (m.keyword && !m.keyword.toLowerCase().split(",").some((k) => k.trim() && textAll.includes(k.trim()))) continue;
    if (m.tag && !conv.tags.includes(m.tag)) continue;
    const t = r.then || {};
    if (t.addTag && !conv.tags.includes(t.addTag)) conv.tags.push(t.addTag);
    if (t.priority) conv.priority = t.priority;
    if (t.teamId) {
      conv.teamId = t.teamId;
      const team = ws.teams.find((x) => x.id === t.teamId);
      if (team?.memberIds?.length && !conv.assigneeId) {
        const online = RT.onlineUsers(ws.id);
        const pool = team.memberIds.filter((id) => online.includes(id));
        const list = pool.length ? pool : team.memberIds;
        team.rr = ((team.rr ?? -1) + 1) % list.length;
        conv.assigneeId = list[team.rr];
      }
    }
    if (t.assignTo) conv.assigneeId = t.assignTo;
  }
  S.touch();
}

// ---------- escalation ----------
export async function escalate(conv, { reason, summary: sum, by = "ai", action = null, test = false, ui = () => {} }) {
  const ws = S.get("workspaces", conv.workspaceId);
  if (test) return { simulated: true, note: "Test mode: would hand off to a human." };
  conv.handoff = { reason: reason || "", summary: sum || "", by, at: S.now() };
  applyRules(conv, "escalated");
  const live = teamAvailable(ws);
  setStatus(conv, live ? "open" : "pending");
  addMessage(conv, { role: "system", content: live ? "A teammate has been notified and will join shortly." : "Our team is offline right now. We'll reply as soon as we're back." });
  emit(conv.workspaceId, "conversation.escalated", { conversationId: conv.id, agentId: conv.agentId, reason, summary: sum, live });
  notifyTeam(ws, conv, `New handoff: ${reason || "visitor asked for a human"}`).catch(() => {});

  const target = action?.config?.target || "inbox";
  if (target !== "inbox") createExternalTicket(target, action.config, conv, sum).catch(() => {});

  if (!live && !conv.contact?.email && conv.channel === "web") {
    ui({ type: "form", formType: "handoff_contact", title: "How can we reach you?", text: "Leave your email and we'll reply there.", submitLabel: "Send", fields: [{ name: "email", label: "Email", type: "email", required: true }, { name: "name", label: "Name", type: "text" }] });
  }
  return { handedOff: true, teamOnline: live, note: live ? "Tell the visitor a teammate will join in a moment." : "Tell the visitor the team is offline and will follow up" + (conv.contact?.email ? ` at ${conv.contact.email}.` : "; ask them to leave their email in the form.") };
}

async function notifyTeam(ws, conv, title) {
  const url = ws.notifications?.slackWebhook;
  if (url) await safeFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `🙋 ${title}\nConversation ${conv.id} · ${conv.channel}${conv.contact?.email ? ` · ${conv.contact.email}` : ""}` }) });
}

export async function createExternalTicket(target, cfg, conv, sum) {
  const transcript = conv.messages.filter((m) => m.role !== "system").map((m) => `${m.role === "user" ? "Customer" : m.role === "human" ? "Teammate" : "AI"}: ${m.content}`).join("\n").slice(-8000);
  const t = {
    subject: (conv.handoff?.reason || "Support request").slice(0, 140),
    description: `${sum || ""}\n\n--- Conversation (${conv.channel}, ${conv.id}) ---\n${transcript}`.trim(),
    email: conv.contact?.email, name: conv.contact?.name, priority: conv.priority,
  };
  conv.handoff ||= { at: S.now() };
  try {
    const r = await createTicket(target, cfg, t);
    conv.handoff.external = { target, ok: true, id: r.id ?? null, url: r.url || null, at: S.now() };
  } catch (e) {
    conv.handoff.external = { target, ok: false, error: e.message.slice(0, 300), at: S.now() };
    console.warn(`[parley] ${target} ticket failed:`, e.message);
  }
  S.touch(conv);
  RT.toWorkspace(conv.workspaceId, "conversation", summary(conv));
  return conv.handoff.external;
}

// ---------- staff actions ----------
export async function staffReply(conv, user, content) {
  if (conv.status !== "open") setStatus(conv, "open");
  if (!conv.assigneeId) conv.assigneeId = user.id;
  conv.unread = 0;
  if (!conv.firstResponseAt) conv.firstResponseAt = S.now();
  const m = addMessage(conv, { role: "human", content, by: user.id, author: { name: user.name } });
  const d = deliverers.get(conv.channel);
  if (d) { try { await d(conv, content, user); } catch (e) { console.warn(`[parley] delivery to ${conv.channel} failed:`, e.message); } }
  return m;
}

export function handBackToAi(conv) {
  conv.handoff = conv.handoff ? { ...conv.handoff, returnedAt: S.now() } : null;
  setStatus(conv, "bot");
  addMessage(conv, { role: "system", content: "You're chatting with our AI assistant again." });
}

// ---------- leads ----------
export function saveLead(conv, data, source = "form") {
  const clean = Object.fromEntries(Object.entries(data || {}).filter(([k, v]) => v && typeof v === "string").map(([k, v]) => [k.slice(0, 40), v.slice(0, 500)]));
  conv.contact = { ...conv.contact, ...pick(clean, ["name", "email", "phone"]) };
  const lead = S.insert("leads", { id: S.newId("led"), workspaceId: conv.workspaceId, agentId: conv.agentId, conversationId: conv.id, channel: conv.channel, source, ...clean, createdAt: S.now() });
  emit(conv.workspaceId, "lead.created", lead);
  RT.toWorkspace(conv.workspaceId, "lead", lead);
  return lead;
}
const pick = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));

export function submitCsat(conv, score, comment) {
  conv.csat = { score: Math.max(1, Math.min(5, Number(score) || 0)), comment: String(comment || "").slice(0, 1000), at: S.now() };
  S.touch(conv);
  emit(conv.workspaceId, "csat.submitted", { conversationId: conv.id, agentId: conv.agentId, ...conv.csat });
  RT.toWorkspace(conv.workspaceId, "conversation", summary(conv));
}
