import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { Keypair } from "@stellar/stellar-sdk";
import pg from "pg";
// @ts-expect-error — plain .mjs helper
import { connectionString } from "../../scripts/lib/embedded-db.mjs";
import { E2E_DB_NAME, E2E_DB_PORT, E2E_PORT } from "./accounts";

/**
 * Signs a browser in as a Stellar account, the way a successful sign-in leaves it: a session row holding the proven
 * account, and its cookie. Passkeys and Varial can't run in an automated browser; the sign-in handshake is covered
 * by tests/integration/auth-stellar.test.ts.
 */
export async function signIn(page: Page, address = Keypair.random().publicKey()) {
  const token = randomBytes(32).toString("base64url");
  const client = new pg.Client({ connectionString: connectionString(E2E_DB_PORT, E2E_DB_NAME) as string });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO sessions (id, token_hash, wallet_address, wallet_verified_at, expires_at, created_at, last_seen_at)
       VALUES ($1, $2, $3, now(), now() + interval '1 hour', now(), now())`,
      [randomUUID(), createHash("sha256").update(token).digest("hex"), address],
    );
  } finally {
    await client.end();
  }
  await page.context().addCookies([{ name: "woc_session", value: token, url: `http://localhost:${E2E_PORT}` }]);
  return address;
}

/** Puts `state` on the server as the island of the captain signed in as `address` (they must have joined). */
export async function putIsland(address: string, state: unknown) {
  const client = new pg.Client({ connectionString: connectionString(E2E_DB_PORT, E2E_DB_NAME) as string });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      `INSERT INTO game_islands (user_id, state, rev, updated_at)
       SELECT id, $2::jsonb, 0, now() FROM users WHERE wallet_address = $1
       ON CONFLICT (user_id) DO UPDATE SET state = EXCLUDED.state, rev = game_islands.rev + 1, updated_at = now()`,
      [address, JSON.stringify(state)],
    );
    expect(rowCount).toBe(1);
  } finally {
    await client.end();
  }
}

/** A signed-in account that has joined the game: it has a captain. Returns the captain's name. */
export async function joinAsCaptain(page: Page, address?: string) {
  const account = await signIn(page, address);
  const res = await page.request.post("/api/game/join", { headers: { origin: `http://localhost:${E2E_PORT}` } });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { session: { captain: { name: string } } };
  return { address: account, name: body.session.captain.name };
}
