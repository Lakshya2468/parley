// Run work after the response is sent. On Vercel `after()` keeps the function alive until it finishes
// (up to the route's maxDuration); elsewhere the promise simply runs in the background.
import { after } from "next/server";

export function background(task: Promise<unknown> | (() => Promise<unknown>), label = "background task") {
  const run = () => (typeof task === "function" ? task() : task).catch((e) => console.warn(`[beyond] ${label} failed:`, e?.message || e));
  try { after(run); }
  catch { void run(); }
}
