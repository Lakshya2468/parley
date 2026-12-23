// Database client. Uses Postgres (Supabase) when DATABASE_URL is set, otherwise an
// embedded PGlite database under ./data for local development, so `npm run dev` needs no setup.
import { env } from "../env";
import "server-only";
import path from "node:path";
import fs from "node:fs";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;

type Holder = { db?: DB; ready?: Promise<void>; kind?: "postgres" | "pglite"; close?: () => Promise<void> };
const g = globalThis as unknown as { __beyondDb?: Holder };
const holder: Holder = (g.__beyondDb ||= {});

const MIGRATIONS = path.join(process.cwd(), "drizzle");
export const dataDir = () => env("DATA_DIR") || path.join(process.cwd(), "data");

async function connect(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    // prepare:false keeps us compatible with Supabase's transaction pooler (port 6543).
    const client = postgres(url, { prepare: false, max: Number(process.env.DB_POOL_MAX || 5), idle_timeout: 20, connect_timeout: 15 });
    holder.db = drizzle(client, { schema, casing: "snake_case" });
    holder.kind = "postgres";
    holder.close = () => client.end();
    // Production runs migrations at build time (npm run db:migrate). Opt in to doing it at boot.
    if (process.env.NODE_ENV !== "production" || env("AUTO_MIGRATE") === "1") {
      const { migrate } = await import("drizzle-orm/postgres-js/migrator");
      await migrate(holder.db, { migrationsFolder: MIGRATIONS });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = path.join(dataDir(), "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema, casing: "snake_case" });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  holder.db = db as unknown as DB;
  holder.kind = "pglite";
  holder.close = () => client.close();
}

/** Resolves once the database is connected and migrated. */
export async function getDb(): Promise<DB> {
  if (!holder.ready) holder.ready = connect().catch((e) => { holder.ready = undefined; throw e; });
  await holder.ready;
  return holder.db!;
}

export const dbKind = () => holder.kind;
export { schema };

/** Synchronous accessor for code that runs after getDb() has resolved (every request does that first). */
export function db(): DB {
  if (!holder.db) throw new Error("Database not ready: await getDb() first");
  return holder.db;
}
