// Apply database migrations (drizzle/*.sql). Runs before `next build` on Vercel (npm run vercel-build).
// Uses DATABASE_URL (Supabase: use the direct or session-pooler connection string for migrations).
import { env } from "../src/server/env";
import path from "node:path";
import fs from "node:fs";

const MIGRATIONS = path.join(process.cwd(), "drizzle");

async function main() {
  const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const client = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
    try {
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
      console.log("[beyond] Postgres migrations applied.");
    } finally {
      await client.end();
    }
    return;
  }
  if (process.env.VERCEL) {
    console.error("[beyond] DATABASE_URL is not set. Add your Supabase connection string in the Vercel project settings.");
    process.exit(1);
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = path.join(env("DATA_DIR") || path.join(process.cwd(), "data"), "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  try {
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
    console.log(`[beyond] Local database ready at ${dir}.`);
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error("[beyond] Migration failed:", e?.message || e);
  process.exit(1);
});
