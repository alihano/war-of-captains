#!/usr/bin/env node
// Starts a local PostgreSQL 17 for development (no Docker needed) and keeps it running.
// Usage: npm run db:dev   (Ctrl+C to stop)
import { connectionString, ensureDatabase, startEmbeddedPostgres } from "./lib/embedded-db.mjs";

const port = Number(process.env.DEV_DB_PORT ?? 5433);
const database = "war_of_captains";

const pg = await startEmbeddedPostgres({ name: "dev", port, quiet: !process.argv.includes("--verbose") });
await ensureDatabase(pg, database);

console.log("Local PostgreSQL is running.");
console.log(`DATABASE_URL="${connectionString(port, database)}"`);
console.log("Apply migrations with: npm run db:deploy   (Ctrl+C here stops the database)");

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log("\nStopping PostgreSQL...");
  await pg.stop();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
setInterval(() => {}, 1 << 30);
