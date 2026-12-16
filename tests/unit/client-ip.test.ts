import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/env";
import { clientIp } from "@/lib/http";

const req = (headers: Record<string, string>) => new NextRequest("http://localhost:3000/", { headers });

describe("clientIp (rate-limit key)", () => {
  it("uses the right-most X-Forwarded-For entry so clients cannot spoof it through nginx", () => {
    // nginx $proxy_add_x_forwarded_for: "<client-supplied>, <real peer>"
    expect(clientIp(req({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("203.0.113.9");
    // Caddy replaces the header with the single real peer.
    expect(clientIp(req({ "x-forwarded-for": "203.0.113.9" }))).toBe("203.0.113.9");
  });

  it("falls back to a shared key when the proxy is not trusted or the header is missing", () => {
    expect(clientIp(req({}))).toBe("direct");
    process.env.TRUST_PROXY = "false";
    resetConfigForTests();
    expect(clientIp(req({ "x-forwarded-for": "203.0.113.9" }))).toBe("direct");
  });

  it("honours a custom header (e.g. cf-connecting-ip)", () => {
    process.env.CLIENT_IP_HEADER = "cf-connecting-ip";
    resetConfigForTests();
    expect(clientIp(req({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1" }))).toBe("198.51.100.7");
  });
});
