import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const sqlDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sql");

interface MigrationOptions {
  /** Inclui sql/local: migrações que só existem no servidor local (ex.: finanças). */
  includeLocal?: boolean;
}

async function listMigrations(includeLocal: boolean) {
  const dirs = includeLocal ? [sqlDir, path.join(sqlDir, "local")] : [sqlDir];
  const files: { name: string; fullPath: string }[] = [];
  for (const dir of dirs) {
    const entries = await readdir(dir).catch(() => [] as string[]);
    for (const name of entries) {
      if (name.endsWith(".sql")) files.push({ name, fullPath: path.join(dir, name) });
    }
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

export async function runMigrations(connectionString: string, options: MigrationOptions = {}) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
    );
    for (const file of await listMigrations(options.includeLocal ?? false)) {
      const done = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file.name]);
      if (done.rowCount) continue;
      await client.query("BEGIN");
      try {
        const sql = (await readFile(file.fullPath, "utf8")).replace(/^\uFEFF/, "");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file.name]);
        await client.query("COMMIT");
        console.log(`Migração aplicada: ${file.name}`);
      } catch (erro) {
        await client.query("ROLLBACK");
        throw erro;
      }
    }
  } finally {
    await client.end();
  }
}