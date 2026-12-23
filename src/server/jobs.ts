// Background jobs: email polling, data retention, scheduled audits, knowledge refresh, housekeeping.
// On Vercel these run from cron routes (vercel.json); on a long-running server, from instrumentation.ts.
import { and, eq, inArray, lt, isNotNull, ne } from "drizzle-orm";
import { db, T, getAgent } from "./repo";
import * as AI from "./ai";
import { pollAll } from "./channels/email";
import { audit as runAudit } from "./backstage";
import { refreshSource } from "./knowledge";
import { sweep } from "./promises";
import { pruneEvents } from "./realtime";
import { pruneLimits, rateLimit } from "./limits";
import { errMsg } from "./util";

const HOUR = 3600_000;

export async function emailPoll() {
  await pollAll();
  return { ok: true };
}

/** Delete conversations older than each workspace's retention setting. */
export async function retention() {
  let removed = 0;
  for (const ws of await db().select({ id: T.workspaces.id, name: T.workspaces.name, privacy: T.workspaces.privacy }).from(T.workspaces)) {
    const days = Number(ws.privacy?.retentionDays || 0);
    if (!(days > 0)) continue;
    const cutoff = new Date(Date.now() - days * 864e5).toISOString();
    const r = await db().delete(T.conversations).where(and(eq(T.conversations.workspaceId, ws.id), lt(T.conversations.updatedAt, cutoff))).returning({ id: T.conversations.id });
    if (r.length) console.log(`[beyond] retention: removed ${r.length} conversations in ${ws.name}`);
    removed += r.length;
  }
  return { removed };
}

/** Daily knowledge-gap audits (only when an AI provider is configured). */
export async function audits() {
  if (!AI.status(null).live) return { skipped: "no AI provider" };
  let made = 0;
  const all = await db().select().from(T.workspaces).where(ne(T.workspaces.auditsEnabled, false));
  for (const ws of all) {
    if (ws.lastAuditAt && Date.now() - new Date(ws.lastAuditAt).getTime() < 24 * HOUR) continue;
    made += await runAudit(ws).catch((e) => { console.warn("[beyond] audit:", errMsg(e)); return 0; });
  }
  return { suggestions: made };
}

/** Re-fetch URL and crawl sources whose refresh schedule is due. */
export async function refresh({ max = 10 } = {}) {
  const due = await db().select().from(T.sources).where(and(inArray(T.sources.type, ["url", "crawl"]), isNotNull(T.sources.refresh), ne(T.sources.refresh, "never")));
  let done = 0;
  for (const s of due) {
    if (done >= max) break;
    const every = s.refresh === "daily" ? 24 * HOUR : 7 * 24 * HOUR;
    if (s.refreshedAt && Date.now() - new Date(s.refreshedAt).getTime() < every) continue;
    const agent = await getAgent(s.agentId);
    if (!agent) continue;
    done++;
    await refreshSource(agent, s).catch(async (e) => {
      await db().update(T.sources).set({ refreshError: errMsg(e), refreshedAt: new Date().toISOString() }).where(eq(T.sources.id, s.id));
    });
  }
  return { refreshed: done };
}

/** Remind owners of promises coming due and follow up on the ones that were missed. */
export const promises = () => sweep();

export async function housekeeping() {
  await pruneEvents(2 * HOUR);
  await pruneLimits();
  await db().delete(T.authTokens).where(lt(T.authTokens.expiresAt, new Date().toISOString()));
  await db().delete(T.sessions).where(lt(T.sessions.expiresAt, new Date().toISOString()));
  await db().delete(T.jobs).where(lt(T.jobs.updatedAt, new Date(Date.now() - 24 * HOUR).toISOString()));
  return { ok: true };
}

export async function hourly() {
  const out: Record<string, unknown> = {};
  for (const [name, fn] of Object.entries({ retention, audits, refresh, housekeeping })) {
    try { out[name] = await fn(); }
    catch (e) { out[name] = { error: errMsg(e) }; console.warn(`[beyond] job ${name}:`, errMsg(e)); }
  }
  return out;
}

export const JOBS: Record<string, () => Promise<unknown>> = { "email-poll": emailPoll, promises, hourly };

/** Run a job unless another instance ran it within `lockMs`. */
export async function runJob(name: string, lockMs = 50_000) {
  const fn = JOBS[name];
  if (!fn) return null;
  if (!(await rateLimit(`job:${name}`, 1, lockMs))) return { skipped: "already running" };
  return fn();
}
