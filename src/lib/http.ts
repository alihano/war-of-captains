import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { getConfig } from "@/lib/env";
import { consumeRateLimit, type RateRule } from "@/lib/security/rate-limit";

/**
 * Error with a stable machine-readable code and a safe, user-facing message.
 * Anything that is not an ApiError is logged and returned as a generic 500.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface ApiErrorBody {
  ok: false;
  error: { code: string; message: string } & Record<string, unknown>;
}

export const PRIVATE_HEADERS = { "Cache-Control": "no-store, max-age=0", Vary: "Cookie" } as const;

/** JSON response for private / user-specific data (never cached). */
export function jsonPrivate<T>(data: T, init?: ResponseInit): NextResponse {
  const res = NextResponse.json(data, init);
  for (const [k, v] of Object.entries(PRIVATE_HEADERS)) res.headers.set(k, v);
  return res;
}

/** JSON response for public data that may be cached briefly by browsers / proxies. */
export function jsonPublic<T>(data: T, maxAgeSec: number, init?: ResponseInit): NextResponse {
  const res = NextResponse.json(data, init);
  res.headers.set("Cache-Control", `public, max-age=${maxAgeSec}, stale-while-revalidate=${maxAgeSec}`);
  return res;
}

export function errorResponse(err: ApiError): NextResponse {
  const body: ApiErrorBody = { ok: false, error: { code: err.code, message: err.message, ...err.extra } };
  const res = jsonPrivate(body, { status: err.status });
  if (err.status === 429 && typeof err.extra?.retryAfterSec === "number") {
    res.headers.set("Retry-After", String(err.extra.retryAfterSec));
  }
  return res;
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

/** Wraps a route handler: maps ApiError to JSON, hides internal errors. */
export function withApi<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof ApiError) return errorResponse(err);
      console.error(`[api] ${req.method} ${req.nextUrl.pathname} failed:`, err);
      return errorResponse(new ApiError(500, "internal_error", "Something went wrong on our side. Please try again."));
    }
  };
}

/**
 * Best-effort client IP for rate limiting only (never persisted).
 * Uses the RIGHT-MOST entry: it is the one our own proxy wrote (Caddy replaces the header; nginx's
 * $proxy_add_x_forwarded_for appends the real peer after anything the client sent). Taking the first
 * entry would let a client spoof its IP and dodge rate limits.
 */
export function clientIp(req: NextRequest): string {
  const config = getConfig();
  if (config.trustProxy) {
    const raw = req.headers.get(config.clientIpHeader);
    const last = raw
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .at(-1);
    if (last && last.length <= 64) return last;
  }
  return "direct";
}

export function enforceRateLimit(scope: string, key: string, rule: RateRule) {
  const result = consumeRateLimit(scope, key, rule);
  if (!result.ok) {
    throw new ApiError(429, "rate_limited", "Too many requests. Please wait a moment and try again.", {
      retryAfterSec: result.retryAfterSec,
    });
  }
}

/**
 * CSRF defence for state-changing requests (in addition to SameSite=Lax cookies):
 * the Origin header must be our own origin. Browsers always send Origin on cross-site
 * POST/PATCH/DELETE; if it is absent we fall back to Sec-Fetch-Site.
 */
export function assertSameOrigin(req: NextRequest) {
  const { appOrigin } = getConfig();
  const origin = req.headers.get("origin");
  if (origin) {
    if (origin !== appOrigin) throw new ApiError(403, "bad_origin", "Request origin not allowed.");
    return;
  }
  const site = req.headers.get("sec-fetch-site");
  if (site !== "same-origin") throw new ApiError(403, "bad_origin", "Request origin not allowed.");
}

const MAX_JSON_BYTES = 16 * 1024;

/** Reads and validates a small JSON body. */
export async function readJson<S extends z.ZodType>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new ApiError(415, "unsupported_media_type", "Expected application/json.");
  }
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new ApiError(413, "payload_too_large", "Request body too large.");
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "invalid_json", "Malformed JSON body.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(400, "invalid_request", "Invalid request.", {
      issues: parsed.error.issues.slice(0, 5).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return parsed.data;
}
