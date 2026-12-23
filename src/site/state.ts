// Who is looking at the site (server only): drives the primary action and the header.
import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { getDb } from "@/server/db";
import { sessionFromRequest } from "@/server/auth";
import { countUsers } from "@/server/repo";
import { publicBase } from "@/server/util";
import type { SiteState } from "./types";

export const siteState = cache(async (): Promise<SiteState> => {
  // Read the request first: during a build this bails out of static rendering before touching the database.
  const h = await headers();
  try {
    await getDb();
    const s = await sessionFromRequest(new Request("http://local/", { headers: { cookie: h.get("cookie") || "" } }));
    if (s) return { user: { id: s.user.id, name: s.user.name, email: s.user.email }, needsSetup: false };
    return { user: null, needsSetup: (await countUsers()) === 0 };
  } catch (e) {
    unstable_rethrow(e); // Next's own control-flow errors must pass through.
    console.error("[beyond] site state unavailable:", (e as Error).message);
    return { user: null, needsSetup: false };
  }
});

/** The public address used in code samples and canonical URLs. */
export async function siteBase() {
  if (process.env.PUBLIC_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL) return publicBase();
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:4321";
  const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
