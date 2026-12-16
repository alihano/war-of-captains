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
  STELLAR_GOLD_CONTRACT: "CAXV7O4ZSPPYSMM3SOS2AA5YGRQELK4JILGOMJT2R4FTVHOVWWZYK4V5",
  STELLAR_WEB_AUTH_CONTRACT: "CBB3OF2GY52KOUM54WRLB2FHOEHTKXCM37RRYSTCH56N3L57TP5I26AP",
  STELLAR_TREASURY_ADDRESS: "GDPL37BXWASPGBCU72S7ZMUW55VOT7RK6CNL772J4EHMP2JROHTJSWJC",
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
