/**
 * LOCAL ONLY — fills the leaderboards with clearly labelled DEMO captains so you can see the boards' design.
 * Refuses to run unless APP_ENV is development/test AND the database host is localhost. Demo rows are flagged
 * is_demo=true and their names start with "DEMO ".
 *
 *   npm run seed:demo             # add 30 demo captains
 *   npm run seed:demo -- --clear  # remove all demo captains
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { GAME_CONFIG_V1 } from "@/game/config/v1";
import { seasonWeek } from "@/game/season";
import { getDb, disconnectDb } from "@/lib/db/prisma";

const appEnv = process.env.APP_ENV ?? (process.env.NODE_ENV === "production" ? "production" : "development");
const dbHost = new URL(process.env.DATABASE_URL ?? "postgresql://x@invalid/x").hostname;
if (appEnv === "production" || !["localhost", "127.0.0.1", "::1"].includes(dbHost)) {
  console.error(`Refusing to seed demo data (APP_ENV=${appEnv}, database host=${dbHost}). Local development only.`);
  process.exit(1);
}

const NAMES = ["Blackbeard", "Anne Bonny", "Calico Jack", "Mary Read", "Red Legs", "Long Ben", "Black Bart", "Ching Shih", "Kidd", "Morgan"];

async function main() {
  const db = getDb();
  if (process.argv.includes("--clear")) {
    const { count } = await db.user.deleteMany({ where: { isDemo: true } });
    console.log(`Removed ${count} demo captains.`);
    return;
  }
  const week = Math.max(1, seasonWeek(GAME_CONFIG_V1, Date.now()).week);
  const base = Date.now() - 6 * 24 * 3600 * 1000;
  const n = 30;
  for (let i = 0; i < n; i++) {
    const diamonds = Math.round(4000 / (i + 1));
    await db.user.create({
      data: {
        id: randomUUID(),
        walletAddress: Keypair.random().publicKey(),
        name: `DEMO ${NAMES[i % NAMES.length]}${i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : ""}`.slice(0, 24),
        isDemo: true,
        createdAt: new Date(base + i * 3600_000),
        gameProfile: {
          create: {
            goldEarned: BigInt(diamonds * GAME_CONFIG_V1.season.goldPerDiamond),
            islandLevel: 1 + (i % 6),
            voyages: 3 + ((i * 7) % 40),
            diamondsWeekNo: week,
            diamondsWeek: diamonds,
            diamondsTotal: BigInt(diamonds * 3),
          },
        },
      },
    });
  }
  console.log(`Seeded ${n} DEMO captains (local only). Remove with: npm run seed:demo -- --clear`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
