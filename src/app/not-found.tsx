import Link from "next/link";
import { CompassRose } from "@/components/ui/icons";

export default function NotFound() {
  return (
    <main className="sea-bg relative grid min-h-dvh place-items-center overflow-hidden px-6 text-center">
      <CompassRose className="pointer-events-none absolute size-[36rem] animate-compass text-gold/[0.06]" />
      <div className="relative">
        <p className="kicker">404 · Off the map</p>
        <h1 className="mt-3 font-display text-4xl font-bold sm:text-5xl">
          <span className="text-gold-gradient">These waters are uncharted</span>
        </h1>
        <p className="mx-auto mt-4 max-w-md text-mist">The page you&apos;re looking for sank without a trace.</p>
        <Link href="/" className="btn btn-gold mt-8">
          Return to port
        </Link>
      </div>
    </main>
  );
}
