#!/usr/bin/env node
// One command to see War of Captains running locally against Stellar Testnet:
//
//   npm install && npm run demo
//
// 1. On first run, writes .env: a random SESSION_SECRET, and a private copy of the game's contracts on Stellar
//    Testnet deployed from the WASM already on chain, owned by a throwaway Friendbot-funded key that is also the
//    treasury. So the faucet and withdrawals work too, with no Rust, no Stellar CLI and none of our keys.
//    `npm run demo -- --shared` uses the project's shared contracts instead (faucet and withdrawals closed).
// 2. Starts a local PostgreSQL (embedded, no Docker) unless .env points at another database.
// 3. Applies the database migrations.
// 4. Starts the game on APP_URL (http://localhost:3000 by default).
//
// Ctrl+C stops everything. An existing .env is used as it is.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { connectionString, DB_PASSWORD, DB_USER, ensureDatabase, startEmbeddedPostgres } from "./lib/embedded-db.mjs";
import { deployTestnetCopy } from "./lib/testnet-deploy.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env");

/** The public values of the live testnet deployment (see README → "On Stellar"). */
const TESTNET = {
  STELLAR_NETWORK: "testnet",
  STELLAR_GOLD_CONTRACT: "CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK",
  STELLAR_WEB_AUTH_CONTRACT: "CBSEF6TLSEN4BSPEXAMKNEEKU3AOBETQJC4ZDOEBRJLLNCGWNJUGQNK3",
  STELLAR_TREASURY_ADDRESS: "GC2CAHAXY3AN2XP74W3DQTJYWOBK2ICH6LTWVVXZG7XQDMNPHRJVQVCP",
};

function log(msg) {
  console.log(`\x1b[36m[demo]\x1b[0m ${msg}`);
}

// ---------------------------------------------------------------- 1. .env
if (!fs.existsSync(envPath)) {
  let stellarLines;
  if (process.argv.includes("--shared")) {
    stellarLines = Object.entries(TESTNET).map(([k, v]) => `${k}=${v}`);
    log("Using the project's shared testnet contracts (no treasury key: the faucet and withdrawals stay closed).");
  } else {
    try {
      const own = await deployTestnetCopy(log);
      stellarLines = [
        "STELLAR_NETWORK=testnet",
        `STELLAR_GOLD_CONTRACT=${own.gold}`,
        `STELLAR_WEB_AUTH_CONTRACT=${own.webAuth}`,
        `STELLAR_TREASURY_ADDRESS=${own.treasury}`,
        "# A throwaway TESTNET key made by `npm run demo`: it owns and mints this copy of Gold. Never use it on mainnet.",
        `STELLAR_TREASURY_SECRET=${own.secret}`,
      ];
      log(`Your own testnet copy: Gold ${own.gold}, sign-in ${own.webAuth}, treasury ${own.treasury}.`);
      for (const [what, hash] of Object.entries(own.txs)) log(`  ${what}: https://stellar.expert/explorer/testnet/tx/${hash}`);
    } catch (err) {
      stellarLines = Object.entries(TESTNET).map(([k, v]) => `${k}=${v}`);
      log(`Could not deploy a testnet copy (${err instanceof Error ? err.message : err}).`);
      log("Falling back to the shared contracts: the game runs, but the faucet and withdrawals stay closed.");
    }
  }
  const lines = [
    "# Written by `npm run demo` for a local look at the game on Stellar Testnet. Keep this file out of git.",
    "APP_URL=http://localhost:3000",
    "APP_ENV=development",
    `SESSION_SECRET=${randomBytes(36).toString("base64url")}`,
    ...stellarLines,
    "",
  ];
  fs.writeFileSync(envPath, lines.join("\n"), { mode: 0o600 });
  log("Wrote .env.");
}
const fileEnv = dotenv.parse(fs.readFileSync(envPath));
const env = { ...TESTNET, ...fileEnv, ...process.env };
for (const [k, v] of Object.entries(env)) if (v === "") delete env[k];
env.APP_URL ??= "http://localhost:3000";
env.APP_ENV ??= "development";
if (!env.SESSION_SECRET) {
  console.error("SESSION_SECRET is empty in .env. Delete .env and run `npm run demo` again to have one generated.");
  process.exit(1);
}

// ---------------------------------------------------------------- 2. database
let pg;
const local = env.DATABASE_URL ? new URL(env.DATABASE_URL) : null;
const useEmbedded =
  !local ||
  (["127.0.0.1", "localhost"].includes(local.hostname) && decodeURIComponent(local.username) === DB_USER && decodeURIComponent(local.password) === DB_PASSWORD);
if (useEmbedded) {
  const port = Number(local?.port || env.DEV_DB_PORT || 5433);
  const database = local ? local.pathname.slice(1) || "war_of_captains" : "war_of_captains";
  log(`Starting local PostgreSQL on port ${port}…`);
  pg = await startEmbeddedPostgres({ name: "dev", port });
  await ensureDatabase(pg, database);
  env.DATABASE_URL = connectionString(port, database);
} else {
  log(`Using the database in .env (${local.hostname}).`);
}

const children = new Set();
let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
  if (pg) {
    log("Stopping PostgreSQL…");
    await pg.stop().catch(() => {});
  }
  process.exit(code);
}
process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));

function run(script, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, script), ...args], { cwd: root, env, stdio: "inherit" });
    children.add(child);
    child.on("exit", (code) => {
      children.delete(child);
      resolve(code ?? 1);
    });
  });
}

// ---------------------------------------------------------------- 3. migrations
log("Applying database migrations…");
if ((await run("node_modules/prisma/build/index.js", ["migrate", "deploy"])) !== 0) {
  console.error("Migrations failed.");
  await shutdown(1);
}

// ---------------------------------------------------------------- 4. the game
const appUrl = new URL(env.APP_URL);
const port = appUrl.port || (appUrl.protocol === "https:" ? "443" : "80");
log(`Network: Stellar ${env.STELLAR_NETWORK}. Gold token ${env.STELLAR_GOLD_CONTRACT}`);
if (!env.STELLAR_TREASURY_SECRET) log("No STELLAR_TREASURY_SECRET: the test-Gold faucet and withdrawals stay closed.");
log(`Starting the game at ${appUrl.origin} (open it in the browser; Ctrl+C stops everything)…`);
const code = await run("node_modules/next/dist/bin/next", ["dev", "-p", port]);
await shutdown(code);
