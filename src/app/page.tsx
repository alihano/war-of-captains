import { headers } from "next/headers";
import { SiteHeader } from "@/components/home/site-header";
import { Hero } from "@/components/home/hero";
import { FaqSection } from "@/components/home/faq";
import { SiteFooter } from "@/components/home/site-footer";
import { getPublicConfig } from "@/lib/public-config";

// Per-request: CSP nonce.
export const dynamic = "force-dynamic";

/** The homepage: the key art, the 3D story with the roadmap, and the FAQ. */
export default async function HomePage() {
  const headerStore = await headers();
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const config = getPublicConfig();

  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <FaqSection projectXUrl={config.projectXUrl} nonce={nonce} />
      </main>
      <SiteFooter projectXUrl={config.projectXUrl} />
    </>
  );
}
