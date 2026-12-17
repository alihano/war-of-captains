/**
 * The stack of the live passkey tests (npm run test:passkey): the PRODUCTION build on port 3110 with its own database and
 * its own throwaway copy of the contracts on Stellar Testnet, so deposits and withdrawals are real but worth nothing.
 */
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
// @ts-expect-error — plain .mjs helper
import { connectionString, ensureDatabase, startEmbeddedPostgres } from "../../scripts/lib/embedded-db.mjs";
// @ts-expect-error — plain .mjs helper
import { deployTestnetCopy } from "../../scripts/lib/testnet-deploy.mjs";
import { DB_NAME, DB_PORT, PORT } from "./ports";

const root = path.resolve(import.meta.dirname, "../..");

async function main() {
  const [own, pg] = await Promise.all([deployTestnetCopy((m: string) => console.log(`[passkey] ${m}`)), startEmbeddedPostgres({ name: "passkey", port: DB_PORT })]);
  await ensureDatabase(pg, DB_NAME, { recreate: true });
  const databaseUrl = connectionString(DB_PORT, DB_NAME) as string;
  execFileSync(process.execPath, [path.join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  });
  const next = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_ENV: "test",
      APP_URL: `http://localhost:${PORT}`,
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "passkey-test-session-secret-0123456789-abcdefghijklmnop",
      STELLAR_NETWORK: "testnet",
      STELLAR_GOLD_CONTRACT: own.gold,
      STELLAR_WEB_AUTH_CONTRACT: own.webAuth,
      STELLAR_TREASURY_ADDRESS: own.treasury,
      STELLAR_TREASURY_SECRET: own.secret,
      ADMIN_WALLET_ADDRESSES: "",
      WITHDRAW_LIMITS: "",
      // each test is its own visitor (x-forwarded-for), as on the live site
      TRUST_PROXY: "true",
      SIGNUPS_PAUSED: "false",
    },
    stdio: "inherit",
  });
  const shutdown = async () => {
    next.kill();
    await pg.stop().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  next.on("exit", () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
