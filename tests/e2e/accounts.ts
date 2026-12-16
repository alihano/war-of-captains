import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";

/** The e2e stack's admin: an account derived from this text, so it holds nothing and is on no allowlist but the test server's. */
export const E2E_ADMIN = Keypair.fromRawEd25519Seed(createHash("sha256").update("war-of-captains e2e admin").digest()).publicKey();
export const E2E_PORT = 3100;
export const E2E_DB_PORT = 5435;
export const E2E_DB_NAME = "war_of_captains_e2e";
