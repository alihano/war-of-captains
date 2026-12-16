import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

/** Liveness + database readiness for Docker/Caddy health checks. Reveals no internals. */
export async function GET() {
  const started = Date.now();
  try {
    await getDb().$queryRaw`SELECT 1`;
    return NextResponse.json(
      { ok: true, db: "up", latencyMs: Date.now() - started },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[health] database check failed:", err);
    return NextResponse.json({ ok: false, db: "down" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
