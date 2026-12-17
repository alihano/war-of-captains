import Link from "next/link";
import { SectionHeading } from "@/components/home/sections";
import { Reveal } from "@/components/ui/reveal";

type Answer = { text: string; link?: { href: string; label: string; external?: boolean } };
interface Faq {
  q: string;
  a: Answer[];
}

/**
 * The homepage FAQ. Every answer restates what the terms, the privacy notice and the whitepaper already say — keep it in
 * sync with them; no dates, prices or promises.
 */
function faqs(projectXUrl: string | null): Faq[] {
  const onX = projectXUrl ? { href: projectXUrl, label: "Follow War of Captains on X", external: true } : undefined;
  return [
    {
      q: "What is War of Captains?",
      a: [
        {
          text: "A pirate idle tycoon on Stellar: you grow one small island into a busy harbour, build a fleet of up to twelve kinds of ship, send it on real-time treasure voyages and fight sea battles against the navy. It plays in your browser.",
          link: onX,
        },
      ],
    },
    {
      q: "What do I need to play?",
      a: [
        {
          text: "A device with a passkey: your fingerprint, face or PIN. Creating a captain opens a Stellar smart account for you, and the game pays its fees. If you already use Varial (formerly Freighter), you can sign in with it instead. On testnet the Vault sends you test Gold once a day.",
          link: { href: "/play", label: "Play the game" },
        },
      ],
    },
    {
      q: "Is signing in safe?",
      a: [
        {
          text: "Signing in proves you control the account by signing a one-time challenge. It is not a payment, moves nothing and gives no access to your funds. War of Captains will never ask for a secret key or recovery phrase — anyone who does is not us.",
        },
      ],
    },
    {
      q: "What is Gold?",
      a: [
        {
          text: "Gold is the game's currency and a token on Stellar: 1 Gold token is 1 Gold in your Vault. Bring Gold in from your account to build and buy ships, and take it back out to your account. Voyages and battles also pay Gold inside the game; that Gold stays in the game and can't be withdrawn.",
          link: { href: "/whitepaper#gold", label: "Gold in the whitepaper" },
        },
      ],
    },
    {
      q: "Is it on testnet?",
      a: [
        {
          text: "Yes. War of Captains runs on the Stellar testnet for now: test Gold has no value, and the Vault has a button that sends you some once a day so you can try everything.",
        },
      ],
    },
    {
      q: "Can I play now?",
      a: [
        {
          text: "Yes: build your island, buy ships, send them on voyages and fight in the Sea Battle.",
          link: { href: "/play", label: "Play the game" },
        },
      ],
    },
  ];
}

export function FaqSection({ projectXUrl, nonce }: { projectXUrl: string | null; nonce?: string }) {
  const items = faqs(projectXUrl);
  // structured data for search engines, from the same answers
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a.map((p) => p.text).join(" ") } })),
  };
  return (
    <section id="faq" aria-labelledby="faq-title" className="sea-bg relative isolate overflow-x-clip py-20 sm:py-24 lg:py-28">
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <div className="map-texture absolute inset-0 -z-10 opacity-60" aria-hidden="true" />
      <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16 lg:px-8">
        <Reveal className="lg:sticky lg:top-28 lg:self-start">
          <SectionHeading kicker="Questions" title="Frequently Asked Questions" id="faq-title">
            <p>
              Everything about the game, Gold and signing in.
              {projectXUrl ? (
                <>
                  {" "}
                  Still curious?{" "}
                  <a href={projectXUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-gold-bright underline-offset-4 hover:underline">
                    Ask us on X
                  </a>
                  .
                </>
              ) : null}
            </p>
          </SectionHeading>
        </Reveal>
        <div className="space-y-3">
          {items.map((f, i) => (
            <Reveal key={f.q} delay={Math.min(i, 6) * 60}>
              <details className="faq group rounded-2xl border border-gold/20 bg-white/[0.03] transition-colors open:border-gold/50 open:bg-gold/[0.05] hover:border-gold/40">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 font-display text-base font-bold text-cream sm:text-lg [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-full border border-gold/40 text-xl leading-none text-gold transition-transform duration-300 group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <div className="space-y-3 px-5 pb-5 leading-relaxed text-mist">
                  {f.a.map((p) => (
                    <p key={p.text}>
                      {p.text}
                      {p.link ? (
                        <>
                          {" "}
                          {p.link.external ? (
                            <a href={p.link.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-gold-bright underline-offset-4 hover:underline">
                              {p.link.label}
                            </a>
                          ) : (
                            <Link href={p.link.href} className="font-semibold text-gold-bright underline-offset-4 hover:underline">
                              {p.link.label}
                            </Link>
                          )}
                        </>
                      ) : null}
                    </p>
                  ))}
                </div>
              </details>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
