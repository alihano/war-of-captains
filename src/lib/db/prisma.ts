import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getConfig } from "@/lib/env";

export { Prisma };

function createClient() {
  const config = getConfig();
  const adapter = new PrismaPg({
    connectionString: config.databaseUrl,
    max: config.databasePoolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  return new PrismaClient({
    adapter,
    log: config.isProduction ? ["error"] : ["error", "warn"],
  });
}

type Client = ReturnType<typeof createClient>;

// One client per process; survives Next.js dev hot reloads.
const globalForPrisma = globalThis as unknown as { __warOfCaptainsPrisma?: Client };

export function getDb(): Client {
  globalForPrisma.__warOfCaptainsPrisma ??= createClient();
  return globalForPrisma.__warOfCaptainsPrisma;
}

/** Closes the pool (tests / scripts). */
export async function disconnectDb() {
  const client = globalForPrisma.__warOfCaptainsPrisma;
  globalForPrisma.__warOfCaptainsPrisma = undefined;
  await client?.$disconnect();
}

export type Db = Client;
export type Tx = Prisma.TransactionClient;

/** Postgres unique-violation helper: returns the violated target fields, or null. */
export function uniqueViolationTarget(err: unknown): string[] | null {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    const meta = err.meta as { target?: unknown; driverAdapterError?: { cause?: { constraint?: { fields?: string[] } } } } | undefined;
    if (Array.isArray(meta?.target)) return meta.target.map(String);
    if (typeof meta?.target === "string") return [meta.target];
    const fields = meta?.driverAdapterError?.cause?.constraint?.fields;
    if (Array.isArray(fields)) return fields.map(String);
    return [];
  }
  return null;
}
