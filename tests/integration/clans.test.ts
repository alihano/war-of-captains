import { beforeEach, describe, expect, it } from "vitest";
import { GET as clansGET, POST as clansPOST } from "@/app/api/game/clans/route";
import { GET as clanGET, PATCH as clanPATCH } from "@/app/api/game/clans/[tag]/route";
import { POST as joinPOST } from "@/app/api/game/clans/[tag]/join/route";
import { POST as memberPOST } from "@/app/api/game/clans/[tag]/members/[key]/route";
import { GET as leaderboardGET } from "@/app/api/game/leaderboard/route";
import { DELETE as leaveDELETE } from "@/app/api/game/me/clan/route";
import { POST as profilePOST } from "@/app/api/game/me/profile/route";
import { GET as meGET } from "@/app/api/game/me/route";
import { getDb } from "@/lib/db/prisma";
import { CLAN_MAX_MEMBERS, createClan, joinClan, leaveClan, memberAction, memberKey, updateClan } from "@/lib/game/clans";
import { playerLeaderboard, playerStanding, saveProfile, weeklyLeaderboard } from "@/lib/game/leaderboard";
import { GAME_CONFIG_V1 } from "@/game/config/v1";
import { seasonWeek } from "@/game/season";
import { captain } from "../helpers/account";
import { TestBrowser } from "../helpers/client";
import { createUser, resetDb } from "../helpers/db";

const clan = (input: Partial<{ name: string; tag: string; description: string; flag: number; isOpen: boolean }> = {}) => ({ name: "Salty Dogs", tag: "SALT", description: "", flag: 0, isOpen: true, ...input });

describe("pirate clans", () => {
  beforeEach(resetDb);

  it("a registered captain founds a clan for free and leads it; names and tags are unique whatever their case; one clan each", async () => {
    const anon = await new TestBrowser().json(clansPOST, "POST", "/api/game/clans", { json: clan() });
    expect(anon.status).toBe(401);

    const a = await captain();
    const made = await a.browser.json(clansPOST, "POST", "/api/game/clans", { json: { name: "  Salty   Dogs ", tag: "salt", description: "We sail at dawn.", flag: 3 } });
    expect(made.status).toBe(201);
    expect(made.body.tag).toBe("SALT");
    const me = await a.browser.json(meGET, "GET", "/api/game/me");
    expect(me.body).toMatchObject({ signedIn: true, clan: { tag: "SALT", role: "LEADER" } });
    const shown = await new TestBrowser().json(clanGET, "GET", "/api/game/clans/SALT", { params: { tag: "salt" } });
    expect(shown.body.clan).toMatchObject({ name: "Salty Dogs", tag: "SALT", description: "We sail at dawn.", flag: 3, members: 1, maxMembers: CLAN_MAX_MEMBERS, isOpen: true });

    const b = await captain();
    expect((await b.browser.json(clansPOST, "POST", "/api/game/clans", { json: clan({ name: "SALTY DOGS", tag: "DOGS" }) })).body.error.code).toBe("name_taken");
    expect((await b.browser.json(clansPOST, "POST", "/api/game/clans", { json: clan({ name: "Sea Wolves", tag: "Salt" }) })).body.error.code).toBe("tag_taken");
    expect((await a.browser.json(clansPOST, "POST", "/api/game/clans", { json: clan({ name: "Second Ship", tag: "TWO" }) })).body.error.code).toBe("already_in_clan");
    // shapes and words
    for (const bad of [clan({ tag: "S!" }), clan({ name: "ab" }), clan({ name: "Admin Crew", tag: "ADM" }), clan({ description: "join us at https://example.com" }), clan({ flag: 99 })]) {
      expect((await b.browser.json(clansPOST, "POST", "/api/game/clans", { json: bad })).status).toBe(400);
    }
    // cross-site requests are refused
    expect((await b.browser.json(clansPOST, "POST", "/api/game/clans", { json: clan({ name: "Sea Wolves", tag: "WOLF" }), origin: "https://evil.example" })).status).toBe(403);
  });

  it("captains join open clans with room; a closed or full clan turns them away", async () => {
    const leader = await captain();
    await leader.browser.json(clansPOST, "POST", "/api/game/clans", { json: clan() });
    const b = await captain();
    expect((await b.browser.json(joinPOST, "POST", "/api/game/clans/SALT/join", { params: { tag: "SALT" } })).status).toBe(200);
    expect((await b.browser.json(joinPOST, "POST", "/api/game/clans/SALT/join", { params: { tag: "SALT" } })).body.error.code).toBe("already_in_clan");
    expect((await b.browser.json(joinPOST, "POST", "/api/game/clans/NOPE/join", { params: { tag: "NOPE" } })).status).toBe(404);
    // fill it up to the limit straight in the database
    for (let i = 2; i < CLAN_MAX_MEMBERS; i++) await joinClan((await createUser()).id, "SALT");
    expect(await getDb().clanMember.count()).toBe(CLAN_MAX_MEMBERS);
    await expect(joinClan((await createUser()).id, "SALT")).rejects.toMatchObject({ code: "clan_full" });
    // closed by its leader
    const other = await createUser();
    await createClan(other.id, { name: "Quiet Cove", tag: "COVE", description: "", flag: 1, isOpen: true });
    await updateClan(other.id, "COVE", { isOpen: false });
    await expect(joinClan((await createUser()).id, "COVE")).rejects.toMatchObject({ code: "clan_closed" });
    // only the leader changes the clan
    expect((await b.browser.json(clanPATCH, "PATCH", "/api/game/clans/SALT", { params: { tag: "SALT" }, json: { isOpen: false } })).body.error.code).toBe("not_leader");
    expect((await leader.browser.json(clanPATCH, "PATCH", "/api/game/clans/SALT", { params: { tag: "SALT" }, json: { description: "Full crew.", flag: 5 } })).status).toBe(200);
  });

  it("roles: the leader promotes, demotes, removes and hands over; officers only remove members", async () => {
    const leader = await captain();
    await leader.browser.json(clansPOST, "POST", "/api/game/clans", { json: clan() });
    const officer = await captain();
    await officer.browser.json(joinPOST, "POST", "/api/game/clans/SALT/join", { params: { tag: "SALT" } });
    const deckhand = await createUser();
    await joinClan(deckhand.id, "SALT");
    const keys = async () => {
      const r = await leader.browser.json(clanGET, "GET", "/api/game/clans/SALT", { params: { tag: "SALT" } });
      return r.body.members as { key: string; role: string; isYou: boolean; displayName: string }[];
    };
    const officerKey = (await keys()).find((m) => !m.isYou && m.role === "MEMBER" && m.key !== memberKey(deckhand.id))!.key;
    const act = (b: TestBrowser, key: string, action: string) => b.json(memberPOST, "POST", `/api/game/clans/SALT/members/${key}`, { params: { tag: "SALT", key }, json: { action } });
    expect((await act(officer.browser, memberKey(deckhand.id), "kick")).body.error.code).toBe("not_allowed"); // a member can't
    expect((await act(leader.browser, officerKey, "promote")).status).toBe(200);
    expect((await keys()).find((m) => m.key === officerKey)!.role).toBe("OFFICER");
    expect((await act(officer.browser, memberKey(deckhand.id), "kick")).status).toBe(200); // an officer removes a member
    expect(await getDb().clanMember.count()).toBe(2);
    const leaderKey = (await keys()).find((m) => m.isYou)!.key;
    expect((await act(officer.browser, leaderKey, "kick")).body.error.code).toBe("not_allowed"); // …but not the leader
    expect((await act(leader.browser, leaderKey, "kick")).body.error.code).toBe("not_yourself");
    // hand over: the old leader becomes an officer
    expect((await act(leader.browser, officerKey, "make_leader")).status).toBe(200);
    const roles = Object.fromEntries((await keys()).map((m) => [m.key, m.role]));
    expect(roles).toEqual({ [officerKey]: "LEADER", [leaderKey]: "OFFICER" });
    expect((await act(leader.browser, officerKey, "demote")).body.error.code).toBe("not_allowed");
  });

  it("leaving: a leader hands the clan to the longest-serving officer (else member); the last captain out disbands it", async () => {
    const [l, m1, m2] = [await createUser(), await createUser(), await createUser()];
    await createClan(l.id, clan());
    await joinClan(m1.id, "SALT");
    await joinClan(m2.id, "SALT");
    await memberAction(l.id, "SALT", memberKey(m2.id), "promote");
    await leaveClan(l.id);
    expect((await getDb().clanMember.findUnique({ where: { userId: m2.id } }))!.role).toBe("LEADER"); // the officer, not the older member
    await leaveClan(m2.id);
    expect((await getDb().clanMember.findUnique({ where: { userId: m1.id } }))!.role).toBe("LEADER");
    // through the API too
    const s = await captain();
    await s.browser.json(clansPOST, "POST", "/api/game/clans", { json: clan({ name: "Lone Wolf", tag: "LONE" }) });
    expect((await s.browser.json(leaveDELETE, "DELETE", "/api/game/me/clan")).status).toBe(200);
    expect(await getDb().clan.findUnique({ where: { tag: "LONE" } })).toBeNull();
    expect((await s.browser.json(leaveDELETE, "DELETE", "/api/game/me/clan")).body.error.code).toBe("not_in_clan");
  });

  it("leaderboards: captains by Diamonds earned, all time (banned captains hidden), clans by their members' total", async () => {
    // the numbers come from the island on the server: a browser's report changes nothing
    expect((await new TestBrowser().json(profilePOST, "POST", "/api/game/me/profile", { json: { goldEarned: 5, islandLevel: 1, voyages: 1 } })).status).toBe(401);
    const me = await captain();
    expect((await me.browser.json(profilePOST, "POST", "/api/game/me/profile", { json: { goldEarned: 0, diamondsTotal: 2_000_000_000, islandLevel: 8, voyages: 12 } })).status).toBe(200);
    expect((await getDb().gameProfile.findUniqueOrThrow({ where: { userId: me.user.id } })).diamondsTotal).toBe(0n);
    await saveProfile(me.user.id, { goldEarned: 0, diamondsTotal: 900_000, islandLevel: 3, voyages: 12 });

    const top = await createUser({ name: "Anne Bonny" });
    const banned = await createUser({ isBanned: true });
    const zero = await createUser();
    await saveProfile(top.id, { goldEarned: 0, diamondsTotal: 1_500_000, islandLevel: 4, voyages: 20 });
    await saveProfile(banned.id, { goldEarned: 0, diamondsTotal: 9_000_000, islandLevel: 8, voyages: 99 });
    await saveProfile(zero.id, { goldEarned: 5_000, diamondsTotal: 0, islandLevel: 1, voyages: 0 });
    await createClan(top.id, clan());
    await createClan(me.user.id, clan({ name: "Sea Wolves", tag: "WOLF" }));
    await joinClan(banned.id, "WOLF");

    const players = await me.browser.json(leaderboardGET, "GET", "/api/game/leaderboard?type=players");
    expect(players.body.entries.map((e: { displayName: string }) => e.displayName)).toEqual(["Anne Bonny", me.user.name]);
    expect(players.body.entries[0]).toMatchObject({ rank: 1, diamonds: 1_500_000, islandLevel: 4, clanTag: "SALT", isYou: false });
    expect(players.body.entries[1]).toMatchObject({ rank: 2, isYou: true });
    // no account address is ever shown
    expect(JSON.stringify(players.body)).not.toContain(me.address);
    const standing = await me.browser.json(meGET, "GET", "/api/game/me");
    expect(standing.body.standing).toMatchObject({ diamonds: 900_000, islandLevel: 3, voyages: 12, rank: 2 });

    const clans = await new TestBrowser().json(leaderboardGET, "GET", "/api/game/leaderboard?type=clans");
    expect(clans.body.entries.map((c: { tag: string; score: number; members: number }) => [c.tag, c.score, c.members])).toEqual([
      ["SALT", 1_500_000, 1],
      ["WOLF", 900_000, 2], // the banned member's Diamonds don't count
    ]);
    // the clan list searches by name or tag
    const found = await new TestBrowser().json(clansGET, "GET", "/api/game/clans?q=wol");
    expect(found.body.clans.map((c: { tag: string }) => c.tag)).toEqual(["WOLF"]);
  });

  it("the weekly race counts each captain's own Diamonds for the week", async () => {
    const [a, b, banned] = [await createUser(), await createUser(), await createUser({ isBanned: true })];
    const at = Date.parse(GAME_CONFIG_V1.season.start) + 3_600_000; // the first week
    const week = seasonWeek(GAME_CONFIG_V1, at).week;
    await saveProfile(a.id, { goldEarned: 0, diamondsTotal: 5_000, diamondsWeekNo: week, diamondsWeek: 1_000, islandLevel: 2, voyages: 3 });
    await saveProfile(b.id, { goldEarned: 0, diamondsTotal: 1_400, diamondsWeekNo: week, diamondsWeek: 1_250, islandLevel: 2, voyages: 3 });
    await saveProfile(banned.id, { goldEarned: 0, diamondsTotal: 90_000, diamondsWeekNo: week, diamondsWeek: 90_000, islandLevel: 2, voyages: 3 });
    expect(await playerStanding(a.id)).toMatchObject({ diamonds: 5_000, rank: 1 });
    expect((await playerLeaderboard(1, a.id)).map((e) => e.diamonds)).toEqual([5_000, 1_400]);
    const board = await weeklyLeaderboard(1, a.id, at);
    expect(board.entries.map((e) => e.diamonds)).toEqual([1_250, 1_000]);
    expect(board.you).toMatchObject({ rank: 2, diamonds: 1_000 });
    expect(board.totalDiamonds).toBe(2_250);
  });

});
