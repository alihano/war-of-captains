import { afterAll, beforeEach, inject } from "vitest";

// Baseline test environment. Individual tests may override process.env and call
// resetConfigForTests() to exercise other configurations.
export const TEST_ENV = {
  NODE_ENV: "test",
  APP_ENV: "test",
  APP_URL: "http://localhost:3000",
  SESSION_SECRET: "test-session-secret-0123456789-abcdefghijklmnopqrstuvwxyz",
  DATABASE_URL: inject("databaseUrl"),
  DATABASE_POOL_MAX: "8",
  TRUST_PROXY: "true",
  STELLAR_NETWORK: "testnet",
  STELLAR_RPC_URL: "http://127.0.0.1:9/rpc",
  STELLAR_GOLD_CONTRACT: "CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK",
  STELLAR_WEB_AUTH_CONTRACT: "CBSEF6TLSEN4BSPEXAMKNEEKU3AOBETQJC4ZDOEBRJLLNCGWNJUGQNK3",
  STELLAR_TREASURY_ADDRESS: "GC2CAHAXY3AN2XP74W3DQTJYWOBK2ICH6LTWVVXZG7XQDMNPHRJVQVCP",
} as const;

const original = { ...process.env };

function applyBaseline() {
  for (const key of Object.keys(process.env)) {
    if (!(key in original)) delete process.env[key];
  }
  // Strip any developer .env values that could leak into tests.
  for (const key of [
    "STELLAR_TREASURY_SECRET",
    "WITHDRAW_LIMITS",
    "ADMIN_WALLET_ADDRESSES",
    "SIGNUPS_PAUSED",
  ]) {
    delete process.env[key];
  }
  Object.assign(process.env, TEST_ENV);
}

applyBaseline();

beforeEach(async () => {
  applyBaseline();
  const { resetConfigForTests } = await import("@/lib/env");
  resetConfigForTests();
  const { resetRateLimitsForTests } = await import("@/lib/security/rate-limit");
  resetRateLimitsForTests();
});

afterAll(async () => {
  const { disconnectDb } = await import("@/lib/db/prisma");
  await disconnectDb();
});
