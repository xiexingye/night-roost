import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import * as schema from "./schema";

const dataPath = resolve(process.env.DATABASE_PATH || "data/night-roost.sqlite");
mkdirSync(dirname(dataPath), { recursive: true, mode: 0o700 });
const sqlite = new DatabaseSync(dataPath, { timeout: 5000 });
sqlite.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY);");

const migrations = resolve(import.meta.dirname, "../drizzle");
const applied = sqlite.prepare("SELECT 1 FROM schema_migrations WHERE name = ?");
const record = sqlite.prepare("INSERT INTO schema_migrations (name) VALUES (?)");
sqlite.exec("BEGIN IMMEDIATE");
try {
  for (const name of readdirSync(migrations).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) {
    if (applied.get(name)) continue;
    sqlite.exec(readFileSync(join(migrations, name), "utf8"));
    record.run(name);
  }
  sqlite.exec("COMMIT");
} catch (error) {
  sqlite.exec("ROLLBACK");
  throw error;
}

const db = drizzle(async (query, params, method) => {
  const statement = sqlite.prepare(query);
  if (method === "run") {
    statement.run(...params);
    return { rows: [] };
  }
  statement.setReturnArrays(true);
  return { rows: method === "get" ? statement.get(...params) as unknown[] : statement.all(...params) };
}, { schema });

export function getDb() {
  return db;
}
