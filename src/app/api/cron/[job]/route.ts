// Scheduled jobs (Vercel Cron calls these with `Authorization: Bearer $CRON_SECRET`).
import { getDb } from "@/server/db";
import { runJob, JOBS } from "@/server/jobs";
import { safeEqual } from "@/server/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request, { params }: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "Set CRON_SECRET to enable scheduled jobs." }, { status: 503 });
  if (!safeEqual(req.headers.get("authorization") || "", `Bearer ${secret}`)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { job } = await params;
  if (!JOBS[job]) return Response.json({ error: "Unknown job" }, { status: 404 });
  await getDb();
  try {
    return Response.json({ job, result: await runJob(job) });
  } catch (e) {
    console.error(`[parley] cron ${job} failed:`, e);
    return Response.json({ error: "Job failed" }, { status: 500 });
  }
}
