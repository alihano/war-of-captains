import "server-only";
import type { AuditAction } from "@/generated/prisma/client";
import { getDb, type Tx } from "@/lib/db/prisma";

export interface AuditEntry {
  action: AuditAction;
  userId?: string | null;
  /** "system", "user", or "admin:<account>" */
  actor?: string;
  /** Minimal metadata only: ids, reasons, booleans. Never account addresses or IPs. */
  metadata?: Record<string, string | number | boolean | null>;
}

export async function writeAudit(entry: AuditEntry, tx?: Tx) {
  const db = tx ?? getDb();
  await db.audit.create({
    data: {
      action: entry.action,
      userId: entry.userId ?? null,
      actor: entry.actor ?? "system",
      metadata: entry.metadata ?? undefined,
    },
  });
}
