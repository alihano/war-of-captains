# AGENTS.md

Notes for AI agents and reviewers working in this repository. The full picture is in [README.md](README.md).

## How to run

```sh
npm install && npm run demo   # Node 22.12+, internet access to Stellar Testnet; then open http://localhost:3000
```

`npm run demo` (scripts/demo.mjs) writes a git-ignored `.env` on first run, deploys a private copy of the contracts on
Stellar Testnet from the WASM already on chain (throwaway Friendbot-funded key), starts an embedded PostgreSQL on port
5433, applies the Prisma migrations and runs `next dev`. `npm run demo -- --shared` uses the project's own testnet
contracts instead. Delete `.env` to start over.

## Checks

```sh
npm run lint && npm run typecheck && npm test   # 182 unit + integration tests, embedded PostgreSQL
npm run test:e2e                                # production build + Playwright
npm run test:passkey                            # passkeys on the real testnet (virtual authenticator)
cargo test                                      # Soroban contracts (needs Rust)
```

## Where things are

- Game rules: `src/game/rules.ts`, `src/components/game/game-state.ts`, config `src/game/config/v1.ts`.
- Stellar: `src/lib/auth/stellar-auth.ts` (sign-in by simulation), `src/lib/stellar/gold.ts` (deposits, withdrawals,
  faucet), `src/lib/client/stellar.ts` (passkeys and Varial in the browser),
  `src/lib/stellar/passkey-accounts.ts` and `sponsor.ts` (passkey accounts, fees paid by the game), `contracts/` (Soroban, Rust).
- Configuration is validated in `src/lib/env.ts`; every variable is documented in `.env.example`.

## Rules

- Never commit `.env`, `.env.stellar` or any secret key (`S…`). The treasury key signs real token transfers.
- Testnet only. Do not point anything at mainnet.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
