/**
 * Treasure from Sea Battle chests, kept in this browser until the island is next open.
 * The battle and the island are separate pages with separate saves, so a chest's Diamonds wait here and the island banks it
 * into the Treasure Vault (what doesn't fit keeps waiting). Also counts the chests taken today, for the daily limit.
 * Live, none of this is trusted: the server checks the battle and pays the Diamonds.
 */

const KEY = "war-of-captains.battle.chests.v2";

interface ChestStore {
  /** Diamonds from chests not yet banked on the island. */
  pending: number;
  /** The local day the count is for, and the chests taken that day. */
  day: string;
  taken: number;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

function read(): ChestStore {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ChestStore> | null;
    const day = typeof raw?.day === "string" ? raw.day : today();
    return { pending: count(raw?.pending), day, taken: day === today() ? count(raw?.taken) : 0 };
  } catch {
    return { pending: 0, day: today(), taken: 0 };
  }
}

function write(s: ChestStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage unavailable (private mode, blocked): the waiting treasure is a convenience only
  }
}

/** Chests taken today (at most CHEST.perDay are offered a day). */
export const chestsTakenToday = () => read().taken;

/** A chest taken aboard: its Diamonds wait for the island, and it counts towards today's limit. */
export function stowChest(diamonds: number) {
  const s = read();
  write({ pending: s.pending + count(diamonds), day: today(), taken: s.taken + 1 });
}

/** Diamonds from chests waiting to be banked on the island. */
export const pendingChestDiamonds = () => read().pending;

/** The island banked `diamonds` of the waiting treasure. */
export function takeChestDiamonds(diamonds: number) {
  const s = read();
  write({ ...s, pending: Math.max(0, s.pending - count(diamonds)) });
}
