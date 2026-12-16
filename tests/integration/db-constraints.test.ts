import { beforeEach, describe, expect, it } from "vitest";
import { getDb, uniqueViolationTarget } from "@/lib/db/prisma";
import { createUser, resetDb, testAccount } from "../helpers/db";

// These tests prove the database itself enforces the invariants, independently of application code.
describe("database integrity guards (real PostgreSQL)", () => {
  beforeEach(resetDb);

  it("one captain per Stellar account (unique)", async () => {
    const address = testAccount();
    await createUser({ walletAddress: address });
    const err = await createUser({ walletAddress: address }).catch((e) => e);
    expect(uniqueViolationTarget(err)).not.toBeNull();
  });

  it("accepts G… and C… addresses and rejects anything else", async () => {
    await expect(createUser({ walletAddress: "CAXV7O4ZSPPYSMM3SOS2AA5YGRQELK4JILGOMJT2R4FTVHOVWWZYK4V5" })).resolves.toBeTruthy();
    await expect(createUser({ walletAddress: "0xabcdef0123456789abcdef0123456789abcdef01" })).rejects.toThrow();
    await expect(createUser({ walletAddress: testAccount().toLowerCase() })).rejects.toThrow();
    await expect(createUser({ walletAddress: "not-an-account" })).rejects.toThrow();
  });

  it("captain names are 3 to 24 characters", async () => {
    await expect(createUser({ name: "ab" })).rejects.toThrow();
    await expect(createUser({ name: "x".repeat(25) })).rejects.toThrow();
    await expect(createUser({ name: "Anne" })).resolves.toBeTruthy();
  });

  it("a captain's account cannot be rewritten; the name can", async () => {
    const u = await createUser();
    await expect(getDb().user.update({ where: { id: u.id }, data: { walletAddress: testAccount() } })).rejects.toThrow();
    await expect(getDb().user.update({ where: { id: u.id }, data: { name: "Renamed" } })).resolves.toBeTruthy();
  });

  it("deposits: one per transaction, a hex hash, a Stellar sender, a positive amount", async () => {
    const u = await createUser();
    const base = { userId: u.id, fromAddress: u.walletAddress, amount: "10", gold: 10n };
    await getDb().gameDeposit.create({ data: { ...base, txHash: "a".repeat(64) } });
    expect(uniqueViolationTarget(await getDb().gameDeposit.create({ data: { ...base, txHash: "a".repeat(64) } }).catch((e) => e))).not.toBeNull();
    await expect(getDb().gameDeposit.create({ data: { ...base, txHash: "Z".repeat(64) } })).rejects.toThrow();
    await expect(getDb().gameDeposit.create({ data: { ...base, txHash: "b".repeat(64), fromAddress: "0x12" } })).rejects.toThrow();
    await expect(getDb().gameDeposit.create({ data: { ...base, txHash: "c".repeat(64), gold: 0n } })).rejects.toThrow();
  });

  it("audit log is append-only", async () => {
    const row = await getDb().audit.create({ data: { action: "CAPTAIN_CREATED", metadata: { a: 1 } } });
    await expect(getDb().audit.update({ where: { id: row.id }, data: { actor: "tamper" } })).rejects.toThrow();
    await expect(getDb().audit.delete({ where: { id: row.id } })).rejects.toThrow();
    expect(await getDb().audit.count()).toBe(1);
  });

  it("sessions reject malformed account addresses", async () => {
    await expect(
      getDb().session.create({
        data: { tokenHash: "a".repeat(64), walletAddress: "0xNOPE", expiresAt: new Date(Date.now() + 1000) },
      }),
    ).rejects.toThrow();
  });
});
