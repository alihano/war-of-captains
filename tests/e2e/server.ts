/**
 * E2E stack, started by Playwright's webServer:
 *   1. a dedicated embedded PostgreSQL (port 5435, database recreated each run) + `prisma migrate deploy`
 *   2. the PRODUCTION build (`next start`, port 3100) on Stellar Testnet's contract ids, with no treasury key (so no
 *      transaction can ever be signed). Tests sign in through the database (fixtures.ts); the sign-in handshake itself
 *      is covered by tests/integration/auth-stellar.test.ts.
 * Run `npm run build` first (npm run test:e2e does this).
 */
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
// @ts-expect-error — plain .mjs helper
import { connectionString, ensureDatabase, startEmbeddedPostgres } from "../../scripts/lib/embedded-db.mjs";
import { E2E_ADMIN, E2E_DB_NAME, E2E_DB_PORT, E2E_PORT } from "./accounts";

const root = path.resolve(import.meta.dirname, "../..");

async function main() {
  const pg = await startEmbeddedPostgres({ name: "e2e", port: E2E_DB_PORT });
  await ensureDatabase(pg, E2E_DB_NAME, { recreate: true });
  const databaseUrl = connectionString(E2E_DB_PORT, E2E_DB_NAME) as string;
  execFileSync(process.execPath, [path.join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "production",
    APP_ENV: "test",
    APP_URL: `http://localhost:${E2E_PORT}`,
    DATABASE_URL: databaseUrl,
    SESSION_SECRET: "e2e-session-secret-0123456789-abcdefghijklmnopqrstuvwxyz",
    STELLAR_NETWORK: "testnet",
    STELLAR_GOLD_CONTRACT: "CAXV7O4ZSPPYSMM3SOS2AA5YGRQELK4JILGOMJT2R4FTVHOVWWZYK4V5",
    STELLAR_WEB_AUTH_CONTRACT: "CBB3OF2GY52KOUM54WRLB2FHOEHTKXCM37RRYSTCH56N3L57TP5I26AP",
    STELLAR_TREASURY_ADDRESS: "GDPL37BXWASPGBCU72S7ZMUW55VOT7RK6CNL772J4EHMP2JROHTJSWJC",
    STELLAR_TREASURY_SECRET: "",
    ADMIN_WALLET_ADDRESSES: E2E_ADMIN,
    PROJECT_X_URL: "https://x.com/example",
    TRUST_PROXY: "false",
    SIGNUPS_PAUSED: "false",
  };

  const next = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(E2E_PORT)], {
    cwd: root,
    env,
    stdio: "inherit",
  });

  const shutdown = async () => {
    next.kill();
    await pg.stop().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  next.on("exit", (code) => {
    console.log(`[e2e] next exited with ${code}`);
    void shutdown();
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
