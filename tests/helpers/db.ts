import { randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { getDb } from "@/lib/db/prisma";

/** Wipes all tables (TRUNCATE bypasses the audit table's row-level append-only trigger). */
export async function resetDb() {
  await getDb().$executeRawUnsafe(
    'TRUNCATE TABLE "auth_nonces", "audit", "sessions", "clan_members", "clans", "game_profiles", "game_deposits", "game_withdrawals", "game_islands", "users" RESTART IDENTITY CASCADE',
  );
}

/** A fresh Stellar account address (G…). */
export const testAccount = () => Keypair.random().publicKey();

let nameCounter = 0;

export async function createUser(overrides: Partial<{ walletAddress: string; name: string; isBanned: boolean; isDemo: boolean }> = {}) {
  return getDb().user.create({
    data: {
      id: randomUUID(),
      walletAddress: overrides.walletAddress ?? testAccount(),
      name: overrides.name ?? `Captain ${++nameCounter}`,
      isBanned: overrides.isBanned ?? false,
      isDemo: overrides.isDemo ?? false,
    },
  });
}
