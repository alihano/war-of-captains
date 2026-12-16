"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CloseIcon, MenuIcon } from "@/components/ui/icons";

// Root-relative links so the header works on every page (the whitepaper too). In page order: the homepage's sections
// top to bottom — the 3D story, the roadmap over it — then the Whitepaper; Play is the gold button at the end. The bar
// shows from lg; below that everything is in the menu.
const NAV: { href: string; label: string }[] = [
  { href: "/#home", label: "Home" },
  { href: "/#game-3d", label: "3D View" },
  { href: "/#roadmap", label: "Roadmap" },
  { href: "/#faq", label: "FAQ" },
  { href: "/whitepaper", label: "Whitepaper" },
];

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <Image src="/brand/war-of-captains-emblem.png" alt="" width={36} height={36} className="size-9 rounded-full" priority />
      <span className="font-display text-lg font-extrabold tracking-[0.14em] sm:text-xl">
        <span className="text-gold-gradient">WAR OF CAPTAINS</span>
      </span>
    </span>
  );
}

/** wide: the bar spans a wider layout. */
export function SiteHeader({ wide = false }: { wide?: boolean } = {}) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,box-shadow] duration-300 ${
        scrolled || open
          ? "bg-midnight/95 shadow-[0_1px_0_rgb(212_166_76/0.25),0_10px_30px_-10px_rgb(0_0_0/0.6)]"
          : "bg-gradient-to-b from-abyss/90 via-abyss/50 to-transparent"
      }`}
    >
      <Link href="/play" className="sr-only-focusable absolute left-4 top-3 z-50 rounded bg-gold px-3 py-2 font-semibold text-ink">
        Skip to the game
      </Link>
      <div className={`mx-auto flex h-16 ${wide ? "max-w-[112rem] lg:px-20" : "max-w-6xl lg:px-8"} items-center justify-between px-4 sm:h-[4.5rem] sm:px-6`}>
        <Link href="/#home" aria-label="War of Captains home" className="rounded-full">
          <Wordmark />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex xl:gap-1">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={pathname === n.href ? "page" : undefined}
              className="whitespace-nowrap rounded-full px-2.5 py-2 text-sm font-semibold xl:px-4 text-cream/90 transition-colors hover:bg-white/5 hover:text-gold-bright aria-[current=page]:text-gold-bright"
            >
              {n.label}
            </Link>
          ))}
          <Link href="/play" className="btn btn-gold btn-sm ml-2 whitespace-nowrap xl:ml-3">
            Play
          </Link>
        </nav>

        <button
          type="button"
          className="grid size-11 place-items-center rounded-full border border-gold/40 text-cream lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <CloseIcon className="size-5" /> : <MenuIcon className="size-5" />}
        </button>
      </div>

      <nav id="mobile-nav" aria-label="Main" hidden={!open} className="border-t border-gold/20 px-4 pb-5 pt-2 lg:hidden">
        <ul className="space-y-1">
          {NAV.map((n) => (
            <li key={n.href}>
              <Link
                href={n.href}
                onClick={() => setOpen(false)}
                aria-current={pathname === n.href ? "page" : undefined}
                className="block rounded-xl px-4 py-3 text-base font-semibold text-cream hover:bg-white/5 aria-[current=page]:text-gold-bright"
              >
                {n.label}
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/play" onClick={() => setOpen(false)} className="btn btn-gold mt-3 w-full">
          Play
        </Link>
      </nav>
    </header>
  );
}
