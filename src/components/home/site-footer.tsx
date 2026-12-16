import Link from "next/link";
import { Wordmark } from "@/components/home/site-header";
import { XLogo } from "@/components/ui/icons";

export function SiteFooter({ projectXUrl }: { projectXUrl: string | null }) {
  return (
    <footer className="border-t border-gold/20 bg-abyss">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-md">
            <Wordmark />
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold">
            <Link href="/whitepaper" className="text-cream hover:text-gold-bright">
              Whitepaper
            </Link>
            <Link href="/#faq" className="text-cream hover:text-gold-bright">
              FAQ
            </Link>
            <Link href="/privacy" className="text-cream hover:text-gold-bright">
              Privacy Notice
            </Link>
            <Link href="/terms" className="text-cream hover:text-gold-bright">
              Terms
            </Link>
            {projectXUrl ? (
              <a href={projectXUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-cream hover:text-gold-bright">
                <XLogo className="size-3.5" /> Follow on X
              </a>
            ) : null}
          </nav>
        </div>
        <div className="divider-rope mt-10 opacity-60" aria-hidden="true" />
        <p className="mt-6 text-xs text-mist/80">© {new Date().getFullYear()} War of Captains. All rights reserved.</p>
      </div>
    </footer>
  );
}
