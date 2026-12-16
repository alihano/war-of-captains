import type { Metadata } from "next";
import { BattleGame } from "@/components/battle/battle-game";

export const metadata: Metadata = {
  title: "Sea Battle — War of Captains",
  description: "War of Captains Sea Battle: sail your ship against an AI captain in the same class. No Gold token is won or lost.",
  robots: { index: false },
};

export default function Page() {
  return <BattleGame />;
}
