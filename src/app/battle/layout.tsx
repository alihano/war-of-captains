import { Jersey_10 } from "next/font/google";
import "../(game)/game.css";

// the game's pixel face and UI kit (the Sea Battle is part of the game)
const pixel = Jersey_10({ subsets: ["latin"], weight: "400", variable: "--font-pixel", display: "swap" });

export default async function BattleLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className={pixel.variable}>{children}</div>;
}
