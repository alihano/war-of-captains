import { beforeEach, describe, expect, it } from "vitest";
import { consumeRateLimit, resetRateLimitsForTests } from "@/lib/security/rate-limit";

describe("rate limiter", () => {
  beforeEach(() => resetRateLimitsForTests());

  it("allows up to the limit then blocks with Retry-After", () => {
    const rule = { limit: 3, windowMs: 10_000 };
    const t = 1_000_000;
    expect(consumeRateLimit("s", "k", rule, t).ok).toBe(true);
    expect(consumeRateLimit("s", "k", rule, t).ok).toBe(true);
    expect(consumeRateLimit("s", "k", rule, t).ok).toBe(true);
    const blocked = consumeRateLimit("s", "k", rule, t + 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBe(9);
  });

  it("resets after the window and isolates scopes/keys", () => {
    const rule = { limit: 1, windowMs: 1_000 };
    const t = 5_000_000;
    expect(consumeRateLimit("a", "k", rule, t).ok).toBe(true);
    expect(consumeRateLimit("a", "k", rule, t).ok).toBe(false);
    expect(consumeRateLimit("b", "k", rule, t).ok).toBe(true);
    expect(consumeRateLimit("a", "other", rule, t).ok).toBe(true);
    expect(consumeRateLimit("a", "k", rule, t + 1_001).ok).toBe(true);
  });
});
