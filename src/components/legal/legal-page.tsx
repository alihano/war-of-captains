import Link from "next/link";
import { Wordmark } from "@/components/home/site-header";

/** Shared layout for the Privacy Notice and Terms (parchment document on the dark sea). */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="sea-bg min-h-dvh">
      <header className="border-b border-gold/20 bg-abyss/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link href="/" aria-label="War of Captains home">
            <Wordmark />
          </Link>
          <Link href="/play" className="btn btn-ghost btn-sm">
            Play Game
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
        <article className="parchment rounded-2xl px-6 py-10 sm:px-12 sm:py-14">
          <h1 className="font-display text-3xl font-bold tracking-wide text-ink sm:text-4xl">{title}</h1>
          <p className="mt-2 text-sm font-semibold text-[#5b4320]">Last updated: {updated}</p>
          <div className="legal-body mt-8 space-y-5 text-[0.95rem] leading-relaxed text-[#2a2115] [&_a]:font-semibold [&_a]:text-[#6b3f0d] [&_a]:underline [&_h2]:mt-10 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_strong]:text-ink [&_ul]:space-y-1.5">
            {children}
          </div>
        </article>
      </main>
    </div>
  );
}
