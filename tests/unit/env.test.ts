import { describe, expect, it } from "vitest";
import { buildConfig, ConfigError } from "@/lib/env";

const base = {
  APP_URL: "https://example.com",
  APP_ENV: "production",
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://u:p@db:5432/war_of_captains",
  SESSION_SECRET: "q8vN3m1sK2pX7rT5yW9zB4cD6fG0hJ1kL3nM5pQ7",
  STELLAR_GOLD_CONTRACT: "CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK",
  STELLAR_WEB_AUTH_CONTRACT: "CBSEF6TLSEN4BSPEXAMKNEEKU3AOBETQJC4ZDOEBRJLLNCGWNJUGQNK3",
  STELLAR_TREASURY_ADDRESS: "GC2CAHAXY3AN2XP74W3DQTJYWOBK2ICH6LTWVVXZG7XQDMNPHRJVQVCP",
};

describe("environment configuration", () => {
  it("accepts a sane production config and derives the sign-in domain and the Stellar network", () => {
    const c = buildConfig(base);
    expect(c.isProduction).toBe(true);
    expect(c.authDomain).toBe("example.com");
    expect(c.appOrigin).toBe("https://example.com");
    expect(c.cookieSecure).toBe(true);
    expect(c.stellar).toMatchObject({
      network: "testnet",
      rpcUrl: "https://soroban-testnet.stellar.org",
      networkPassphrase: "Test SDF Network ; September 2015",
      goldContract: base.STELLAR_GOLD_CONTRACT,
      webAuthContract: base.STELLAR_WEB_AUTH_CONTRACT,
      treasuryAddress: base.STELLAR_TREASURY_ADDRESS,
      treasurySecret: undefined,
    });
    const main = buildConfig({ ...base, STELLAR_NETWORK: "mainnet" });
    expect(main.stellar.networkPassphrase).toBe("Public Global Stellar Network ; September 2015");
    expect(main.stellar.friendbot).toBeNull();
  });

  it("requires the contracts and the treasury, in Stellar's own formats", () => {
    for (const key of ["STELLAR_GOLD_CONTRACT", "STELLAR_WEB_AUTH_CONTRACT", "STELLAR_TREASURY_ADDRESS"] as const) {
      expect(() => buildConfig({ ...base, [key]: undefined })).toThrow(ConfigError);
    }
    expect(() => buildConfig({ ...base, STELLAR_GOLD_CONTRACT: base.STELLAR_TREASURY_ADDRESS })).toThrow(ConfigError);
    expect(() => buildConfig({ ...base, STELLAR_TREASURY_ADDRESS: base.STELLAR_GOLD_CONTRACT })).toThrow(ConfigError);
    expect(() => buildConfig({ ...base, STELLAR_TREASURY_SECRET: "not-a-secret" })).toThrow(ConfigError);
  });

  it("requires https and a non-placeholder secret in production", () => {
    expect(() => buildConfig({ ...base, APP_URL: "http://example.com" })).toThrow(ConfigError);
    expect(() => buildConfig({ ...base, SESSION_SECRET: "change-me-change-me-change-me-change-me" })).toThrow(ConfigError);
    expect(() => buildConfig({ ...base, SESSION_SECRET: "short" })).toThrow(ConfigError);
  });

  it("parses admin accounts strictly", () => {
    const c = buildConfig({ ...base, ADMIN_WALLET_ADDRESSES: `${base.STELLAR_TREASURY_ADDRESS}, ` });
    expect([...c.adminWallets]).toEqual([base.STELLAR_TREASURY_ADDRESS]);
    expect(() => buildConfig({ ...base, ADMIN_WALLET_ADDRESSES: "0xAbCdEf0123456789abcdef0123456789ABCDEF01" })).toThrow(ConfigError);
    expect(() => buildConfig({ ...base, ADMIN_WALLET_ADDRESSES: base.STELLAR_TREASURY_ADDRESS.toLowerCase() })).toThrow(ConfigError);
  });
});
