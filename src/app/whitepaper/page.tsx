import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ROADMAP, RoadmapBadge } from "@/components/home/roadmap";
import { SiteFooter } from "@/components/home/site-footer";
import { SiteHeader } from "@/components/home/site-header";
import { AlertIcon, AnchorIcon, CheckIcon, CompassRose, GemIcon, ShieldIcon } from "@/components/ui/icons";
import { getPublicConfig } from "@/lib/public-config";
import { GAME_CONFIG_V1 } from "@/game/config/v1";

// The whitepaper: the game, Gold on Stellar and how sign-in works. The roadmap is the homepage's
// (components/home/roadmap.tsx), so the two never disagree.

export const metadata: Metadata = {
  title: "Whitepaper — War of Captains",
  description:
    "How War of Captains works: the pirate island tycoon on Stellar, its twelve ships, voyages and sea battles, the Gold token, passkey sign-in and the weekly Diamond race.",
};

const SECTIONS = [
  { id: "overview", title: "Overview" },
  { id: "game", title: "The game" },
  { id: "ships", title: "Ships and voyages" },
  { id: "battles", title: "Sea battles" },
  { id: "gold", title: "Gold and the economy" },
  { id: "stellar", title: "On Stellar" },
  { id: "fair-play", title: "Fair play and security" },
  { id: "roadmap", title: "Roadmap" },
  { id: "risks", title: "Risks and disclaimers" },
] as const;

const STATUS = [
  { label: "The game", value: "Live", live: true },
  { label: "Network", value: "Stellar Testnet", live: true },
  { label: "Gold token", value: "Testnet", live: true },
  { label: "Sign-in", value: "Passkey or Varial", live: true },
];

const BUILDINGS = [
  { name: "Captain's House", role: "Your island level. No building can rise above it." },
  { name: "Harbor", role: "Two berths per port, up to three ports — at most six ships." },
  { name: "Shipyard", role: "Builds your ships, one at a time." },
  { name: "Treasure Vault", role: "Holds your Gold and shows off your relics." },
  { name: "Lumber Camp", role: "Woodcutters bring Wood from the western forest." },
  { name: "Fishery", role: "Fishing boats land Food on the east beach." },
  { name: "Training Grounds", role: "Trains the pirate soldiers who crew your ships." },
  { name: "Homes", role: "Each home houses ten pirates." },
  { name: "Marketplace", role: "Trades Gold for Wood and Food." },
  { name: "Tavern", role: "Where pirate clans meet: clans and leaderboards." },
];

// the ship table, from the game's config
const BONUS = ["—", "+2 %", "+2.5 %", "+3 %", "+3.5 %", "+4 %", "+4.5 %", "+5 %", "+5.5 %", "+6 %", "+6.5 %", "+7 %"];
const SHIPS = Object.values(GAME_CONFIG_V1.ships).map((c, i) => ({
  name: c.name,
  price: `${(c.cost.gold ?? 0).toLocaleString("en-US")} Gold`,
  crew: c.crew,
  bonus: BONUS[i] ?? "—",
}));

const MISSIONS = [
  { name: "Rob the Passenger Packet", stars: 2, role: "Make her strike her colours, then come alongside and board her for the passengers' purses." },
  { name: "Attack the Treasure Galleon", stars: 4, role: "A plate-fleet galleon and her escort run for a navy port: sink or board her before she makes it." },
  { name: "Attack the King's Ship", stars: 5, role: "A royal ship of the line and her escort, flying the king's colours: the hardest fight at sea." },
];

const SHOT = [
  { name: "Round shot", role: "Holes the hull." },
  { name: "Chain shot", role: "Shreds the sails: the ship slows, and with no sails left she stops dead." },
  { name: "Grapeshot", role: "Cuts down the crew: the fewer hands, the slower the guns reload." },
  { name: "Fire shot", role: "Sets the ship ablaze; slower to load." },
];

const ROUTES = [
  { name: "Coastal Treasure Run", region: "The Shallows", hours: 2, unlock: "From the start" },
  { name: "Smugglers' Cove Run", region: "Smugglers' Coves", hours: 6, unlock: "From the start" },
  { name: "Open Sea Expedition", region: "The Wide Blue", hours: 8, unlock: "From the start" },
  { name: "Storm Coast Voyage", region: "The Storm Coast", hours: 12, unlock: "Island level 2" },
  { name: "Forgotten Isles Voyage", region: "The Forgotten Isles", hours: 24, unlock: "Island level 3" },
];

function Section({ index, id, title, children }: { index: number; id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 border-t border-gold/15 pt-12 first:border-0 first:pt-0">
      <p className="font-display text-sm font-bold tracking-[0.3em] text-gold/80">{String(index + 1).padStart(2, "0")}</p>
      <h2 id={`${id}-title`} className="mt-1 font-display text-2xl font-bold tracking-wide text-cream sm:text-3xl">
        {title}
      </h2>
      <div className="mt-5 space-y-4 text-base leading-relaxed text-mist [&_strong]:font-semibold [&_strong]:text-cream">{children}</div>
    </section>
  );
}

function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="space-y-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <CheckIcon className="mt-1 size-4 shrink-0 text-gold" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function WhitepaperPage() {
  // per-request render: the CSP nonce reaches Next's scripts, so the header's menu works
  await connection();
  const config = getPublicConfig();

  return (
    <>
      <SiteHeader />
      <main className="sea-bg relative isolate overflow-x-clip">
        <div className="map-texture absolute inset-0 -z-10 opacity-60" aria-hidden="true" />
        <CompassRose className="pointer-events-none absolute -right-40 top-24 -z-10 size-[36rem] animate-compass text-gold/[0.05]" />

        <header className="mx-auto max-w-6xl px-4 pb-12 pt-28 sm:px-6 sm:pt-32 lg:px-8">
          <p className="kicker">Whitepaper</p>
          <h1 className="mt-3 font-display text-4xl font-bold leading-tight tracking-wide sm:text-5xl lg:text-6xl">
            <span className="text-gold-gradient">War of Captains</span>
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-cream sm:text-xl">A pirate island tycoon on Stellar.</p>
          <p className="mt-2 text-sm text-mist">A living document — details may change.</p>
          <div className="divider-rope mt-6 w-40" aria-hidden="true" />
        </header>

        <div className="mx-auto grid max-w-6xl gap-10 px-4 pb-24 sm:px-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-14 lg:px-8">
          <nav aria-label="Contents" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-mist">Contents</p>
            <ol className="mt-3 grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-1">
              {SECTIONS.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="flex gap-2.5 rounded-lg px-2 py-1.5 text-cream/85 transition-colors hover:bg-white/5 hover:text-gold-bright">
                    <span className="font-display text-gold/70">{String(i + 1).padStart(2, "0")}</span>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <article className="panel min-w-0 space-y-12 px-5 py-10 sm:px-10 sm:py-12">
            <Section index={0} id="overview" title="Overview">
              <p>
                War of Captains is a <strong>pirate idle tycoon</strong>. You own one small island and grow it into a busy harbour: raise
                buildings, house and train a crew, build ships and send them on real-time treasure voyages that come home with loot.
                It is made for calm play — check in when you like; nothing punishes you for sleeping. When you want action, take the
                helm yourself in <strong>sea battles</strong> against the king&apos;s navy.
              </p>
              <p>
                War of Captains runs on <strong>Stellar</strong>. You sign in with a <strong>passkey</strong> — a Stellar
                smart account made for you, with no wallet and no fees — or with your own account in Varial. Signing in is free and moves
                nothing. The game&apos;s currency, <strong>Gold</strong>,
                is a Stellar token: bring it into your Vault to play, and take it back out to your own account.
              </p>
              <dl className="grid gap-3 sm:grid-cols-2">
                {STATUS.map((s) => (
                  <div key={s.label} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <dt className="text-xs font-bold uppercase tracking-[0.16em] text-mist">{s.label}</dt>
                    <dd className={`mt-1 font-display text-lg font-bold ${s.live ? "text-kelp" : "text-cream"}`}>{s.value}</dd>
                  </div>
                ))}
              </dl>
            </Section>

            <Section index={1} id="game" title="The game">
              <p>
                A new island starts bare: an old lighthouse on the islet and a ruined harbour. You restore the harbour, choose your
                first ship and then build the town yourself — <strong>you decide where every building stands</strong>, on a grid,
                turned in quarter steps; the Shipyard, the Fishery and new ports go on the shore, facing the sea.
              </p>
              <ul className="grid gap-3 sm:grid-cols-2">
                {BUILDINGS.map((b) => (
                  <li key={b.name} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                    <p className="font-display font-bold text-cream">{b.name}</p>
                    <p className="mt-0.5 text-sm">{b.role}</p>
                  </li>
                ))}
              </ul>
              <p>
                One building goes up at a time, in minutes, and upgrades cost Gold and Wood. Wood and Food come from your own camps,
                and the Marketplace trades Gold for both. Pirates live in your homes, train at the Training Grounds and crew your
                ships; a ship only sails with its crew.
              </p>
              <p>
                <strong>Pirate clans</strong> meet at the Tavern: any registered captain can found a clan for free, with up to 30
                captains. Leaderboards rank captains and clans.
              </p>
              <p>
                <strong>The weekly Diamond race:</strong> Gold tokens come in as Gold, one for one, to buy ships, build
                and upgrade. Voyages and Sea Battle treasure bring home Gold and Diamonds, and each week the captains with the most
                Diamonds top the leaderboard; the count starts again from zero the next week.
              </p>
            </Section>

            <Section index={2} id="ships" title="Ships and voyages">
              <p>
                Twelve ships, all available from the start — from a little Dinghy through a Xebec, a War Galley, a Junk and a Corsair
                Schooner to the <strong>Black Leviathan</strong>, a towering first-rate ship of the line with four gun decks. Each
                is a different type of ship and a small step up from the one before. A ship needs a berth, its crew and supplies to
                sail.
              </p>
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <caption className="sr-only">The twelve ships, their prices, crews and treasure bonuses</caption>
                  <thead>
                    <tr className="border-b border-gold/20 text-xs uppercase tracking-[0.16em] text-mist">
                      <th scope="col" className="px-4 py-3 font-bold">Ship</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Price</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Crew</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Treasure bonus</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SHIPS.map((s) => (
                      <tr key={s.name} className="border-b border-white/5 last:border-0">
                        <th scope="row" className="px-4 py-2.5 font-semibold text-cream">{s.name}</th>
                        <td className="px-4 py-2.5 text-right text-cream">{s.price}</td>
                        <td className="px-4 py-2.5 text-right">{s.crew} pirates</td>
                        <td className="px-4 py-2.5 text-right text-cream">{s.bonus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm">
                Every ship — the first one too — is bought with Gold, at the fixed prices above. A ship&apos;s share of a
                voyage&apos;s Diamonds follows its price, and from the Xebec on each class adds a treasure bonus on top, rising
                half a percent a ship to 7 % on the Black Leviathan.
              </p>
              <p>Voyages last <strong>real hours</strong>. Longer routes unlock as your island grows:</p>
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <caption className="sr-only">Voyage routes, their length and when they unlock</caption>
                  <thead>
                    <tr className="border-b border-gold/20 text-xs uppercase tracking-[0.16em] text-mist">
                      <th scope="col" className="px-4 py-3 font-bold">Route</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Length</th>
                      <th scope="col" className="px-4 py-3 text-right font-bold">Unlocks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ROUTES.map((r) => (
                      <tr key={r.name} className="border-b border-white/5 last:border-0">
                        <th scope="row" className="px-4 py-2.5 font-semibold text-cream">
                          {r.name}
                          <span className="block text-xs font-normal text-mist">{r.region}</span>
                        </th>
                        <td className="px-4 py-2.5 text-right text-cream">{r.hours} h</td>
                        <td className="px-4 py-2.5 text-right">{r.unlock}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Bullets
                items={[
                  <>Before you sail you see the loot ranges for your ship and the chance of every hazard.</>,
                  <>Squalls, navy patrols, storms, hidden reefs — even a kraken — can cost part of the hold and wear the hull; soldiers win some of it back.</>,
                  <>Ships bring home <strong>Gold</strong>, <strong>Diamonds</strong> and Wood, and sometimes relics and blueprints. Voyage Gold is game Gold: it stays in the game and can&apos;t be withdrawn.</>,
                  <>Voyages wear the hull a little and battles more; damage stays with a ship until she is repaired with Diamonds and Wood.</>,
                ]}
              />
            </Section>

            <Section index={3} id="battles" title="Sea battles">
              <p>
                Take the helm yourself and sail out of your harbour into <strong>the open sea</strong>: the Caribbean as it really lies,
                scaled to some 36 by 24 km — Florida, Cuba, Hispaniola, Jamaica and Puerto Rico, the Spanish Main and the coasts of
                Central America, the Bahamas, the Lesser Antilles and dozens of cays: mountains, forests and palm-fringed beaches,
                sea arches and rocks, Havana, Cartagena, Port Royal and other towns and navy forts — with shallows to run aground on,
                many minutes apart under full sail. Tap a mission or a place on the chart and you are there at
                once — or steer there yourself — and raise the spyglass to see who is out there before they see you. You sail the ships
                you own — the ones in your harbour. Navy patrols cruise five waters, from a green
                crew in the Shallows to the Admiral in the Forgotten Isles; <strong>they sail the same class as you</strong>, so a
                dearer ship never decides a fight — seamanship does. Press M for the chart, with every ship and mission on it.
              </p>
              <p>
                <strong>Missions</strong> sail ships that no player can buy — a passenger packet, a treasure galleon and the
                king&apos;s own ship of the line — each matched to your class:
              </p>
              <ul className="grid gap-3 sm:grid-cols-3">
                {MISSIONS.map((m) => (
                  <li key={m.name} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                    <p className="font-display font-bold text-cream">{m.name}</p>
                    <p className="text-xs text-gold" aria-label={`${m.stars} of 5 stars`}>
                      {"★".repeat(m.stars)}
                      {"☆".repeat(5 - m.stars)}
                    </p>
                    <p className="mt-0.5 text-sm">{m.role}</p>
                  </li>
                ))}
              </ul>
              <ul className="grid gap-3 sm:grid-cols-2">
                {SHOT.map((s) => (
                  <li key={s.name} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                    <p className="font-display font-bold text-cream">{s.name}</p>
                    <p className="mt-0.5 text-sm">{s.role}</p>
                  </li>
                ))}
              </ul>
              <p>
                Mines drop astern and fire barrels leave burning oil on the sea; bigger ships carry more of both. Damage shows on the
                ship — shot holes and scorched planks, torn sails, fewer hands on deck — until at no hull left she sinks.
              </p>
              <p>
                <strong>The Black Tide.</strong> Ten pirate lords split the Caribbean between them by a secret pact, each holding a
                Tide Seal: Saltjaw Crane in the Yucatán Channel, Red Annette in the Florida Straits, the Ortega twins in the Windward
                Passage, the traitor admiral Sir Edmund Harrow off Cartagena and more — each with a ship and a way of fighting of
                their own (mines, chain shot, grapeshot, the ram, fire, escorts). Beat them one at a time to take their seals; with
                nine broken, their founder Blackwater Morrow comes out of the storm beyond the Storm Coast.
              </p>
              <h3 className="pt-2 font-display text-lg font-bold text-cream">
                Surprise chests
              </h3>
              <p>
                A sunk navy ship, a finished mission, a beaten pirate lord or a taken harbour leaves a treasure chest floating on the
                sea. Sail over it to take it aboard: each holds <strong>Diamonds</strong> for the weekly race, up to{" "}
                300, and 100 game Gold for every Diamond; up to ten chests can be found a day. Tougher enemies give richer chests.
              </p>
              <p>
                <strong>Harbours.</strong> Every town and navy fort on the chart can be taken: bring its walls down and beat the 1 to
                3 ships that guard it. While you hold it, it pays a small daily tribute in Diamonds; a day later the crown sends ships
                to take it back, and you can sail in to defend it.
              </p>
            </Section>

            <Section index={4} id="gold" title="Gold and the economy">
              <p>
                In the game the currency is <strong>Gold</strong>, and Gold is a token on Stellar: <strong>1 Gold token is 1 Gold</strong>
                in your Vault. Bring Gold in from your account to buy ships, build, upgrade, refit and pay a voyage&apos;s supplies,
                and withdraw it back to your account whenever you like.
              </p>
              <Bullets
                items={[
                  <>Prices are fixed in Gold: they don&apos;t move with any market price.</>,
                  <>What you earn in the game is game <strong>Gold</strong> and <strong>Diamonds</strong>: every voyage brings some home, and so do Sea Battle chests and the tribute of the harbours you hold. Earned Gold is spent on your island and never withdrawn; Diamonds also pay for repairs.</>,
                  <>Only Gold you brought in can be withdrawn. There is no fee, and large withdrawals are checked before they are paid.</>,
                  <>
                    <strong>The weekly race:</strong> a leaderboard of the captains with the most Diamonds that week. The count
                    starts again from zero every week. There are no prizes.
                  </>,
                  <>On testnet, the Vault can send you test Gold once a day, so you can try everything. Test Gold has no value.</>,
                ]}
              />
            </Section>

            <Section index={5} id="stellar" title="On Stellar">
              <p>Two small Soroban contracts carry the game&apos;s on-chain side:</p>
              <ul className="grid gap-3 sm:grid-cols-2">
                <li className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <p className="flex items-center gap-2 font-display font-bold text-cream">
                    <GemIcon className="size-5 text-gold" /> Gold
                  </p>
                  <p className="mt-0.5 text-sm">
                    A fungible token with no decimals, so one token is one Gold. Deposits are transfers to the game&apos;s treasury, which the
                    server confirms on the network; withdrawals are transfers from it.
                  </p>
                </li>
                <li className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <p className="flex items-center gap-2 font-display font-bold text-cream">
                    <ShieldIcon className="size-5 text-teal-bright" /> Sign-in
                  </p>
                  <p className="mt-0.5 text-sm">
                    To sign in, your account authorizes a one-time challenge for war-of-captains. The server checks that authorization against the
                    network without submitting anything, so signing in is free and moves nothing.
                  </p>
                </li>
              </ul>
              <p>
                With a <strong>passkey</strong>, your account is a Stellar smart account whose only signer is your passkey: your
                fingerprint, face or PIN. The game opens it for you and pays its network fees. With <strong>Varial</strong>, you
                sign with your own Stellar account; its keys never leave the wallet.
              </p>
            </Section>

            <Section index={6} id="fair-play" title="Fair play and security">
              <Bullets
                items={[
                  <>War of Captains will never ask for a secret key or recovery phrase. Signing in is never a payment and moves nothing.</>,
                  <>Your island lives on the server: construction, voyages and their loot are resolved there, and the odds are shown before you sail.</>,
                  <>What a day of Sea Battles can bring home is capped, and the week&apos;s top results are reviewed.</>,
                  <>Only Gold you brought in can be withdrawn. Earned Gold and Diamonds stay in the game: Diamonds are the score for the weekly race and pay for repairs.</>,
                  <>Suspicious accounts are reviewed and can be banned.</>,
                  <>No email is collected.</>,
                ]}
              />
            </Section>

            <Section index={7} id="roadmap" title="Roadmap">
              <ol className="relative space-y-6 border-l border-gold/30 pl-6">
                {ROADMAP.map((r, i) => (
                  <li key={r.title} className="relative">
                    <span
                      className={`absolute -left-[2.03rem] top-0.5 grid size-5 place-items-center rounded-full border ${
                        r.status === "live" ? "border-kelp bg-kelp/20" : "border-gold/50 bg-abyss"
                      }`}
                      aria-hidden="true"
                    >
                      {r.status === "live" ? <CheckIcon className="size-3 text-kelp" /> : null}
                    </span>
                    <p className="flex flex-wrap items-center gap-2 font-display font-bold text-cream">
                      {i + 1}. {r.title}
                      <RoadmapBadge status={r.status} />
                    </p>
                    {r.target ? <p className="mt-1 text-sm font-semibold text-gold-bright">{r.target}</p> : null}
                    <p className="mt-1 text-sm">{r.body}</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm marker:text-gold/60">
                      {r.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </Section>

            <Section index={8} id="risks" title="Risks and disclaimers">
              <div className="rounded-xl border border-blood/40 bg-blood/[0.08] p-5">
                <p className="flex items-center gap-2 font-display font-bold text-cream">
                  <AlertIcon className="size-5 text-blood" /> Please read before you take part
                </p>
                <ul className="mt-3 space-y-2 text-sm [&_li]:ml-5 [&_li]:list-disc">
                  <li>Nothing here is financial, investment, legal or tax advice, an offer to sell, or a solicitation to buy anything.</li>
                  <li>Features and their timing may change or never launch. Testnet tokens have no value.</li>
                  <li>Digital assets are risky. Their value can fall to zero; smart contracts, wallets and networks can fail.</li>
                  <li>Laws differ by country and may limit or forbid taking part where you live. You are responsible for following them.</li>
                </ul>
              </div>
              <p className="text-sm">
                The{" "}
                <Link href="/terms" className="font-semibold text-gold-bright underline underline-offset-2">
                  Terms
                </Link>
                {" "}and the{" "}
                <Link href="/privacy" className="font-semibold text-gold-bright underline underline-offset-2">
                  Privacy Notice
                </Link>{" "}
                apply to the site.
              </p>
            </Section>

            <div className="flex flex-col items-center gap-3 border-t border-gold/15 pt-10 text-center">
              <ShieldIcon className="size-7 text-gold" />
              <p className="font-display text-xl font-bold text-cream">Ready to set sail?</p>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Link href="/play" className="btn btn-gold px-8">
                  <AnchorIcon className="size-5" /> Play Game
                </Link>
                <a href="#overview" className="btn btn-ghost px-8">
                  Back to top
                </a>
              </div>
            </div>
          </article>
        </div>
      </main>
      <SiteFooter projectXUrl={config.projectXUrl} />
    </>
  );
}
