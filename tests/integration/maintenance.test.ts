import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db/prisma";
import { purgeExpiredAuthState } from "@/lib/maintenance";
import { createUser, resetDb } from "../helpers/db";

describe("expired auth state cleanup", () => {
  beforeEach(resetDb);

  it("removes expired sessions and sign-in challenges and keeps live ones and captains", async () => {
    const db = getDb();
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 60 * 60_000);
    const user = await createUser();
    const live = await db.session.create({ data: { tokenHash: "a".repeat(64), expiresAt: future, userId: user.id } });
    const dead = await db.session.create({ data: { tokenHash: "b".repeat(64), expiresAt: past } });
    await db.authNonce.create({ data: { nonceHash: "c".repeat(64), walletAddress: user.walletAddress, sessionId: live.id, expiresAt: past } });
    await db.authNonce.create({ data: { nonceHash: "d".repeat(64), walletAddress: user.walletAddress, sessionId: live.id, expiresAt: future } });
    await db.authNonce.create({ data: { nonceHash: "e".repeat(64), walletAddress: user.walletAddress, sessionId: dead.id, expiresAt: future } });

    const result = await purgeExpiredAuthState();
    expect(result.sessions).toBe(1);
    expect(await db.session.count()).toBe(1);
    expect(await db.authNonce.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
  });
});
