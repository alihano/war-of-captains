import type { Metadata, Viewport } from "next";
import { Cinzel, Inter } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const cinzel = Cinzel({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--font-cinzel", display: "swap" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const appUrl = process.env.APP_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: "War of Captains — Build Your Island. Explore the Seas. Hunt for Treasure.",
  description:
    "A pirate idle tycoon on Stellar. Build your island, send your fleet out and play in your browser — sign in with a passkey.",
  applicationName: "War of Captains",
  openGraph: {
    type: "website",
    siteName: "War of Captains",
    url: "/",
    title: "War of Captains — Play Now",
    description: "A pirate idle tycoon on Stellar. Sign in with a passkey and play in your browser.",
  },
  twitter: {
    card: "summary_large_image",
    title: "War of Captains — Play Now",
    description: "A pirate idle tycoon on Stellar.",
  },
};

export const viewport: Viewport = {
  themeColor: "#071c24",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Reading request headers makes every page render per request, so Next.js can stamp the
  // CSP nonce (set in src/proxy.ts) onto its scripts.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={`${cinzel.variable} ${inter.variable}`} data-scroll-behavior="smooth">
      <body className="min-h-dvh bg-midnight text-cream antialiased">
        <noscript>
          <style nonce={nonce}>{`.reveal{opacity:1!important;transform:none!important}`}</style>
        </noscript>
        {children}
      </body>
    </html>
  );
}
