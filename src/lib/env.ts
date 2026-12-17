import "server-only";
import { z } from "zod";

/**
 * Server configuration, validated once (lazily, so `next build` does not need secrets).
 *
 * Safety rules enforced here:
 *  - Production requires an https APP_URL and a strong SESSION_SECRET.
 *  - The Stellar network and contract ids come from STELLAR_* (scripts/deploy.sh writes them to .env.stellar).
 *    The treasury secret is optional: without it deposits still credit, but withdrawals and test Gold are off.
 */

const flag = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const contractId = z.string().regex(/^C[A-Z2-7]{55}$/, "must be a Stellar contract id (C…)");
const accountId = z.string().regex(/^G[A-Z2-7]{55}$/, "must be a Stellar account (G…)");

const rawSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_ENV: z.enum(["production", "development", "test"]).optional(),
  APP_URL: z.url(),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

  STELLAR_NETWORK: z.enum(["testnet", "mainnet"]).default("testnet"),
  STELLAR_RPC_URL: optionalString,
  STELLAR_GOLD_CONTRACT: contractId,
  STELLAR_WEB_AUTH_CONTRACT: contractId,
  STELLAR_TREASURY_ADDRESS: accountId,
  STELLAR_TREASURY_SECRET: optionalString,

  ADMIN_WALLET_ADDRESSES: optionalString,
  SIGNUPS_PAUSED: flag,
  PROJECT_X_URL: optionalString,
  LEADERBOARD_SIZE: z.coerce.number().int().min(3).max(100).default(25),
  CLIENT_IP_HEADER: z.string().default("x-forwarded-for"),
  TRUST_PROXY: flag,
});

export type AppEnv = "production" | "development" | "test";

export interface StellarConfig {
  network: "testnet" | "mainnet";
  rpcUrl: string;
  networkPassphrase: string;
  /** stellar.expert base for links. */
  explorer: string;
  friendbot: string | null;
  goldContract: string;
  webAuthContract: string;
  treasuryAddress: string;
  /** Server-only. Never sent to the browser. */
  treasurySecret?: string;
}

export interface AppConfig {
  appEnv: AppEnv;
  isProduction: boolean;
  /** True when demo features may be enabled (non-production env on localhost). */
  isLocalNonProd: boolean;
  appUrl: URL;
  appOrigin: string;
  /** The domain a sign-in is bound to (host[:port]). */
  authDomain: string;
  cookieSecure: boolean;
  sessionSecret: string;
  databaseUrl: string;
  databasePoolMax: number;
  stellar: StellarConfig;
  /** Passkey accounts: the game deploys them and pays their fees, so it needs its treasury key (testnet only). */
  passkeys: boolean;
  adminWallets: Set<string>;
  signupsPaused: boolean;
  projectXUrl?: string;
  leaderboardSize: number;
  clientIpHeader: string;
  trustProxy: boolean;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const NETWORKS = {
  testnet: {
    rpcUrl: "https://soroban-testnet.stellar.org",
    networkPassphrase: "Test SDF Network ; September 2015",
    explorer: "https://stellar.expert/explorer/testnet",
    friendbot: "https://friendbot.stellar.org",
  },
  mainnet: {
    rpcUrl: "https://mainnet.sorobanrpc.com",
    networkPassphrase: "Public Global Stellar Network ; September 2015",
    explorer: "https://stellar.expert/explorer/public",
    friendbot: null,
  },
} as const;

export class ConfigError extends Error {}

function parseAdminWallets(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  for (const part of raw.split(",")) {
    const addr = part.trim();
    if (!addr) continue;
    if (!/^[GC][A-Z2-7]{55}$/.test(addr)) throw new ConfigError(`ADMIN_WALLET_ADDRESSES contains invalid address "${part}"`);
    set.add(addr);
  }
  return set;
}

export function buildConfig(source: Record<string, string | undefined>): AppConfig {
  const parsed = rawSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new ConfigError(`Invalid environment configuration: ${issues}`);
  }
  const e = parsed.data;
  const appEnv: AppEnv = e.APP_ENV ?? (e.NODE_ENV === "production" ? "production" : e.NODE_ENV === "test" ? "test" : "development");
  const appUrl = new URL(e.APP_URL);
  const isProduction = appEnv === "production";
  const isLocalHost = LOCAL_HOSTS.has(appUrl.hostname);
  const isLocalNonProd = !isProduction && isLocalHost;

  if (isProduction) {
    if (appUrl.protocol !== "https:" && !isLocalHost) {
      throw new ConfigError("APP_URL must use https in production");
    }
    if (/change[-_ ]?me|example|placeholder/i.test(e.SESSION_SECRET)) {
      throw new ConfigError("SESSION_SECRET still contains a placeholder value");
    }
  }
  if (e.STELLAR_TREASURY_SECRET && !/^S[A-Z2-7]{55}$/.test(e.STELLAR_TREASURY_SECRET)) {
    throw new ConfigError("STELLAR_TREASURY_SECRET must be a Stellar secret key (S…)");
  }

  const net = NETWORKS[e.STELLAR_NETWORK];
  return {
    appEnv,
    isProduction,
    isLocalNonProd,
    appUrl,
    appOrigin: appUrl.origin,
    authDomain: appUrl.host,
    cookieSecure: appUrl.protocol === "https:",
    sessionSecret: e.SESSION_SECRET,
    databaseUrl: e.DATABASE_URL,
    databasePoolMax: e.DATABASE_POOL_MAX,
    stellar: {
      network: e.STELLAR_NETWORK,
      rpcUrl: e.STELLAR_RPC_URL ?? net.rpcUrl,
      networkPassphrase: net.networkPassphrase,
      explorer: net.explorer,
      friendbot: net.friendbot,
      goldContract: e.STELLAR_GOLD_CONTRACT,
      webAuthContract: e.STELLAR_WEB_AUTH_CONTRACT,
      treasuryAddress: e.STELLAR_TREASURY_ADDRESS,
      treasurySecret: e.STELLAR_TREASURY_SECRET,
    },
    passkeys: e.STELLAR_NETWORK === "testnet" && Boolean(e.STELLAR_TREASURY_SECRET),
    adminWallets: parseAdminWallets(e.ADMIN_WALLET_ADDRESSES),
    signupsPaused: e.SIGNUPS_PAUSED,
    projectXUrl: e.PROJECT_X_URL,
    leaderboardSize: e.LEADERBOARD_SIZE,
    clientIpHeader: e.CLIENT_IP_HEADER.toLowerCase(),
    trustProxy: e.TRUST_PROXY,
  };
}

let cached: AppConfig | undefined;

export function getConfig(): AppConfig {
  cached ??= buildConfig(process.env);
  return cached;
}

/** Test hook: forget the cached config after mutating process.env. */
export function resetConfigForTests() {
  cached = undefined;
}
