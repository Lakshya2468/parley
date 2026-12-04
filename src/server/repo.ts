// Data access: typed rows plus helpers that keep the in-memory object and the database in step.
import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema as T } from "./db";
import type { MessageSource, MessageTrace, UiBlock, Author } from "./types";

export type User = typeof T.users.$inferSelect;
export type Session = typeof T.sessions.$inferSelect;
export type Workspace = typeof T.workspaces.$inferSelect;
export type Member = typeof T.members.$inferSelect;
export type Invite = typeof T.invites.$inferSelect;
export type ApiKey = typeof T.apiKeys.$inferSelect;
export type Webhook = typeof T.webhooks.$inferSelect;
export type SourceRow = typeof T.sources.$inferSelect;
export type Suggestion = typeof T.suggestions.$inferSelect;
export type TestRun = typeof T.testRuns.$inferSelect;
export type AgentRow = typeof T.agents.$inferSelect;
export type ConversationRow = typeof T.conversations.$inferSelect;

/** An agent; `sources` is loaded on demand. `_virtual` agents (suggestion tests) are never written. */
export type Agent = AgentRow & { sources?: SourceRow[]; _virtual?: boolean };

export type Message = {
  id: string; at: string; role: "user" | "assistant" | "human" | "system"; content: string;
  ui?: UiBlock[]; sources?: MessageSource[]; trace?: MessageTrace; author?: Author; by?: string; rating?: "up" | "down" | null;
};
/** A conversation with its messages. `ephemeral` ones (test runs) live only in memory. */
export type Conversation = ConversationRow & { messages: Message[]; ephemeral?: boolean };

export type Lead = Record<string, any> & { id: string; workspaceId: string; createdAt: string };

const strip = <O extends Record<string, any>>(o: O) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as O;

// ---------- generic patch ----------
type Tbl = typeof T.agents | typeof T.workspaces | typeof T.conversations | typeof T.users | typeof T.members | typeof T.sources | typeof T.suggestions | typeof T.webhooks;
async function patchRow<O extends { id: string }>(table: Tbl, obj: O, patch: Partial<O>, skip = false) {
  Object.assign(obj, patch);
  const cols = Object.fromEntries(Object.entries(patch).filter(([k]) => k in table && k !== "id"));
  if (!skip && Object.keys(cols).length) await db().update(table).set(cols as any).where(eq((table as any).id, obj.id));
  return obj;
}

// ---------- users ----------
export const getUser = async (id: string) => (await db().select().from(T.users).where(eq(T.users.id, id)))[0] ?? null;
export const userByEmail = async (email: string) => (await db().select().from(T.users).where(eq(T.users.email, email.trim().toLowerCase())))[0] ?? null;
export const patchUser = (u: User, p: Partial<User>) => patchRow(T.users, u, p);
export const countUsers = async () => Number((await db().select({ n: sql<number>`count(*)` }).from(T.users))[0].n);

// ---------- workspaces & members ----------
export const getWorkspace = async (id: string | null | undefined) => (id ? (await db().select().from(T.workspaces).where(eq(T.workspaces.id, id)))[0] ?? null : null);
export const patchWorkspace = (w: Workspace, p: Partial<Workspace>) => patchRow(T.workspaces, w, p);
export const membership = async (userId: string, workspaceId: string) =>
  (await db().select().from(T.members).where(and(eq(T.members.userId, userId), eq(T.members.workspaceId, workspaceId))))[0] ?? null;
export const membershipsOf = (userId: string) => db().select().from(T.members).where(eq(T.members.userId, userId)).orderBy(asc(T.members.createdAt));
export const membersOf = (workspaceId: string) => db().select().from(T.members).where(eq(T.members.workspaceId, workspaceId)).orderBy(asc(T.members.createdAt));

// ---------- agents ----------
export const getAgent = async (id: string | null | undefined): Promise<Agent | null> => (id ? (await db().select().from(T.agents).where(eq(T.agents.id, id)))[0] ?? null : null);
export const agentsOf = (workspaceId: string): Promise<Agent[]> => db().select().from(T.agents).where(eq(T.agents.workspaceId, workspaceId)).orderBy(asc(T.agents.createdAt));
export const patchAgent = (a: Agent, p: Partial<Agent>) => patchRow(T.agents, a, p, !!a._virtual);
export async function insertAgent(a: AgentRow) { await db().insert(T.agents).values(a); return a as Agent; }

export async function sourcesOf(agentId: string) {
  return db().select().from(T.sources).where(eq(T.sources.agentId, agentId)).orderBy(asc(T.sources.createdAt));
}
/** Load (and cache on the object) the agent's knowledge sources. */
export async function withSources(a: Agent) {
  if (!a.sources) a.sources = await sourcesOf(a.id);
  return a as Agent & { sources: SourceRow[] };
}
export const patchSource = (s: SourceRow, p: Partial<SourceRow>) => patchRow(T.sources, s, p);
/** Bump the knowledge version so caches of retrieval chunks refresh. */
export async function bumpKnowledge(a: Agent) {
  if (a._virtual) return;
  const [r] = await db().update(T.agents).set({ knowledgeVersion: sql`${T.agents.knowledgeVersion} + 1`, updatedAt: new Date().toISOString() }).where(eq(T.agents.id, a.id)).returning({ v: T.agents.knowledgeVersion, u: T.agents.updatedAt });
  if (r) { a.knowledgeVersion = r.v; a.updatedAt = r.u; }
}

// ---------- conversations & messages ----------
function toMessage(r: typeof T.messages.$inferSelect): Message {
  const { seq: _s, conversationId: _c, workspaceId: _w, ...m } = r;
  return strip(m) as Message;
}
export async function messagesOf(conversationId: string) {
  return (await db().select().from(T.messages).where(eq(T.messages.conversationId, conversationId)).orderBy(asc(T.messages.seq))).map(toMessage);
}
export async function getConv(id: string | null | undefined, opts: { messages?: boolean } = { messages: true }): Promise<Conversation | null> {
  if (!id) return null;
  const row = (await db().select().from(T.conversations).where(eq(T.conversations.id, id)))[0];
  if (!row) return null;
  return { ...row, messages: opts.messages === false ? [] : await messagesOf(id) };
}
export const patchConv = (c: Conversation, p: Partial<Conversation>) => patchRow(T.conversations, c, p, !!c.ephemeral);
export async function insertConv(c: Conversation) {
  if (!c.ephemeral) { const { messages: _m, ephemeral: _e, ...row } = c; await db().insert(T.conversations).values(row); }
  return c;
}
/** Messages for many conversations at once (analytics). */
export async function messagesFor(ids: string[]) {
  const out = new Map<string, Message[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await db().select().from(T.messages).where(inArray(T.messages.conversationId, ids.slice(i, i + 500))).orderBy(asc(T.messages.seq));
    for (const r of rows) { const list = out.get(r.conversationId) || []; list.push(toMessage(r)); out.set(r.conversationId, list); }
  }
  return out;
}

// ---------- leads ----------
const LEAD_COLS = ["name", "email", "phone", "company", "notes"] as const;
export function toLead(r: typeof T.leads.$inferSelect): Lead {
  const { data, ...cols } = r;
  return strip({ ...(data || {}), ...cols }) as Lead;
}
export async function insertLead(l: Lead) {
  const data: Record<string, string> = {};
  const row: Record<string, any> = {};
  for (const [k, v] of Object.entries(l)) {
    if (["id", "workspaceId", "agentId", "conversationId", "channel", "source", "createdAt", ...LEAD_COLS].includes(k)) row[k] = v;
    else data[k] = String(v);
  }
  await db().insert(T.leads).values({ ...(row as any), data });
  return l;
}
export const leadsOf = async (workspaceId: string, agentId?: string | null, limit = 5000) =>
  (await db().select().from(T.leads).where(and(eq(T.leads.workspaceId, workspaceId), agentId ? eq(T.leads.agentId, agentId) : undefined)).orderBy(desc(T.leads.createdAt)).limit(limit)).map(toLead);

export { T, db };
