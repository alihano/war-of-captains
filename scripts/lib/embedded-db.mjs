// Local PostgreSQL for development and tests, using the real PostgreSQL server binaries
// shipped by `embedded-postgres`. Production uses the postgres container instead.
//
// Data directories live OUTSIDE the project folder (which may be synced by OneDrive/Dropbox,
// and sync clients corrupt live database files). Override with WOC_PGDATA_ROOT.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

export const DB_USER = "woc";
export const DB_PASSWORD = "woc_local";

export function dataRoot() {
  if (process.env.WOC_PGDATA_ROOT) return process.env.WOC_PGDATA_ROOT;
  if (process.platform === "win32" && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, "war-of-captains");
  }
  return path.join(os.homedir(), ".local", "share", "war-of-captains");
}

/**
 * Starts (initialising on first use) a persistent local cluster.
 * @param {{ name: string, port: number, quiet?: boolean }} opts
 */
export async function startEmbeddedPostgres({ name, port, quiet = true }) {
  const databaseDir = path.join(dataRoot(), `pgdata-${name}`);
  fs.mkdirSync(path.dirname(databaseDir), { recursive: true });
  const pg = new EmbeddedPostgres({
    databaseDir,
    port,
    user: DB_USER,
    password: DB_PASSWORD,
    authMethod: "scram-sha-256",
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: quiet ? () => {} : (m) => console.log(`[postgres] ${m}`),
    onError: (e) => console.error(`[postgres] ${e instanceof Error ? e.message : e}`),
  });
  if (!fs.existsSync(path.join(databaseDir, "PG_VERSION"))) {
    await pg.initialise();
  }
  await pg.start();
  return pg;
}

export function connectionString(port, database) {
  return `postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:${port}/${database}`;
}

/** Creates `database` if missing. With `recreate`, drops it first (tests). */
export async function ensureDatabase(pg, database, { recreate = false } = {}) {
  const client = pg.getPgClient();
  await client.connect();
  try {
    if (recreate) {
      await client.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        [database],
      );
      await client.query(`DROP DATABASE IF EXISTS "${database}"`);
    }
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    if (!rowCount) await client.query(`CREATE DATABASE "${database}"`);
  } finally {
    await client.end();
  }
}
