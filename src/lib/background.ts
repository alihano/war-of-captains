import "server-only";
import { after } from "next/server";

/**
 * Runs `work` after the response is sent. On serverless hosts (Vercel) a promise left running after the response is
 * frozen with the function, so the work goes through Next.js `after`, which keeps the function alive until it ends.
 * Outside a request (tests, scripts) it simply runs in the background. Errors are swallowed: callers make the work
 * safe to retry.
 */
export function runAfterResponse(work: () => Promise<unknown>) {
  const run = () => work().catch(() => undefined);
  try {
    after(run);
  } catch {
    void run();
  }
}
