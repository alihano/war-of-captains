"use client";

import { SessionProvider } from "@/components/auth/session-context";
import { StellarAccountProvider } from "@/components/auth/stellar-account";
import { ToastProvider } from "@/components/ui/toast";
import type { SessionView } from "@/lib/auth/view";
import type { PublicConfig } from "@/lib/public-config";

export function AppProviders({
  initialSession,
  config,
  children,
}: {
  initialSession: SessionView;
  config: PublicConfig;
  children: React.ReactNode;
}) {
  return (
    <SessionProvider initial={initialSession} config={config}>
      <StellarAccountProvider>
        <ToastProvider>{children}</ToastProvider>
      </StellarAccountProvider>
    </SessionProvider>
  );
}
