/**
 * The Sea Battle's damage, carried home ("a damaged ship could sail off again undamaged — she should be
 * repaired with Diamonds and Wood"): the hull each ship had left when she was last in the battle (0 … 1), kept in this
 * browser until the island is next open and sets her hull to match. The battle reads it too, so a ship sails out as she
 * came home. Live, the server keeps the hulls.
 */

const KEY = "war-of-captains.battle.hulls.v1";

export type HullMap = Record<string, number>;

export function readHulls(): HullMap {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => typeof v === "number" && Number.isFinite(v)).map(([k, v]) => [k, Math.max(0, Math.min(1, v as number))]));
  } catch {
    return {};
  }
}

function write(m: HullMap) {
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    // storage unavailable: the damage is forgotten
  }
}

/** The hull a ship has left after the battle (0 … 1). */
export function setHull(shipId: string, left: number) {
  write({ ...readHulls(), [shipId]: Math.max(0, Math.min(1, left)) });
}

/** The island takes the battle's damage onto its ships: returns it and clears it. */
export function takeHulls(): HullMap {
  const m = readHulls();
  if (Object.keys(m).length) write({});
  return m;
}
