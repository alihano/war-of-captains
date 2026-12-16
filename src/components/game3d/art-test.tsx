"use client";

import { useEffect, useRef, useState } from "react";

/** Full-screen host for the 3D island art test; Three.js loads only in the browser. */
export function ArtTest3D() {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    import("./scene")
      .then(({ mountIsland3D }) => {
        if (cancelled || !host.current) return;
        const api = mountIsland3D(host.current, { mode: "demo" });
        dispose = () => api.dispose();
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 bg-[#0b5f96]">
      <div ref={host} className="absolute inset-0" style={{ touchAction: "none" }} />
      <p className="pointer-events-none absolute left-3 top-3 rounded bg-black/55 px-3 py-2 text-sm text-white">
        3D art test (prototype) · drag to pan · scroll to zoom · right-drag to rotate
      </p>
      {error ? <p className="absolute inset-x-3 bottom-3 rounded bg-red-900/90 px-3 py-2 text-sm text-white">3D failed to start: {error}</p> : null}
    </div>
  );
}
