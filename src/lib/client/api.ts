// Browser-side fetch helper for our own JSON API (same origin, cookies included).

export class ClientApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    /** How long the server asked us to wait, when it did. */
    public readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
      headers: init.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ClientApiError("network_error", "We couldn't reach the server. Check your connection and try again.", 0);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok || (data && typeof data === "object" && (data as { ok?: boolean }).ok === false)) {
    const err = (data as { error?: { code?: string; message?: string; retryAfterSec?: number } } | null)?.error;
    throw new ClientApiError(err?.code ?? "internal_error", err?.message ?? "Something went wrong. Please try again.", res.status, err?.retryAfterSec);
  }
  return data as T;
}

/** Fetches a file from our API and saves it through the browser, under the name the server gave it. */
export async function apiDownload(path: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ClientApiError("network_error", "We couldn't reach the server. Check your connection and try again.", 0);
  }
  if (!res.ok) {
    const err = ((await res.json().catch(() => null)) as { error?: { code?: string; message?: string; retryAfterSec?: number } } | null)?.error;
    throw new ClientApiError(err?.code ?? "internal_error", err?.message ?? "Something went wrong. Please try again.", res.status, err?.retryAfterSec);
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = /filename="(.+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "download";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
