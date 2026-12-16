import { execFileSync } from "node:child_process";
import path from "node:path";
import type { TestProject } from "vitest/node";
// @ts-expect-error — plain .mjs helper shared with scripts/dev-db.mjs
import { connectionString, ensureDatabase, startEmbeddedPostgres } from "../../scripts/lib/embedded-db.mjs";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/**
 * Integration tests run against a REAL PostgreSQL (no in-memory fakes):
 *  - TEST_DATABASE_URL if provided (e.g. a Docker postgres on the VPS / CI), otherwise
 *  - a local embedded PostgreSQL cluster on port 5434 with a freshly recreated database.
 * Migrations are applied with `prisma migrate deploy`, exactly like production.
 */
export default async function setup(project: TestProject) {
  let databaseUrl = process.env.TEST_DATABASE_URL;
  let stop: (() => Promise<void>) | undefined;

  if (!databaseUrl) {
    const port = Number(process.env.TEST_DB_PORT ?? 5434);
    const pg = await startEmbeddedPostgres({ name: "test", port });
    await ensureDatabase(pg, "war_of_captains_test", { recreate: true });
    databaseUrl = connectionString(port, "war_of_captains_test") as string;
    stop = () => pg.stop();
  }

  const prismaCli = path.resolve(import.meta.dirname, "../../node_modules/prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  project.provide("databaseUrl", databaseUrl);
  return async () => {
    await stop?.();
  };
}
