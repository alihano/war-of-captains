import "server-only";
import { getConfig } from "@/lib/env";

/**
 * Non-secret runtime settings the browser needs. Passed as props from server components so they
 * are read at request time (not inlined at build time like NEXT_PUBLIC_* variables), which lets the
 * same Docker image run with different networks and contracts.
 */
export interface PublicConfig {
  appUrl: string;
  signupsPaused: boolean;
  projectXUrl: string | null;
  leaderboardSize: number;
  isProduction: boolean;
  stellar: {
    network: "testnet" | "mainnet";
    rpcUrl: string;
    networkPassphrase: string;
    explorer: string;
    friendbot: string | null;
    goldContract: string;
    treasuryAddress: string;
    accountWasmHash: string;
    webauthnVerifier: string;
    relayerUrl: string;
  };
}

export function getPublicConfig(): PublicConfig {
  const c = getConfig();
  const s = c.stellar;
  return {
    appUrl: c.appOrigin,
    signupsPaused: c.signupsPaused,
    projectXUrl: c.projectXUrl ?? null,
    leaderboardSize: c.leaderboardSize,
    isProduction: c.isProduction,
    stellar: {
      network: s.network,
      rpcUrl: s.rpcUrl,
      networkPassphrase: s.networkPassphrase,
      explorer: s.explorer,
      friendbot: s.friendbot,
      goldContract: s.goldContract,
      treasuryAddress: s.treasuryAddress,
      accountWasmHash: s.accountWasmHash,
      webauthnVerifier: s.webauthnVerifier,
      relayerUrl: s.relayerUrl,
    },
  };
}
