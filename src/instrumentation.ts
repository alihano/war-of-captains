// Runs once when the Next.js server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV !== "production") return;

  const { getConfig } = await import("@/lib/env");
  // Fail fast on unsafe configuration (e.g. a missing or short SESSION_SECRET) instead of at first request.
  const config = getConfig();
  if (!config.stellar.treasurySecret) console.warn("[startup] STELLAR_TREASURY_SECRET missing: withdrawals and test Gold are off.");
  if (config.adminWallets.size === 0) console.warn("[startup] ADMIN_WALLET_ADDRESSES empty: /admin is inaccessible.");

  const { purgeExpiredAuthState } = await import("@/lib/maintenance");
  const run = () =>
    purgeExpiredAuthState().catch((err) => console.error("[maintenance] purge failed:", err instanceof Error ? err.message : err));
  setTimeout(run, 30_000).unref();
  setInterval(run, 15 * 60 * 1000).unref();
}
