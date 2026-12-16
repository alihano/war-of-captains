/**
 * War of Captains admin CLI — moderation without the web UI.
 *
 *   npm run admin -- list [all|banned|deletion] [search]
 *   npm run admin -- ban|unban|delete <userId|G…/C… address|captain name> [note]
 *   npm run admin -- audit [userId|address|name]
 *   npm run admin -- purge            (delete expired sessions and sign-in challenges)
 *
 * In Docker: docker compose run --rm tools npm run admin -- list banned
 * Actions are audited with actor "cli:<OS user>".
 */
import "dotenv/config";
import os from "node:os";
import { listUsers, MODERATION_ACTIONS, moderateUser, recentAudit, USER_FILTERS, type ModerationAction, type UserFilter } from "@/lib/admin/moderation";
import { disconnectDb, getDb } from "@/lib/db/prisma";
import { purgeExpiredAuthState } from "@/lib/maintenance";

const actor = `cli:${os.userInfo().username}`.slice(0, 64);

async function resolveUserId(ref: string): Promise<string> {
  const db = getDb();
  const value = ref.trim();
  const user =
    (/^[0-9a-f-]{36}$/i.test(value) && (await db.user.findUnique({ where: { id: value } }))) ||
    (/^[GC][A-Z2-7]{55}$/.test(value) && (await db.user.findUnique({ where: { walletAddress: value } }))) ||
    (await db.user.findFirst({ where: { name: { equals: value, mode: "insensitive" } } }));
  if (!user) throw new Error(`No captain matches "${ref}"`);
  return user.id;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "list": {
      const filter = (USER_FILTERS as readonly string[]).includes(args[0] ?? "") ? (args[0] as UserFilter) : "all";
      const q = filter === args[0] ? args[1] : args[0];
      const res = await listUsers({ filter, q, page: 1, pageSize: 200 });
      console.table(
        res.users.map((u) => ({
          id: u.id,
          name: u.name,
          address: u.walletAddress,
          island: u.islandLevel,
          voyages: u.voyages,
          banned: u.isBanned ? "yes" : "",
          delReq: u.deletionRequested ? "yes" : "",
        })),
      );
      console.log(`${res.users.length} of ${res.total} shown`);
      break;
    }
    case "audit": {
      const userId = args[0] ? await resolveUserId(args[0]) : undefined;
      console.table(await recentAudit({ userId, limit: 100 }));
      break;
    }
    case "purge":
      console.log(await purgeExpiredAuthState());
      break;
    default: {
      if ((MODERATION_ACTIONS as readonly string[]).includes(command ?? "")) {
        if (!args[0]) throw new Error(`Usage: ${command} <userId|address|name> [note]`);
        const id = await resolveUserId(args[0]);
        await moderateUser(id, command as ModerationAction, actor, args.slice(1).join(" ") || undefined);
        console.log(`${command}: ${id}`);
        break;
      }
      console.log("Commands: list | ban | unban | delete | audit | purge");
    }
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
