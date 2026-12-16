import { NextResponse, type NextRequest } from "next/server";

/**
 * The Stellar services the browser talks to: the RPC (signing and balances), Friendbot (testnet funding for new passkey
 * accounts), the relayer that pays fees for passkey accounts, and the smart-account indexer that finds a passkey's
 * account. STELLAR_RPC_URL / STELLAR_RELAYER_URL add their own origins.
 */
function stellarOrigins(): string {
  const set = new Set([
    "https://soroban-testnet.stellar.org",
    "https://mainnet.sorobanrpc.com",
    "https://friendbot.stellar.org",
    "https://horizon-testnet.stellar.org",
    "https://horizon.stellar.org",
    "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev",
    "https://testnet.mercurydata.app",
    "https://mainnet.mercurydata.app",
  ]);
  for (const raw of [process.env.STELLAR_RPC_URL, process.env.STELLAR_RELAYER_URL]) {
    try {
      if (raw) set.add(new URL(raw).origin);
    } catch {
      // the server refuses to start with a malformed URL anyway (src/lib/env.ts)
    }
  }
  return [...set].join(" ");
}

/**
 * Per-request Content-Security-Policy with a script nonce (Next.js applies the nonce to its own
 * scripts automatically). 'strict-dynamic' lets nonce'd scripts load their dependencies while blocking injected
 * inline scripts.
 */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const isDev = process.env.NODE_ENV === "development";
  const isHttps = (process.env.APP_URL ?? "").startsWith("https://");

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' ${stellarOrigins()}${isDev ? " ws: http://localhost:*" : ""}`,
    "frame-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  if (isHttps) response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  // Pages that are the same for everyone may be kept by nginx for 2 s and given to everyone who asks in that window.
  // Pages that read the session never are.
  const path = request.nextUrl.pathname;
  if (path === "/" || path === "/whitepaper") {
    response.headers.set("X-Accel-Expires", "2");
  }
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api/|_next/static|_next/image|brand/|game/|icon.png|apple-icon.png|opengraph-image|twitter-image|robots.txt|sitemap.xml).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
