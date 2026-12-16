import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False while the server renders and the browser hydrates, true after. Dates and times are written only once it is
 * true, in the visitor's own time zone: the server runs in UTC, so a time it wrote would not match the browser's and
 * React would throw a hydration error (#418).
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
