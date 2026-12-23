// Only an agent's allowed domains may embed its chat widget (enforced by the browser via CSP frame-ancestors).
import { NextResponse, type NextRequest } from "next/server";

const cache = new Map<string, { at: number; value: string }>();
const TTL = 30_000;

async function frameAncestors(agentId: string) {
  const hit = cache.get(agentId);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  let value = "*";
  try {
    const { getDb } = await import("./server/db");
    const { getAgent } = await import("./server/repo");
    await getDb();
    const a = await getAgent(agentId);
    const domains = (a?.security?.allowedDomains || []).filter((d) => /^[a-z0-9.-]+(:\d+)?$/i.test(d));
    if (domains.length) value = ["'self'", ...domains.flatMap((d) => [`https://${d}`, `https://*.${d}`, `http://${d}`])].join(" ");
  } catch (e) {
    console.warn("[beyond] widget CSP lookup failed:", (e as Error).message);
  }
  cache.set(agentId, { at: Date.now(), value });
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return value;
}

export async function proxy(req: NextRequest) {
  const id = req.nextUrl.pathname.split("/")[2] || "";
  const res = NextResponse.next();
  if (/^agt_[a-f0-9]+$/.test(id)) res.headers.set("Content-Security-Policy", `frame-ancestors ${await frameAncestors(id)}`);
  return res;
}

export const config = { matcher: ["/widget/:id"] };
