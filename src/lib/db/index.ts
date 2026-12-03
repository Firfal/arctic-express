/**
 * SQLite access (issue #11). Server-only.
 *
 *   import { getDb } from "@/lib/db";
 *   const row = getDb().prepare("SELECT … WHERE id = ?").get(id);
 *
 * better-sqlite3 is synchronous: no await. Use `db.transaction(() => { … })()`
 * when several statements must succeed or fail together. Each feature writes
 * its own queries in its own folder; the schema is in ./migrations.ts.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { migrate } from "./migrations";

export type Db = Database.Database;

/** Open (and migrate) a database. Tests use `openDb(":memory:")`. */
export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // Makes BEFORE DELETE triggers fire for the row that INSERT OR REPLACE removes,
  // so a REPLACE cannot swap a final deal. Per connection, like foreign_keys.
  db.pragma("recursive_triggers = ON");
  migrate(db);
  return db;
}

export function databasePath(): string {
  // The ignore comment stops the bundler from tracing the whole project for a runtime path.
  return resolve(/* turbopackIgnore: true */ process.env.DATABASE_PATH || "data/arctic-express.db");
}

// One connection per process, kept across hot reloads in `next dev`.
const globalForDb = globalThis as unknown as { __arcticDb?: Db };

export function getDb(): Db {
  globalForDb.__arcticDb ??= openDb(databasePath());
  return globalForDb.__arcticDb;
}

/** `newId("neg")` -> `neg_3f9c…`. Random, carries no meaning. */
export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

/** The server's clock, UTC ISO 8601. The only way to produce a timestamp. */
export function nowIso(): string {
  return new Date().toISOString();
}
