import { describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/env";
import { hmacHex, randomToken, sha256Hex, signValue, verifySignedValue } from "@/lib/security/crypto";

describe("crypto helpers", () => {
  it("random tokens are url-safe and unique", () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("sha256Hex is stable hex", () => {
    expect(sha256Hex("plunder")).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex("plunder")).toBe(sha256Hex("plunder"));
  });

  it("signed values round-trip and reject tampering", () => {
    const signed = signValue("ABCD2345GH~1700000000");
    expect(verifySignedValue(signed)).toBe("ABCD2345GH~1700000000");
    expect(verifySignedValue(signed.replace("ABCD", "ABCE"))).toBeNull();
    expect(verifySignedValue(`${signed}x`)).toBeNull();
    expect(verifySignedValue("ABCD2345GH~1700000000.forged")).toBeNull();
    expect(verifySignedValue("")).toBeNull();
    expect(verifySignedValue(undefined)).toBeNull();
    expect(() => signValue("has.dot")).toThrow();
  });

  it("signatures depend on SESSION_SECRET", () => {
    const signed = signValue("payload");
    process.env.SESSION_SECRET = "another-secret-another-secret-another-secret-xyz";
    resetConfigForTests();
    expect(verifySignedValue(signed)).toBeNull();
  });

  it("derives independent keys per purpose", () => {
    expect(hmacHex("pseudonym", "x")).not.toBe(hmacHex("cookie-sign", "x"));
  });
});
