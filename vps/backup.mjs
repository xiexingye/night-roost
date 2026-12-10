import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";

const destination = process.argv[2];
const database = resolve(process.env.DATABASE_PATH || "data/night-roost.sqlite");
if (!destination || existsSync(destination) || !existsSync(database)) {
  throw new Error("Provide a new backup file path and ensure the database exists.");
}
process.umask(0o077);
const sqlite = new DatabaseSync(database, { readOnly: true, timeout: 5000 });
try {
  await backup(sqlite, resolve(destination));
  console.log("SQLite backup completed.");
} finally {
  sqlite.close();
}
