import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AdminConsole } from "@/components/admin/admin-console";
import { AppProviders } from "@/components/providers/app-providers";
import { getSessionByToken, sessionCookieName } from "@/lib/auth/session";
import { buildSessionView } from "@/lib/auth/view";
import { getPublicConfig } from "@/lib/public-config";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Admin — War of Captains",
  robots: { index: false, follow: false },
};

/** Admin console. Not linked anywhere; every API call re-checks the admin allowlist. */
export default async function AdminPage() {
  const cookieStore = await cookies();
  const session = buildSessionView(await getSessionByToken(cookieStore.get(sessionCookieName())?.value));
  return (
    <AppProviders initialSession={session} config={getPublicConfig()}>
      <AdminConsole />
    </AppProviders>
  );
}
