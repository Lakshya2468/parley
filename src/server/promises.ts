// Promises: every commitment made to a customer ("we'll refund you by Friday"), by the AI or a teammate, is
// noticed, given a deadline and an owner, and followed until it's kept. Owners are warned before the deadline;
// if it passes, the ticket is reopened and the customer gets an honest update instead of silence.
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import * as AI from "./ai";
import * as RT from "./realtime";
import { db, T, getAgent, getConv, getUser, getWorkspace, patchConv, type Conversation, type Message, type Workspace } from "./repo";
import { emit, safeFetch } from "./platform";
import { notifyEmail } from "./mail";
import { tokenize } from "./retrieval";
import { parseDue, validTz } from "./time";
import { newId, now, errMsg, publicBase } from "./util";

export type PromiseRow = typeof T.promises.$inferSelect;
export type Found = { what: string; quote: string; dueAt: Date };

const WHO = String.raw`\b(?:i|we|our (?:team|driver|warehouse|billing team|support team)|the team|someone|somebody|a (?:teammate|colleague|specialist|manager)|you)(?:['’]ll| will| am going to| are going to|['’]re going to|['’]m going to)\b`;
const COMMIT = new RegExp(`(?:${WHO}|\\band will\\b)\\s+(.+)`, "i");
const DOING = /\b(?:get back|follow(?:ing)? up|send|email|e-mail|call|phone|ring|refund|ship|dispatch|fix|update|reply|respond|let you know|look into|check|issue|process|credit|replace|resolve|arrange|schedule|contact|reach out|sort|deliver|escalate|review|hear (?:from|back)|receive|be in touch|join|have (?:it|this|that|your))\b/i;
const SOON = /\b(?:shortly|soon|asap|right away|as soon as possible|in a (?:moment|bit|while))\b/i;
const NOT_A_PROMISE = /^\s*(?:if|when|once|unless|after you|before you|should you)\b|\?\s*$|\b(?:won['’]t|can['’]t|cannot|will not|unable|might|may be able|usually|typically|normally)\b/i;
const SOON_HOURS = 4;

// The deadline is shown next to the promise, so "Refund $49 by tomorrow at 5 pm" is stored as "Refund $49".
const WHEN = /\s+(?:(?:by|within|before|in|on|at|until)\s+(?:(?!\s(?:by|within|before|in|on|at|until)\s).)+|(?:later )?(?:today|tonight|tomorrow|this (?:morning|afternoon|evening|week)|next \w+|shortly|soon|asap|right away))$/i;
function withoutDeadline(s: string, at: Date, tz: string) {
  let left = s;
  // Take off one time at a time from the end: "at 5 pm", then "by tomorrow". Stop at anything else, such as "on file".
  for (let tail = left.match(WHEN)?.[0]; tail && (parseDue(tail, at, tz) || SOON.test(tail)); tail = left.match(WHEN)?.[0]) left = left.slice(0, -tail.length);
  return left.trim().split(/\s+/).length >= 2 ? left.trim() : s;
}

/** Find commitments without AI: who will do what, by when. */
export function findPromises(text: string, at: Date, tz: string): Found[] {
  const out: Found[] = [];
  for (const raw of text.replace(/\*\*?|_/g, "").split(/(?<=[.!?])\s+|\n+/)) {
    const s = raw.trim();
    const m = s.match(COMMIT);
    if (!m || NOT_A_PROMISE.test(s) || !DOING.test(m[0])) continue;
    const you = /^you\b/i.test(m[0]);
    if (you && !/\b(?:hear|receive|get|have)\b/i.test(m[1])) continue; // "you'll need to…" is an instruction
    const dueAt = parseDue(s, at, tz) || (SOON.test(s) ? new Date(at.getTime() + SOON_HOURS * 3600_000) : null);
    if (!dueAt) continue;
    const what = withoutDeadline(m[1].replace(/[.!,;:\s]+$/, ""), at, tz).slice(0, 160);
    out.push({ what: (you ? "Customer will " : "") + (you ? what : what[0].toUpperCase() + what.slice(1)), quote: s.slice(0, 300), dueAt });
  }
  return out.slice(0, 3);
}

async function extract(text: string, at: Date, tz: string): Promise<Found[]> {
  const rules = findPromises(text, at, tz);
  // Only spend an AI call on messages that commit to something.
  if (!AI.status(null).live || !COMMIT.test(text) || !DOING.test(text)) return rules;
  try {
    const r = await AI.completeJson<any>({
      system: "You find commitments in a support team's message to a customer: something the business itself says it will do or deliver by a point in time. General policies, things that may happen, and things the customer must do are not commitments. For vague timing (soon, shortly) use 4 hours. Business days skip weekends.",
      prompt: `Now: ${at.toISOString()} (time zone ${tz}).\nMessage:\n"""${text.slice(0, 4000)}"""\n\nReturn [{"what": "short imperative phrase, e.g. Refund order 1042", "quote": "exact words", "due": "ISO 8601 with offset"}], or [] when there are none.`,
    });
    return (Array.isArray(r) ? r : []).map((x) => ({ what: String(x.what || "").slice(0, 160), quote: String(x.quote || "").slice(0, 300), dueAt: new Date(x.due) }))
      .filter((x) => x.what && x.dueAt.getTime() > at.getTime() && x.dueAt.getTime() < at.getTime() + 120 * 864e5).slice(0, 3);
  } catch (e) { console.warn("[beyond] promise check fell back to rules:", errMsg(e)); return rules; }
}

const DONE = /\b(?:i['’]ve|we['’]ve|i have|we have|has been|have been|is now|are now|just (?:sent|issued|processed|refunded|shipped|fixed)|all (?:done|set|sorted)|here(?:['’]s| is| are)|done)\b/i;
const REPLYING = /\b(?:get back|follow up|update|let you know|reply|respond|hear|be in touch|look into|check|contact|reach out|join)\b/i;

async function fulfilled(list: PromiseRow[], text: string): Promise<string[]> {
  if (AI.status(null).live) {
    try {
      const r = await AI.completeJson<any>({
        system: "A support team made promises to a customer. Decide which ones this new message shows are now fulfilled. A delay, an apology or another promise does not fulfil one.",
        prompt: `Promises:\n${list.map((p) => `${p.id}: ${p.what} ("${p.quote}")`).join("\n")}\n\nNew message:\n"""${text.slice(0, 4000)}"""\n\nReturn an array of fulfilled ids, or [].`,
      });
      return (Array.isArray(r) ? r : []).map(String);
    } catch { /* fall through to the rules */ }
  }
  if (/\b(?:sorry|delay|still|not yet|haven['’]t)\b/i.test(text) || COMMIT.test(text)) return [];
  const words = new Set(tokenize(text));
  return list.filter((p) => (DONE.test(text) && tokenize(p.what).some((t) => words.has(t))) || (REPLYING.test(p.what) && text.length > 20)).map((p) => p.id);
}

/** Look at a message that just went out. Runs in the background after every AI or teammate message. */
export async function observe(conv: Conversation, m: Message) {
  if (m.trace?.promise || m.trace?.error || m.trace?.limit) return;
  const ws = await getWorkspace(conv.workspaceId);
  if (!ws?.promiseSettings?.enabled) return;
  if (m.role === "human") {
    const open = await db().select().from(T.promises).where(and(eq(T.promises.conversationId, conv.id), inArray(T.promises.status, ["open", "broken"])));
    if (open.length) for (const id of await fulfilled(open, m.content)) {
      const p = open.find((x) => x.id === id);
      if (p) await settle(p, "kept", `${m.author?.name || "A teammate"} followed through`);
    }
  }
  const at = new Date(m.at);
  for (const f of await extract(m.content, at, validTz(ws.schedule?.timezone) || "UTC")) {
    await create(conv, { ...f, messageId: m.id, madeBy: m.role === "human" ? "human" : "ai", authorName: m.author?.name || null, ownerId: conv.assigneeId || (m.role === "human" && m.by?.startsWith("usr_") ? m.by : null) });
  }
}

export async function create(conv: Conversation, p: { what: string; quote: string; dueAt: Date; messageId: string; madeBy: string; authorName?: string | null; ownerId?: string | null }) {
  const row: PromiseRow = {
    id: newId("prm"), workspaceId: conv.workspaceId, agentId: conv.agentId, conversationId: conv.id, messageId: p.messageId, what: p.what, quote: p.quote,
    madeBy: p.madeBy, authorName: p.authorName || null, ownerId: p.ownerId || null, dueAt: p.dueAt.toISOString(), status: "open",
    remindedAt: null, customerUpdatedAt: null, resolvedAt: null, resolution: null, createdAt: now(),
  };
  const [saved] = await db().insert(T.promises).values(row).onConflictDoNothing().returning();
  if (!saved) return null;
  emit(conv.workspaceId, "promise.created", saved);
  await tell(saved);
  return saved;
}

/** Push a change to the dashboard, and to the customer's chat when the workspace shows promises there. */
async function tell(p: PromiseRow) {
  await RT.toWorkspace(p.workspaceId, "promise", p);
  if ((await getWorkspace(p.workspaceId))?.promiseSettings?.showCustomer) await RT.toConversation(p.conversationId, "promise", { messageId: p.messageId, what: p.what, dueAt: p.dueAt, status: p.status });
}

export async function settle(p: PromiseRow, status: "kept" | "dismissed" | "open", resolution = "") {
  const patch = { status, resolution: resolution.slice(0, 300) || null, resolvedAt: status === "open" ? null : now() };
  Object.assign(p, patch);
  await db().update(T.promises).set(patch).where(eq(T.promises.id, p.id));
  if (status === "kept") emit(p.workspaceId, "promise.kept", p);
  await tell(p);
  return p;
}

export async function update(p: PromiseRow, b: { dueAt?: string; ownerId?: string | null; what?: string }) {
  const patch: Partial<PromiseRow> = {};
  if (b.what) patch.what = b.what.slice(0, 160);
  if ("ownerId" in b) patch.ownerId = b.ownerId || null;
  if (b.dueAt) Object.assign(patch, { dueAt: new Date(b.dueAt).toISOString(), remindedAt: null, status: "open", resolvedAt: null, resolution: null, customerUpdatedAt: null });
  if (Object.keys(patch).length) { Object.assign(p, patch); await db().update(T.promises).set(patch).where(eq(T.promises.id, p.id)); await tell(p); }
  return p;
}

export const promisesFor = (conversationId: string) => db().select().from(T.promises).where(and(eq(T.promises.conversationId, conversationId), sql`${T.promises.status} <> 'dismissed'`)).orderBy(asc(T.promises.createdAt));

export async function listPromises(workspaceId: string, { status, conversationId, limit = 200 }: { status?: string; conversationId?: string; limit?: number } = {}) {
  const where: (SQL | undefined)[] = [eq(T.promises.workspaceId, workspaceId), status ? eq(T.promises.status, status) : undefined, conversationId ? eq(T.promises.conversationId, conversationId) : undefined];
  const rows = await db().select({ p: T.promises, contact: T.conversations.contact, channel: T.conversations.channel, title: T.conversations.title })
    .from(T.promises).innerJoin(T.conversations, eq(T.conversations.id, T.promises.conversationId)).where(and(...where))
    .orderBy(status === "kept" || status === "dismissed" ? desc(T.promises.resolvedAt) : asc(T.promises.dueAt)).limit(limit);
  return rows.map(({ p, contact, channel, title }) => ({ ...p, channel, title, customer: contact.name || contact.email || contact.phone || null }));
}

export async function promiseStats(workspaceId: string, days = 30) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const P = T.promises;
  const [r] = await db().select({
    open: count(sql`case when ${P.status} = 'open' then 1 end`), overdue: count(sql`case when ${P.status} = 'broken' then 1 end`),
    dueSoon: count(sql`case when ${P.status} = 'open' and ${P.dueAt} < now() + interval '24 hours' then 1 end`),
    kept: count(sql`case when ${P.status} = 'kept' and ${P.createdAt} >= ${since} then 1 end`),
    onTime: count(sql`case when ${P.status} = 'kept' and ${P.createdAt} >= ${since} and ${P.resolvedAt} <= ${P.dueAt} then 1 end`),
    late: count(sql`case when ${P.createdAt} >= ${since} and (${P.status} = 'broken' or (${P.status} = 'kept' and ${P.resolvedAt} > ${P.dueAt})) then 1 end`),
  }).from(P).where(eq(P.workspaceId, workspaceId));
  const n = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])) as Record<keyof typeof r, number>;
  return { ...n, days, keptRate: n.onTime + n.late ? n.onTime / (n.onTime + n.late) : null };
}

// ---------- the follow-through, run every few minutes ----------
const when = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

async function alertOwner(ws: Workspace, p: PromiseRow, title: string) {
  const link = `${publicBase()}/app/inbox/${p.conversationId}`;
  const owner = p.ownerId ? await getUser(p.ownerId) : null;
  const body = `${title}\n\n“${p.quote}”\nDue ${when(p.dueAt, validTz(ws.schedule?.timezone) || "UTC")} · ${owner ? `Owner: ${owner.name}` : "No owner yet"}\n${link}`;
  const to = owner?.email || ws.notifications?.email;
  if (to) await notifyEmail(to, title, body);
  if (ws.notifications?.slackWebhook) await safeFetch(ws.notifications.slackWebhook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: body }) }).catch((e) => console.warn("[beyond] promise alert:", errMsg(e)));
}

/** Warn owners about promises coming due, and act on the ones that passed. */
export async function sweep({ max = 100 } = {}) {
  const t = now();
  let reminded = 0, broken = 0;
  const cache = new Map<string, Workspace | null>();
  const wsOf = async (id: string) => { if (!cache.has(id)) cache.set(id, await getWorkspace(id)); return cache.get(id)!; };

  const soon = await db().select().from(T.promises).where(and(eq(T.promises.status, "open"), isNull(T.promises.remindedAt), gte(T.promises.dueAt, t), lt(T.promises.dueAt, new Date(Date.now() + 864e5).toISOString()))).orderBy(asc(T.promises.dueAt)).limit(max * 5);
  for (const p of soon) {
    const ws = await wsOf(p.workspaceId);
    if (!ws?.promiseSettings.enabled || new Date(p.dueAt).getTime() - Date.now() > ws.promiseSettings.remindMinutes * 60_000) continue;
    const won = await db().update(T.promises).set({ remindedAt: t }).where(and(eq(T.promises.id, p.id), isNull(T.promises.remindedAt))).returning({ id: T.promises.id });
    if (!won.length) continue;
    await alertOwner(ws, p, `Promise due soon: ${p.what}`);
    await RT.toWorkspace(p.workspaceId, "promise", { ...p, remindedAt: t, due: true });
    reminded++;
  }

  for (const p of await db().select().from(T.promises).where(and(eq(T.promises.status, "open"), lte(T.promises.dueAt, t))).orderBy(asc(T.promises.dueAt)).limit(max)) {
    const ws = await wsOf(p.workspaceId);
    if (!ws?.promiseSettings.enabled) continue;
    const [row] = await db().update(T.promises).set({ status: "broken" }).where(and(eq(T.promises.id, p.id), eq(T.promises.status, "open"))).returning();
    if (!row) continue; // another instance got there first
    broken++;
    try { await handleBroken(ws, row); } catch (e) { console.warn("[beyond] overdue promise:", errMsg(e)); }
  }
  return { reminded, broken };
}

async function handleBroken(ws: Workspace, p: PromiseRow) {
  emit(p.workspaceId, "promise.broken", p);
  await alertOwner(ws, p, `Promise overdue: ${p.what}`);
  const conv = await getConv(p.conversationId);
  if (conv) {
    const H = await import("./helpdesk");
    if (conv.status !== "open") await H.setStatus(conv, "open");
    await patchConv(conv, { priority: conv.priority === "urgent" ? "urgent" : "high", ...(p.ownerId && !conv.assigneeId ? { assigneeId: p.ownerId } : {}) });
    if (ws.promiseSettings.updateCustomer && !["voice", "api", "playground", "test"].includes(conv.channel)) await updateCustomer(ws, conv, p);
    await RT.toWorkspace(conv.workspaceId, "conversation", H.summary(conv));
  }
  await tell(p);
}

async function updateCustomer(ws: Workspace, conv: Conversation, p: PromiseRow) {
  const H = await import("./helpdesk");
  const agent = await getAgent(conv.agentId);
  const name = conv.contact?.name?.split(" ")[0];
  let text = `Hi${name ? ` ${name}` : ""}, a quick and honest update. We told you: “${p.quote}” That hasn't happened yet, and we're sorry. Your conversation has moved to the top of our team's list, and a person will follow up here.`;
  if (AI.status(agent).live) {
    try {
      const t = await AI.complete({ agent, system: "You write short, honest updates for a support team that missed a deadline it gave a customer. Apologise once, say it isn't done yet and that a person has been alerted. Never invent a reason, a new deadline or compensation. Plain text, 2-3 sentences, in the language of the original message.", prompt: `We said: "${p.quote}"\nWhat was promised: ${p.what}\nCustomer's first name: ${name || "unknown"}` });
      if (t.trim()) text = t.trim().slice(0, 800);
    } catch { /* the plain version is fine */ }
  }
  const m = await H.addMessage(conv, { role: "assistant", content: text, trace: { promise: true } });
  await RT.toConversation(conv.id, "message", { message: H.publicMessage(m) });
  await db().update(T.promises).set({ customerUpdatedAt: now() }).where(eq(T.promises.id, p.id));
  p.customerUpdatedAt = now();
  try { await (await import("./channels/deliver")).deliverToChannel(conv, text, { id: "beyond", name: agent?.appearance.displayName || ws.name }); }
  catch (e) {
    m.trace = { promise: true, delivery: { ok: false, error: errMsg(e).slice(0, 300) } };
    await db().update(T.messages).set({ trace: m.trace }).where(eq(T.messages.id, m.id));
  }
}
