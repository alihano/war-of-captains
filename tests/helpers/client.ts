import { NextRequest } from "next/server";

type RouteHandler = (req: NextRequest, ctx: never) => Promise<Response> | Response;

let ipCounter = 0;

/**
 * Minimal browser stand-in: calls the REAL Next.js route handlers in-process, keeping a cookie jar
 * and sending Origin / X-Forwarded-For like a browser behind Caddy would.
 */
export class TestBrowser {
  readonly cookies = new Map<string, string>();
  readonly ip: string;

  constructor(
    public origin = "http://localhost:3000",
    ip?: string,
  ) {
    ipCounter += 1;
    this.ip = ip ?? `198.51.100.${ipCounter % 250}`;
  }

  cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  build(
    method: string,
    path: string,
    opts: { json?: unknown; headers?: Record<string, string>; origin?: string | null; params?: Record<string, string> } = {},
  ) {
    const url = new URL(path, this.origin);
    const headers = new Headers(opts.headers);
    headers.set("x-forwarded-for", this.ip);
    if (method !== "GET" && opts.origin !== null) headers.set("origin", opts.origin ?? this.origin);
    if (this.cookies.size) headers.set("cookie", this.cookieHeader());
    let body: string | undefined;
    if (opts.json !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(opts.json);
    }
    return new NextRequest(url, { method, headers, body });
  }

  absorb(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";").map((s) => s.trim());
      if (!pair) continue;
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const expired = attrs.some((a) => /^max-age=0$/i.test(a)) || value === "";
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async call(handler: RouteHandler, method: string, path: string, opts?: Parameters<TestBrowser["build"]>[2]) {
    const ctx = { params: Promise.resolve(opts?.params ?? {}) };
    const res = await handler(this.build(method, path, opts), ctx as never);
    this.absorb(res);
    return res;
  }

  async json<T = any>(handler: RouteHandler, method: string, path: string, opts?: Parameters<TestBrowser["build"]>[2]) {
    const res = await this.call(handler, method, path, opts);
    return { status: res.status, body: (await res.json()) as T, res };
  }
}

export function location(res: Response): URL {
  const loc = res.headers.get("location");
  if (!loc) throw new Error(`expected redirect, got ${res.status}`);
  return new URL(loc);
}
