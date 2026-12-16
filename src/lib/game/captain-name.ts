import "server-only";
import { hmacHex } from "@/lib/security/crypto";

/**
 * Captains appear on leaderboards and clan rosters under a pirate name, never their account address. Every captain starts
 * with a stable name derived from an HMAC of their id (not reversible to the account), e.g. "Crimson Kraken #7F3A".
 */

const ADJECTIVES = [
  "Crimson", "Golden", "Salty", "Silent", "Iron", "Scarlet", "Stormy", "Midnight",
  "Brass", "Cunning", "Daring", "Emerald", "Fearless", "Gilded", "Hollow", "Jade",
  "Lucky", "Misty", "Obsidian", "Rusty", "Sable", "Sapphire", "Swift", "Tidal",
  "Wild", "Amber", "Bold", "Copper", "Dread", "Coral", "Silver", "Wicked",
] as const;

const NOUNS = [
  "Kraken", "Corsair", "Gull", "Marlin", "Anchor", "Cutlass", "Compass", "Galleon",
  "Buccaneer", "Mariner", "Siren", "Parrot", "Tide", "Lantern", "Doubloon", "Harpoon",
  "Barracuda", "Albatross", "Rigger", "Navigator", "Leviathan", "Reef", "Storm", "Spyglass",
  "Raider", "Bosun", "Helmsman", "Squall", "Shark", "Tortuga", "Mutineer", "Privateer",
] as const;

export function pirateNameFor(userId: string): string {
  const h = hmacHex("pseudonym", userId);
  const adj = ADJECTIVES[parseInt(h.slice(0, 2), 16) % ADJECTIVES.length];
  const noun = NOUNS[parseInt(h.slice(2, 4), 16) % NOUNS.length];
  return `${adj} ${noun} #${h.slice(4, 8).toUpperCase()}`;
}

export interface PublicCaptain {
  displayName: string;
  isDemo: boolean;
}

export function publicCaptain(user: { name: string; isDemo: boolean }): PublicCaptain {
  return { displayName: user.name, isDemo: user.isDemo };
}
