import { firstShipPrice, type GameState } from "@/components/game/game-state";
import type { ShipClassId } from "@/game/config/types";

/** The island with just enough Gold for a first ship of `cls`. */
export const paid = (s: GameState, cls: ShipClassId): GameState => ({ ...s, wallet: { ...s.wallet, gold: s.wallet.gold + (firstShipPrice(cls).gold ?? 0) } });
