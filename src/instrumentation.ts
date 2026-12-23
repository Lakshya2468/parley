// On a long-running Node server (npm start, Docker, a VM) run scheduled jobs in-process.
// On Vercel the same jobs run from cron routes instead (vercel.json).
import { env } from "./server/env";
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL || env("DISABLE_JOBS") === "1") return;
  const { getDb } = await import("./server/db");
  const { runJob } = await import("./server/jobs");
  const AI = await import("./server/ai");
  const safe = (name: string) => () => getDb().then(() => runJob(name)).catch((e) => console.warn(`[beyond] job ${name}:`, e?.message || e));
  setInterval(safe("email-poll"), Math.max(15_000, Number(process.env.EMAIL_POLL_MS || 60_000))).unref?.();
  setInterval(safe("promises"), 60_000).unref?.();
  setInterval(safe("hourly"), 3600_000).unref?.();
  setTimeout(safe("hourly"), 30_000).unref?.();
  const s = AI.status(null);
  console.log(`  Answers → ${s.live ? `${s.provider === "gemini" ? "Gemini" : "Claude"} (${s.model})` : "demo mode: " + s.reason}`);
}
