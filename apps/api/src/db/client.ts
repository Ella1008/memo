import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import pg from "pg";
import type { Env } from "../env.ts";
import * as schema from "./schema.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export async function openDb(env: Env): Promise<{ db: Db; kind: "postgres" | "pglite"; close: () => Promise<void> }> {
  const migrationsFolder = env.MIGRATIONS_DIR;
  if (env.DATABASE_URL && env.DATABASE_URL !== "memory") {
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });
    const db = drizzlePg(pool, { schema });
    await migratePg(db, { migrationsFolder });
    return { db, kind: "postgres", close: () => pool.end() };
  }
  let dir: string | undefined;
  if (env.DATABASE_URL !== "memory") {
    dir = `${env.DATA_DIR}/pg`;
    mkdirSync(env.DATA_DIR, { recursive: true });
  }
  const client = await PGlite.create(dir);
  const db = drizzleLite(client, { schema });
  await migrateLite(db, { migrationsFolder });
  return { db, kind: "pglite", close: () => client.close() };
}
