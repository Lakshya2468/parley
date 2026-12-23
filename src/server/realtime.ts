// Live updates across serverless instances: writers append to the `events` table,
// SSE endpoints poll it. Presence comes from members.lastSeenAt heartbeats.
import { and, eq, gt, inArray, lt, sql, asc } from "drizzle-orm";
import { db, T } from "./repo";

export async function publish(topic: string, type: string, data: unknown) {
  try { await db().insert(T.events).values({ topic, type, data: data as any }); }
  catch (e) { console.warn("[beyond] realtime publish failed:", (e as Error).message); }
}
export const toWorkspace = (workspaceId: string, type: string, data: unknown) => publish(`ws:${workspaceId}`, type, data);
export const toConversation = (conversationId: string, type: string, data: unknown) => publish(`conv:${conversationId}`, type, data);

export async function latestEventId() {
  const [r] = await db().select({ id: sql<number>`coalesce(max(${T.events.id}), 0)` }).from(T.events);
  return Number(r.id);
}
type EventRow = typeof T.events.$inferSelect;
export async function eventsSince(topics: string[], after: number, limit = 200): Promise<EventRow[]> {
  return db().select().from(T.events).where(and(inArray(T.events.topic, topics), gt(T.events.id, after))).orderBy(asc(T.events.id)).limit(limit);
}

// One poll per server instance, shared by every open stream, however many dashboards and widgets are connected.
type Sub = { topics: Set<string>; from: number; push: (rows: EventRow[]) => void };
type Hub = { subs: Set<Sub>; running: boolean };
const g = globalThis as unknown as { __beyondHub?: Hub };
const hub = (g.__beyondHub ??= { subs: new Set(), running: false });
const LOOKBACK_MS = 15_000; // ids can become visible out of order when transactions overlap

async function runHub(intervalMs: number) {
  if (hub.running) return;
  hub.running = true;
  try {
    let failures = 0;
    while (hub.subs.size) {
      const topics = [...new Set([...hub.subs].flatMap((s) => [...s.topics]))];
      try {
        const rows: EventRow[] = [];
        const since = new Date(Date.now() - LOOKBACK_MS).toISOString();
        for (let i = 0; i < topics.length; i += 500) rows.push(...(await db().select().from(T.events).where(and(inArray(T.events.topic, topics.slice(i, i + 500)), gt(T.events.at, since))).orderBy(asc(T.events.id)).limit(2000)));
        if (rows.length) for (const s of hub.subs) s.push(rows.filter((r) => s.topics.has(r.topic)));
        failures = 0;
      } catch (e) { if (failures++ % 20 === 0) console.warn("[beyond] event poll failed:", (e as Error).message); }
      await new Promise((r) => setTimeout(r, intervalMs * Math.min(1 + failures, 10)));
    }
  } finally { hub.running = false; }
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
 * Stream events for `topics` into an SSE response from the shared poller above.
 * Each event carries its id, so a reconnecting EventSource resumes from Last-Event-ID.
 * The stream ends after `maxMs` (serverless time limits); EventSource reconnects on its own.
 */
export async function follow(
  topics: string[],
  write: (chunk: string) => void,
  signal: AbortSignal,
  { after, maxMs = 270_000, onTick }: { after?: number | null; maxMs?: number; onTick?: () => Promise<void> } = {},
) {
  const from = after && after > 0 ? after : await latestEventId();
  let top = from;
  const sent = new Set<number>();
  const push = (rows: EventRow[]) => {
    for (const e of rows) {
      if (e.id <= from || sent.has(e.id)) continue;
      sent.add(e.id);
      top = Math.max(top, e.id);
      if (sent.size > 4000) for (const id of sent) { sent.delete(id); if (sent.size <= 2000) break; }
      write(`id: ${top}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`);
    }
  };
  write("retry: 2000\n\n");
  if (signal.aborted) return;
  const sub: Sub = { topics: new Set(topics), from, push };
  hub.subs.add(sub);
  void runHub(1000);
  const tick = onTick && setInterval(() => void onTick().catch(() => {}), 25_000);
  try {
    if (onTick) await onTick().catch(() => {});
    if (after && after > 0) push(await eventsSince(topics, after).catch(() => [])); // what was missed while reconnecting
    await new Promise<void>((r) => { const t = setTimeout(r, maxMs); signal.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); if (signal.aborted) { clearTimeout(t); r(); } });
  } finally {
    hub.subs.delete(sub);
    if (tick) clearInterval(tick);
  }
}
