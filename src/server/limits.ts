// Rate limiting and webhook de-duplication, stored in Postgres so they hold across instances.
import { lt, sql } from "drizzle-orm";
import { db, T } from "./repo";

/** Fixed-window limiter. Returns true when the call is allowed. Fails open if the database hiccups. */
export async function rateLimit(key: string, limit: number, windowMs = 60_000) {
  const t = Date.now();
  try {
    const [r] = await db().insert(T.rateLimits).values({ key, count: 1, resetAt: t + windowMs })
      .onConflictDoUpdate({
        target: T.rateLimits.key,
        set: {
          count: sql`case when ${T.rateLimits.resetAt} < ${t} then 1 else ${T.rateLimits.count} + 1 end`,
          resetAt: sql`case when ${T.rateLimits.resetAt} < ${t} then ${t + windowMs} else ${T.rateLimits.resetAt} end`,
        },
      }).returning({ count: T.rateLimits.count });
    return r.count <= limit;
  } catch (e) {
    console.warn("[beyond] rate limiter unavailable:", (e as Error).message);
    return true;
  }
}

/** Clears a limiter key early, e.g. to release a claim once the guarded work has finished. */
export async function releaseLimit(key: string) {
  await db().delete(T.rateLimits).where(sql`${T.rateLimits.key} = ${key}`).catch(() => {});
}

/** True the first time a key is seen (platforms retry webhooks on slow responses). */
export async function firstTime(key: string) {
  const r = await db().insert(T.dedupe).values({ key }).onConflictDoNothing().returning({ key: T.dedupe.key });
  return r.length > 0;
}

/** Undo firstTime, so a retry of something that failed isn't mistaken for a duplicate. */
export async function forget(key: string) {
  await db().delete(T.dedupe).where(sql`${T.dedupe.key} = ${key}`).catch(() => {});
}

export async function pruneLimits() {
  await db().delete(T.rateLimits).where(lt(T.rateLimits.resetAt, Date.now() - 60_000));
  await db().delete(T.dedupe).where(lt(T.dedupe.at, new Date(Date.now() - 24 * 3600_000).toISOString()));
}
