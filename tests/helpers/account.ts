import { POST as joinPOST } from "@/app/api/game/join/route";
import { getDb } from "@/lib/db/prisma";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { sessionCookieName } from "@/lib/auth/session";
import { TestBrowser } from "./client";
import { testAccount } from "./db";

/**
 * A browser whose session has a proven Stellar account, as after a successful sign-in. The sign-in itself (challenge,
 * signature, network check) is covered by tests/integration/auth-stellar.test.ts; other tests start from here.
 */
export async function signedIn(address = testAccount(), browser = new TestBrowser()) {
  const token = randomToken(32);
  await getDb().session.create({
    data: { tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + 3600_000), walletAddress: address, walletVerifiedAt: new Date() },
  });
  browser.cookies.set(sessionCookieName(), token);
  return { browser, address };
}

/** A signed-in account that has joined the game: it has a captain. */
export async function captain(address = testAccount()) {
  const { browser } = await signedIn(address);
  const r = await browser.json(joinPOST, "POST", "/api/game/join");
  if (r.status !== 200) throw new Error(`join failed: ${r.status} ${JSON.stringify(r.body)}`);
  const user = await getDb().user.findUniqueOrThrow({ where: { walletAddress: address } });
  return { browser, address, user };
}
