import "server-only";
import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { getConfig } from "@/lib/env";

/** Purpose-separated keys derived from SESSION_SECRET (HKDF-SHA256). */
export type KeyPurpose = "cookie-sign" | "pseudonym" | "clan-member";

const keyCache = new Map<string, Buffer>();

function deriveKey(purpose: KeyPurpose, secret = getConfig().sessionSecret): Buffer {
  const cacheKey = `${purpose}:${secret}`;
  let key = keyCache.get(cacheKey);
  if (!key) {
    key = Buffer.from(hkdfSync("sha256", secret, "war-of-captains", `war-of-captains/${purpose}/v1`, 32));
    keyCache.set(cacheKey, key);
  }
  return key;
}

/** URL-safe random token with `bytes` of entropy. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function hmacHex(purpose: KeyPurpose, value: string): string {
  return createHmac("sha256", deriveKey(purpose)).update(value, "utf8").digest("hex");
}

/** `payload.signature` — payload must not contain "." (use base64url for structured data). */
export function signValue(payload: string): string {
  if (payload.includes(".")) throw new Error("signValue payload must not contain '.'");
  const sig = createHmac("sha256", deriveKey("cookie-sign")).update(payload, "utf8").digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySignedValue(signed: string | undefined | null): string | null {
  if (!signed) return null;
  const idx = signed.lastIndexOf(".");
  if (idx <= 0) return null;
  const payload = signed.slice(0, idx);
  const expected = signValue(payload);
  return safeEqual(expected, signed) ? payload : null;
}

