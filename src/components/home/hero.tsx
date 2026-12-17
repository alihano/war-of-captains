import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { CheckIcon, CompassIcon, CompassRose, CrownIcon, GemIcon } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/reveal";
import { RoadmapSection } from "@/components/home/roadmap";
import { IslandStage } from "@/components/home/voyage/island-stage";
import { StoryRow } from "@/components/home/voyage/story-row";
import { Waves } from "@/components/home/waves";

const ART_ALT =
  "War of Captains key art: a black-sailed pirate ship with a skull-and-crossbones flag riding the waves at golden sunset, beneath the golden WAR OF CAPTAINS wordmark";

/**
 * #home. First the key-art hero: the wide banner, its baked-in logo the brand moment. From md up the headline overlaps
 * its darkened sea; on phones the middle of it is shown. Then the 3D story: the game's island stays on screen and moves
 * as the page scrolls through an intro, the roadmap (roadmap.tsx, over the 3D, which moves behind it), the island, the
 * fleet and Gold on Stellar, each chapter with its own camera shot (voyage/director.ts), and an outro into the game. A
 * poster of the first shot shows until the live island fades in, and stays on devices without it.
 */
export function Hero() {
  const common = { alt: "", sizes: "100vw", quality: 75 };
  const {
    props: { srcSet: wide },
  } = getImageProps({ ...common, src: "/brand/hero-island.jpg", width: 1920, height: 1080 });
  const {
    props: { srcSet: tall, ...poster },
  } = getImageProps({ ...common, src: "/brand/hero-island-portrait.jpg", width: 1080, height: 1920 });

  return (
    <section id="home" aria-labelledby="hero-title" className="relative isolate overflow-x-clip bg-abyss">
      <div data-hero-art="" className="relative isolate overflow-hidden">
        <div className="relative pt-16 md:pt-0">
          <div className="absolute inset-0 bg-[radial-gradient(70%_45%_at_50%_30%,rgb(212_166_76/0.16),transparent_70%)] md:hidden" aria-hidden="true" />
          {/* on phones cropped to its middle, so the picture is about twice the screen's width */}
          <Image
            src="/brand/war-of-captains-banner.png"
            alt={ART_ALT}
            width={2172}
            height={724}
            sizes="(min-width: 768px) 100vw, 200vw"
            quality={80}
            priority
            className="relative aspect-[3/2] w-full object-cover object-[50%_40%] [mask-image:linear-gradient(to_bottom,transparent,#000_8%,#000_82%,transparent)] md:aspect-[3/1] md:max-h-[76vh] md:min-h-[22rem] md:object-[50%_38%] md:[mask-image:none]"
          />
          <div className="absolute inset-x-0 top-0 hidden h-36 bg-gradient-to-b from-abyss/85 to-transparent md:block" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 hidden h-[58%] bg-gradient-to-b from-transparent via-abyss/70 to-abyss md:block" aria-hidden="true" />
          <div className="absolute inset-0 hidden bg-[radial-gradient(ellipse_at_center,transparent_55%,rgb(2_15_30/0.55)_100%)] md:block" aria-hidden="true" />
        </div>

        <CompassRose className="pointer-events-none absolute -right-24 bottom-10 hidden size-[26rem] animate-compass text-gold/[0.06] lg:block" />

        <div className="relative z-10 mx-auto max-w-4xl px-4 pb-24 text-center sm:px-6 md:-mt-28 lg:-mt-36 lg:pb-32">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <p className="inline-flex items-center gap-2 rounded-full border border-gold/50 bg-abyss/70 px-4 py-1.5 text-[min(3.2vw,0.75rem)]/4 font-bold uppercase tracking-[0.16em] text-gold-bright shadow-glow backdrop-blur sm:text-sm">
              <GemIcon className="size-4" />
              Now on Stellar Testnet
            </p>
          </div>

          {/* on phones the sizes follow the screen's width, so each sentence stays on one line */}
          <h1 id="hero-title" className="mt-6 font-display text-[min(8vw,2.1rem)] font-bold leading-[1.12] tracking-wide sm:text-5xl lg:text-6xl">
            <span className="block text-cream">Build Your Island.</span>
            <span className="block text-teal-bright">Explore the Seas.</span>
            <span className="block text-gold-gradient">Hunt for Treasure.</span>
          </h1>

          <p className="mx-auto mt-5 max-w-xl text-[min(4.9vw,1.125rem)]/7 text-mist sm:text-xl">
            A pirate idle tycoon on Stellar. <span className="whitespace-nowrap font-semibold text-cream">Sign in with a passkey.</span>
          </p>

          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/play" className="btn btn-gold w-full px-8 text-base sm:w-auto">
              Play Game
            </Link>
            <a href="#demo" className="btn btn-ghost w-full bg-abyss/60 px-8 text-base sm:w-auto">
              Watch the demo
            </a>
          </div>

          <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-mist" aria-label="About the game">
            {["Plays in your browser", "Passkey or Varial", "No fee to sign in"].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <CheckIcon className="size-4 text-kelp" />
                {t}
              </li>
            ))}
          </ul>

          {/* nothing of the film is downloaded until it is played; its words are on screen (there is no speech) */}
          <figure id="demo" className="mt-14 scroll-mt-24">
            <video
              controls
              playsInline
              preload="none"
              poster="/brand/demo-poster.jpg"
              width={1920}
              height={1080}
              aria-label="War of Captains demo video"
              className="aspect-video h-auto w-full rounded-2xl border border-gold/40 bg-abyss shadow-[0_30px_80px_-20px_rgb(0_0_0/0.7)]"
            >
              <source src="/brand/demo.mp4" type="video/mp4" />
              <a href="/brand/demo.mp4">Download the demo video</a>
            </video>
            <figcaption className="mt-3 text-sm text-mist">From a passkey to a sea battle in under two minutes.</figcaption>
          </figure>
        </div>

        <Waves className="absolute inset-x-0 bottom-0 z-0" />
      </div>

      {/* the 3D story: the stage is held on screen while the intro, the roadmap and the chapters scroll past */}
      <div data-voyage="" className="relative">
        <div className="sticky top-0 h-lvh overflow-hidden">
          <picture>
            <source media="(min-aspect-ratio: 4/5)" srcSet={wide} sizes="100vw" />
            <img {...poster} srcSet={tall} alt="" loading="eager" className="absolute inset-0 size-full object-cover" />
          </picture>
          <IslandStage />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-abyss/80 to-transparent" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-abyss/70 to-transparent" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgb(2_15_30/0.5)_100%)]" aria-hidden="true" />
        </div>

        <div className="pointer-events-none relative z-10 -mt-[100lvh]">
          {/* the menu's "3D View" lands here, at the top of the stage: the negative margin cancels the page's scroll padding */}
          <div
            id="game-3d"
            data-chapter="intro"
            className="relative flex min-h-svh scroll-mt-[-5.5rem] flex-col justify-center px-4 py-28 text-center sm:px-6 lg:px-8 lg:text-left"
          >
            <div
              className="absolute inset-0 -z-10 bg-[radial-gradient(80%_55%_at_50%_50%,rgb(2_15_30/0.6),transparent_80%)] lg:bg-[linear-gradient(90deg,rgb(2_15_30/0.72)_0%,rgb(2_15_30/0.4)_38%,transparent_62%)]"
              aria-hidden="true"
            />
            <Reveal className="pointer-events-auto mx-auto w-full max-w-6xl">
              <p className="kicker">A first look</p>
              <h2 className="mt-3 font-display text-4xl font-bold leading-tight tracking-wide drop-shadow-[0_4px_24px_rgb(2_15_30/0.8)] sm:text-5xl lg:text-6xl">
                <span className="text-gold-gradient">The game in 3D</span>
              </h2>
              <p className="mx-auto mt-5 max-w-xl text-lg text-cream/90 lg:mx-0">Scroll on for the roadmap, the island, the fleet and Gold on Stellar.</p>
            </Reveal>

            <a
              href="#roadmap"
              className="pointer-events-auto absolute bottom-8 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-cream/80 hover:text-gold-bright"
            >
              Scroll to set sail
              <span className="grid h-9 w-6 justify-center rounded-full border-2 border-current pt-1.5" aria-hidden="true">
                <span className="block h-2 w-1 animate-bounce rounded-full bg-current motion-reduce:animate-none" />
              </span>
            </a>
          </div>

          {/* over the island, which drifts from the intro's shot towards the first chapter's as the roadmap scrolls by */}
          <RoadmapSection />

          {/* wide screens (xl): the three cards side by side, pinned to the bottom while the camera visits each one's shot */}
          <StoryRow className="relative xl:h-[260svh]">
            <div className="xl:sticky xl:top-0 xl:flex xl:h-svh xl:flex-col xl:justify-end xl:pb-16">
              <div className="xl:mx-auto xl:grid xl:w-full xl:max-w-7xl xl:grid-cols-3 xl:gap-5 xl:px-8 2xl:max-w-[100rem] 2xl:gap-6">
                <Chapter id="island" index={1} side="left" kicker="The island" title="Build your island" badge="Live">
                  <p>
                    Start with one small island and grow it into a busy harbour. Raise buildings, house and train a crew, and level up your
                    Captain&apos;s House — no building rises above it.
                  </p>
                  <Chips
                    label="Buildings"
                    items={["Captain's House", "Harbor", "Shipyard", "Treasure Vault", "Lumber Camp", "Fishery", "Training Grounds", "Marketplace", "Tavern"]}
                  />
                </Chapter>

                <Chapter id="fleet" index={2} side="left" kicker="The fleet" title="Command your fleet" badge="Live">
                  <p>
                    Twelve ships, from the Dinghy to the Black Leviathan, a four-decker ship of the line. Send them on real-time treasure voyages and
                    they come home with loot — or take the helm on the open sea: hunt treasure galleons, rob passenger ships, fight the king&apos;s navy.
                  </p>
                  <Chips
                    label="Ships"
                    items={["Dinghy", "Xebec", "Sloop", "War Galley", "Brigantine", "Junk", "Galleon", "Corsair Schooner", "Ghost Vessel", "War Galleon", "Royal Man-o'-War", "Black Leviathan"]}
                  />
                  <p className="mt-3 flex items-center gap-2 text-xs text-cream sm:mt-4 sm:text-sm">
                    <CompassIcon className="size-4 shrink-0 text-teal-bright" />
                    Voyages of 2 to 24 hours, from the Shallows to the Forgotten Isles.
                  </p>
                </Chapter>

                <Chapter id="stellar" index={3} side="right" kicker="Gold on Stellar" title="Your Gold, your account" badge="Testnet">
                  <p>
                    Sign in with a <strong className="text-cream">passkey</strong> — your fingerprint, face or PIN — and a Stellar smart account is opened for
                    you, fees paid. Or use <strong className="text-cream">Varial</strong>.
                  </p>
                  <p className="mt-3">
                    Gold is a token on Stellar: bring it into your Vault to build and buy ships, and take it back out to your own account.
                  </p>
                  <Link href="/whitepaper#gold" className="mt-4 inline-flex items-center gap-2 font-semibold text-gold-bright underline-offset-4 hover:underline">
                    <CrownIcon className="size-4" /> Read the whitepaper
                  </Link>
                </Chapter>
              </div>
            </div>
          </StoryRow>

          <div data-chapter="outro" className="relative flex min-h-svh flex-col items-center justify-center px-4 pb-32 pt-12 text-center sm:px-6">
            <Reveal className="pointer-events-auto mx-auto max-w-2xl rounded-[2rem] bg-[radial-gradient(closest-side,rgb(2_15_30/0.9),rgb(2_15_30/0.7)_65%,transparent)] px-6 py-12 sm:px-16">
              <Image
                src="/brand/war-of-captains-logo.png"
                alt="War of Captains logo: a round emblem with a captain’s tricorn over crossed cutlasses and a ship’s wheel, above the golden WAR OF CAPTAINS wordmark"
                width={1024}
                height={1024}
                sizes="(min-width: 640px) 18rem, 14rem"
                className="mx-auto w-56 [mask-image:radial-gradient(closest-side,#000_72%,transparent)] sm:w-72"
              />
              <h2 className="mt-2 font-display text-3xl font-bold tracking-wide sm:text-5xl">
                <span className="text-gold-gradient">The seas are open</span>
              </h2>
              <p className="mx-auto mt-4 max-w-lg text-lg text-cream/90">
                Build your island, launch your fleet and set sail — the game is live.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href="/play" className="btn btn-gold w-full px-8 text-base sm:w-auto">
                  Play Game
                </Link>
                <Link href="/whitepaper" className="btn btn-ghost w-full bg-abyss/60 px-8 text-base sm:w-auto">
                  Read the Whitepaper
                </Link>
              </div>
            </Reveal>
            <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-midnight" aria-hidden="true" />
            <Waves className="absolute inset-x-0 bottom-0" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Chapter({
  id,
  index,
  side,
  kicker,
  title,
  badge,
  children,
}: {
  id: string;
  index: number;
  side: "left" | "right";
  kicker: string;
  title: string;
  badge: string;
  children: React.ReactNode;
}) {
  return (
    // stacked: chapters a little shorter than the screen, so as one card is read the next rises into view; side by side
    // (xl): a cell of the pinned row, dimmed (data-dim, story-row.tsx) while another card's shot is on screen
    <div
      id={id}
      data-chapter={id}
      className="flex min-h-[80svh] items-end px-4 py-8 transition-[filter,scale] duration-500 sm:min-h-[68svh] sm:items-center sm:px-6 xl:min-h-0 xl:items-stretch xl:p-0 xl:data-[dim]:scale-[0.97] xl:data-[dim]:brightness-[0.45] xl:data-[dim]:saturate-50"
    >
      <div className="mx-auto w-full max-w-6xl xl:flex xl:max-w-none">
        <Reveal
          as="article"
          className={`pointer-events-auto w-full max-w-md rounded-2xl border border-gold/25 bg-abyss/[0.88] p-5 text-sm shadow-[0_30px_80px_-20px_rgb(0_0_0/0.7)] sm:p-8 sm:text-base xl:max-w-none xl:p-7 xl:text-sm 2xl:p-9 2xl:text-base ${side === "right" ? "sm:ml-auto xl:ml-0" : ""}`}
        >
          <p className="kicker flex items-center gap-2">
            <span className="font-display text-base text-gold">{String(index).padStart(2, "0")}</span>
            {kicker}
            <span className="ml-auto rounded-full border border-teal/50 bg-teal/10 px-2.5 py-0.5 text-[10px] tracking-wider text-teal-bright">{badge}</span>
          </p>
          <h2 id={`${id}-title`} className="mt-2 font-display text-2xl font-bold tracking-wide sm:mt-3 sm:text-4xl xl:text-3xl 2xl:text-4xl">
            <span className="text-gold-gradient">{title}</span>
          </h2>
          <div className="divider-rope mt-3 w-32 sm:mt-4" aria-hidden="true" />
          <div className="mt-3 leading-relaxed text-mist sm:mt-4">{children}</div>
        </Reveal>
      </div>
    </div>
  );
}

function Chips({ label, items }: { label: string; items: string[] }) {
  return (
    <ul className="mt-4 flex flex-wrap gap-1.5 sm:mt-5 sm:gap-2" aria-label={label}>
      {items.map((t) => (
        <li key={t} className="rounded-full border border-gold/30 bg-gold/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-parchment sm:px-3 sm:py-1 sm:text-xs">
          {t}
        </li>
      ))}
    </ul>
  );
}
