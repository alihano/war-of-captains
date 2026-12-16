import { CheckIcon, CompassIcon } from "@/components/ui/icons";
import { SectionHeading } from "@/components/home/sections";
import { Reveal } from "@/components/ui/reveal";

export interface RoadmapPhase {
  title: string;
  /** live today, the next step, or planned */
  status: "live" | "next" | "planned";
  /** an announced target, if there is one */
  target?: string;
  body: string;
  items: string[];
}

/**
 * The roadmap, on the homepage over the 3D story and shared with the whitepaper so the two never disagree. The items are
 * plans, not promises — nothing here is a date, a price or a return.
 */
export const ROADMAP: RoadmapPhase[] = [
  {
    title: "The game on Stellar Testnet",
    status: "live",
    body: "The full game in your browser, with passkey sign-in and the Gold token on Stellar Testnet.",
    items: [
      "Passkey smart accounts, or Varial",
      "Gold deposits and withdrawals",
      "Twelve ships, five voyage routes and the Sea Battle",
      "Pirate clans and the weekly Diamond race",
      "Test Gold once a day from the Vault",
    ],
  },
  {
    title: "Mainnet",
    status: "next",
    body: "Gold and the game move to Stellar mainnet after a security review of the contracts and the treasury.",
    items: ["A security review before anything switches on", "Contract addresses published in the project's README"],
  },
  {
    title: "On-chain trading",
    status: "planned",
    body: "Captains trade with one another through a Soroban marketplace contract.",
    items: ["Player-to-player trades settled in Gold", "Ownership of islands and ships recorded on chain"],
  },
  {
    title: "Beyond",
    status: "planned",
    body: "The seas keep growing, shaped by what the crews ask for.",
    items: [
      "Seasonal events and limited-time voyages",
      "Battles between captains and clan wars",
      "New regions, islands and ships",
      "Sails, flags and island themes",
      "More languages",
    ],
  },
];

export const ROADMAP_STATUS: Record<RoadmapPhase["status"], string> = { live: "Live now", next: "Up next", planned: "Planned" };

const BADGE: Record<RoadmapPhase["status"], string> = {
  live: "border-kelp/50 bg-kelp/15 text-kelp",
  next: "border-gold/60 bg-gold/15 text-gold-bright",
  planned: "border-teal/50 bg-teal/10 text-teal-bright",
};

const CARD: Record<RoadmapPhase["status"], string> = {
  live: "border-kelp/45 bg-[#0a1d27]/90",
  next: "border-gold/55 bg-[#111a21]/90",
  planned: "border-gold/25 bg-abyss/85",
};

export function RoadmapBadge({ status }: { status: RoadmapPhase["status"] }) {
  return (
    <span className={`inline-block rounded-full border px-2.5 py-0.5 font-sans text-[11px] font-bold uppercase tracking-wider ${BADGE[status]}`}>
      {ROADMAP_STATUS[status]}
    </span>
  );
}

/** The phase's marker on the course line: a tick when live, a beacon for the next step, its number when planned. */
function Marker({ phase, n, className }: { phase: RoadmapPhase; n: number; className: string }) {
  if (phase.status === "live") {
    return (
      <span className={`grid size-9 place-items-center rounded-full border-2 border-kelp bg-abyss text-kelp ${className}`} aria-hidden="true">
        <CheckIcon className="size-4" />
      </span>
    );
  }
  if (phase.status === "next") {
    return (
      <span className={`grid size-9 place-items-center ${className}`} aria-hidden="true">
        <span className="absolute inset-0 animate-ping rounded-full bg-gold/30 motion-reduce:animate-none" />
        <span className="relative grid size-9 place-items-center rounded-full border-2 border-gold-bright bg-gold font-display text-sm font-bold text-ink">{n}</span>
      </span>
    );
  }
  return (
    <span className={`grid size-9 place-items-center rounded-full border-2 border-gold/50 bg-abyss font-display text-sm font-bold text-gold ${className}`} aria-hidden="true">
      {n}
    </span>
  );
}

/**
 * The homepage roadmap, in the 3D story (hero.tsx) over the island: a course line with one card per phase — down the left
 * on phones, down the middle on wide screens with the cards on alternate sides, each overlapping its neighbour by half
 * (every card spans two grid rows). Not a chapter: the camera drifts between the intro's shot and the island's beneath it.
 */
export function RoadmapSection() {
  return (
    <section id="roadmap" aria-labelledby="roadmap-title" className="pointer-events-auto relative isolate overflow-hidden py-24 sm:py-28 lg:py-32">
      <div
        className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,transparent,rgb(2_15_30/0.62)_10%,rgb(2_15_30/0.62)_90%,transparent)]"
        aria-hidden="true"
      />
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal className="flex justify-center text-center drop-shadow-[0_4px_24px_rgb(2_15_30/0.9)] [&_.divider-rope]:mx-auto">
          <SectionHeading kicker="Roadmap" title="Charting the Course" id="roadmap-title">
            <p className="text-balance">From the testnet to the open seas: what we are building, step by step.</p>
          </SectionHeading>
        </Reveal>

        <ol className="relative mt-14 grid gap-6 before:absolute before:inset-y-0 before:left-[calc(1.125rem-1px)] before:w-0.5 before:rounded-full before:bg-gradient-to-b before:from-kelp/80 before:via-gold/50 before:to-gold/0 lg:grid-cols-2 lg:gap-x-20 lg:gap-y-0 lg:before:left-[calc(50%-1px)]">
          {ROADMAP.map((p, i) => {
            const left = i % 2 === 0;
            return (
              <li
                key={p.title}
                style={{ "--row": i + 1 } as React.CSSProperties}
                className={`relative pl-12 lg:pl-0 lg:py-3 lg:[grid-row:var(--row)/span_2] ${left ? "lg:col-start-1" : "lg:col-start-2"}`}
              >
                <Marker
                  phase={p}
                  n={i + 1}
                  className={`absolute left-0 top-5 z-10 ${left ? "lg:left-auto lg:-right-10 lg:translate-x-1/2" : "lg:-left-10 lg:-translate-x-1/2"} lg:top-8`}
                />
                <Reveal delay={60}>
                  <article className={`rounded-2xl border p-5 sm:p-6 ${CARD[p.status]}`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <h3 className="font-display text-xl font-bold text-cream sm:text-2xl">{p.title}</h3>
                      <RoadmapBadge status={p.status} />
                    </div>
                    {p.target ? (
                      <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-gold-bright">
                        <CompassIcon className="size-4 shrink-0" />
                        {p.target}
                      </p>
                    ) : null}
                    <p className="mt-3 text-sm leading-relaxed text-mist sm:text-base">{p.body}</p>
                    <ul className="mt-4 grid gap-x-5 gap-y-2 text-sm text-cream/90 sm:grid-cols-2 lg:grid-cols-1">
                      {p.items.map((item) => (
                        <li key={item} className="flex gap-2">
                          {p.status === "live" ? (
                            <CheckIcon className="mt-0.5 size-4 shrink-0 text-kelp" />
                          ) : (
                            <span className="mt-[0.45rem] size-1.5 shrink-0 rotate-45 bg-gold/70" aria-hidden="true" />
                          )}
                          {item}
                        </li>
                      ))}
                    </ul>
                  </article>
                </Reveal>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
