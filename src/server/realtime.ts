// Live updates across serverless instances: writers append to the `events` table,
// SSE endpoints poll it. Presence comes from members.lastSeenAt heartbeats.
import { and, eq, gt, inArray, lt, sql, asc } from "drizzle-orm";
import { db, T } from "./repo";

export async function publish(topic: string, type: string, data: unknown) {
  try { await db().insert(T.events).values({ topic, type, data: data as any }); }
  catch (e) { console.warn("[parley] realtime publish failed:", (e as Error).message); }
}
export const toWorkspace = (workspaceId: string, type: string, data: unknown) => publish(`ws:${workspaceId}`, type, data);
export const toConversation = (conversationId: string, type: string, data: unknown) => publish(`conv:${conversationId}`, type, data);

export async function latestEventId() {
  const [r] = await db().select({ id: sql<number>`coalesce(max(${T.events.id}), 0)` }).from(T.events);
  return Number(r.id);
}
export async function eventsSince(topics: string[], after: number, limit = 200) {
  return db().select().from(T.events).where(and(inArray(T.events.topic, topics), gt(T.events.id, after))).orderBy(asc(T.events.id)).limit(limit);
}

const ONLINE_MS = 60_000;
export async function heartbeat(workspaceId: string, userId: string) {
  await db().update(T.members).set({ lastSeenAt: new Date().toISOString() }).where(and(eq(T.members.workspaceId, workspaceId), eq(T.members.userId, userId)));
}
export async function onlineUsers(workspaceId: string) {
  const since = new Date(Date.now() - ONLINE_MS).toISOString();
  const rows = await db().select({ userId: T.members.userId }).from(T.members).where(and(eq(T.members.workspaceId, workspaceId), gt(T.members.lastSeenAt, since)));
  return rows.map((r) => r.userId);
}
export async function goOffline(workspaceId: string, userId: string) {
  await db().update(T.members).set({ lastSeenAt: null }).where(and(eq(T.members.workspaceId, workspaceId), eq(T.members.userId, userId)));
}

export async function pruneEvents(maxAgeMs = 3600_000) {
  await db().delete(T.events).where(lt(T.events.at, new Date(Date.now() - maxAgeMs).toISOString()));
}

/**
 * Stream events for `topics` into an SSE response by polling the events table.
 * Each event carries its id, so a reconnecting EventSource resumes from Last-Event-ID.
 * The stream ends after `maxMs` (serverless time limits); EventSource reconnects on its own.
 */
export async function follow(
  topics: string[],
  write: (chunk: string) => void,
  signal: AbortSignal,
  { after, maxMs = 270_000, intervalMs = 1200, onTick }: { after?: number | null; maxMs?: number; intervalMs?: number; onTick?: () => Promise<void> } = {},
) {
  let last = after && after > 0 ? after : await latestEventId();
  const until = Date.now() + maxMs;
  let lastTick = 0;
  write("retry: 2000\n\n");
  while (!signal.aborted && Date.now() < until) {
    if (onTick && Date.now() - lastTick > 25_000) { lastTick = Date.now(); await onTick().catch(() => {}); }
    try {
      for (const e of await eventsSince(topics, last)) {
        last = e.id;
        write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`);
      }
    } catch (e) { console.warn("[parley] event poll failed:", (e as Error).message); }
    await new Promise<void>((r) => { const t = setTimeout(r, intervalMs); signal.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); });
  }
}
