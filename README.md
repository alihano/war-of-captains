# War of Captains

[![CI](https://github.com/alihano/war-of-captains/actions/workflows/ci.yml/badge.svg)](https://github.com/alihano/war-of-captains/actions/workflows/ci.yml)

A pirate idle tycoon on Stellar. Build your island, send your fleet on voyages, fight in the Sea Battle and race for
Diamonds each week, in the browser. Players sign in with a passkey (a Stellar smart account: no wallet, no
seed phrase, no fees) or with Varial (formerly Freighter), and the game's currency, Gold, is a token on Stellar.

**Status: live on Stellar Testnet.** Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
(December 14–29, 2026). All of the code in this repository was written during the hackathon's submission period.

**Live demo: <https://war-of-captains.vercel.app>** (Stellar Testnet). Sign in with a passkey, or with Varial switched to
Testnet, take today's test Gold in the Vault and play. It runs this repository on Vercel with a Neon PostgreSQL
database and the project's own testnet contracts below.

[![Watch the demo video (1:47)](public/brand/demo-poster.jpg)](https://war-of-captains.vercel.app/#demo)

**[Watch the demo video](https://war-of-captains.vercel.app/#demo)** (1:47): signing up with a passkey, a deposit and a
withdrawal on Stellar Testnet, the island, the fleet and the Sea Battle. The same file is in the repository,
[`public/brand/demo.mp4`](public/brand/demo.mp4). It was filmed on a local copy of the game with its own testnet contracts;
the grown island in it was filled in for the film, and the waits marked "Sped up" are shortened.

## Quick start (run it yourself)

```sh
npm install && npm run demo      # Node 22.12+; then open http://localhost:3000
```

That one command deploys your own copy of the contracts on Stellar Testnet, starts a local PostgreSQL, applies the
migrations and starts the game. No Docker, Rust, Stellar CLI or keys from us are needed. Details in [How to run](#how-to-run).

## Who it is for

- **Casual and idle-game players** who would never install a wallet or write down a seed phrase. A passkey (fingerprint,
  face or PIN) opens a Stellar smart account for them and the game pays its fees, so they hold a real on-chain balance
  without learning crypto first.
- **Stellar users** who already hold an account in Varial and want a game where the currency is a normal SEP-41 token
  they can deposit, withdraw and hold in their own wallet. Signing in costs nothing and sends nothing.
- **Game builders on Stellar**, as a working reference: passkey accounts without an indexer or a relayer,
  sign-in checked by simulation (no transaction, no fee), a custodial in-game balance that settles to a token on chain, and a treasury that pays withdrawals.

## How it uses Stellar

| Piece | What happens on Stellar |
| --- | --- |
| **Sign-in** (`contracts/web-auth`) | The server issues a one-time nonce. The player's account authorizes `web_auth.sign_in(account, domain, nonce)`: a passkey smart account through its `__check_auth`, a classic account with its key in Varial. The server **simulates** the call with that authorization ("enforce" mode) and accepts the sign-in only if the network says it is valid. Nothing is submitted, so signing in is free. Nonces are single-use and bound to the browser session and the site's domain. |
| **Passkey accounts** (`src/lib/stellar/passkey-accounts.ts`) | An OpenZeppelin smart account (`stellar-accounts` 0.8) whose only signer is the player's passkey, checked by OpenZeppelin's WebAuthn verifier contract. The game's server deploys it from a key of its own, with the hash of the passkey's id as the salt, so the account is found again on any device from the passkey alone: no indexer, no third-party relayer, no lookup table. The server pays the fees (`src/lib/stellar/sponsor.ts`) and only ever sends calls it builds itself: that deploy, the captain's own Gold to the treasury, and renewing the account's time on the network. |
| **Gold** (`contracts/gold`) | A SEP-41 fungible token built on OpenZeppelin Contracts for Stellar v0.8 (`stellar-tokens`, `stellar-access`), with 0 decimals: 1 token is 1 Gold. The owner sets a single minter, the treasury. Holders can burn their own Gold. |
| **Faucet** (testnet) | Once a day the treasury mints test Gold into the captain's own Stellar account. |
| **Deposits** | The captain transfers Gold to the treasury from their own account. The server reads the transaction's `transfer` events from Soroban RPC and credits the in-game Vault once per transaction. |
| **Withdrawals** | The treasury transfers Gold back to the captain's account, in full (there is no withdrawal fee), within per-player and global daily limits. Large withdrawals wait for an admin's review. Gold earned in the game stays in the game. |

The island itself (buildings, voyages, battles, clans, the Diamond race) runs on the server in one rules engine
(`src/game/rules.ts`, `src/components/game/game-state.ts`, config in `src/game/config/v1.ts`). Gold is the part that
crosses between the game and the chain.

## On Stellar (Testnet)

The project's own deployment, from the WASM that `stellar contract build` makes of `contracts/` (hashes below):

| | Address | Explorer |
| --- | --- | --- |
| Gold token | `CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK) |
| Sign-in (`web_auth`) | `CBSEF6TLSEN4BSPEXAMKNEEKU3AOBETQJC4ZDOEBRJLLNCGWNJUGQNK3` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBSEF6TLSEN4BSPEXAMKNEEKU3AOBETQJC4ZDOEBRJLLNCGWNJUGQNK3) |
| Treasury (minter) | `GC2CAHAXY3AN2XP74W3DQTJYWOBK2ICH6LTWVVXZG7XQDMNPHRJVQVCP` | [stellar.expert](https://stellar.expert/explorer/testnet/account/GC2CAHAXY3AN2XP74W3DQTJYWOBK2ICH6LTWVVXZG7XQDMNPHRJVQVCP) |
| Admin (token owner) | `GASTCVZ7GWAGBJ4YMVWXDJ6L5AZZPISINIQEHXRQKNZQW4FCAA7UOZD6` | [stellar.expert](https://stellar.expert/explorer/testnet/account/GASTCVZ7GWAGBJ4YMVWXDJ6L5AZZPISINIQEHXRQKNZQW4FCAA7UOZD6) |

WASM hashes: Gold `cb9a790c909be4a86b82dda77970b22abf032e0b9455d21aa02878f474a55e8e`, web_auth
`76f99414ce7dd91d6a6a684a2bdf7b4fe4f0c494857da1b17a3735bf59db9886`.

Transactions:

| What | Transaction |
| --- | --- |
| Gold deployed (owner, "War of Captains Gold", GOLD) | [`ecb2f10c…3272a`](https://stellar.expert/explorer/testnet/tx/ecb2f10ca038cdc2c3474c2a4cb35c0fc4aada678cfd6121663540d5ff03272a) |
| `set_minter`: the treasury becomes the only minter | [`12c20ccb…4148b`](https://stellar.expert/explorer/testnet/tx/12c20ccb6b4e598b58cf1dee93230861af16bf4e4d66d686da02cd13db54148b) |
| `web_auth` deployed | [`cd8895cb…fc270`](https://stellar.expert/explorer/testnet/tx/cd8895cb5768c22d5cfed7f9eb42cc00d7310b0fbbbffbe1279696852c9fc270) |
| Faucet: the treasury mints 2,000,000 test Gold to a captain's account | [`e6497aeb…b7163`](https://stellar.expert/explorer/testnet/tx/e6497aebafde531b43f0aae37edae7c1f8cb1fe2409271eaa1132741ef6b7163) |
| Deposit: the captain sends 2,000,000 Gold to the treasury | [`1b4960da…5823e`](https://stellar.expert/explorer/testnet/tx/1b4960dab208404c2614bb33b840a5bb6808405c70728a3f12ecbcf8385f823e) |
| Withdrawal: the treasury pays 19,600 Gold back (20,000 less the 2 % fee the game charged until 2026-12-16; withdrawals are free now) | [`476740ec…6bce4`](https://stellar.expert/explorer/testnet/tx/476740ecab6419c99ec8df9de8a97183655630f4b991dad9016fd17a8966bce4) |

Sign-ins leave no transaction on purpose: they are only simulated.

**Keeping it live.** Soroban archives contract code and instances whose time to live runs out. `npm run keep-alive`
extends both WASMs and both contract instances (anyone can run it; a throwaway Friendbot key pays the fee). On
2026-12-16 it set them to live until ledger 8,284,467, about April 2027
([`bf67a108…f1c72`](https://stellar.expert/explorer/testnet/tx/bf67a108a9308bc0624271377c8f6b76433763d6d6c80a467f2724dbf49f1c72)).
`contracts/wasm/` holds the two WASMs exactly as they are on chain (their sha256 is the hash above), so `npm run demo`
can upload them again after a testnet reset.

## How to run

**Requirements:** Node 22.12 or newer and an internet connection (Stellar Testnet). PostgreSQL is optional: the demo
starts an embedded one. Tested on Windows 11; the same commands work on macOS and Linux.

```sh
git clone <this repository> && cd war-of-captains
npm install && npm run demo
```

Open <http://localhost:3000>. Ctrl+C stops the game and the database.

On its first run `npm run demo` writes a `.env` (it is git-ignored) with:

- a random `SESSION_SECRET`;
- **your own copy of the contracts on Stellar Testnet.** It creates a throwaway testnet key, funds it with Friendbot and
  deploys the Gold token and the sign-in contract from the WASM already on chain (the hashes above; if the network no
  longer holds it, it uploads `contracts/wasm/` first), with that key as owner, minter and treasury. It prints the
  contract ids and transaction links. So the faucet and withdrawals work locally too, and nobody needs our treasury
  key. `npm run demo -- --shared` uses the project's contracts above instead; then the faucet and withdrawals stay
  closed, because their key is never in the repository.

An existing `.env` is used as it is. To start over, delete it.

**Playing it:**

1. Open <http://localhost:3000> and choose **Play Game** (or go to `/play`). Sign in with a passkey
   (Chrome, Edge, Safari or Firefox; passkeys work on `localhost`), or with Varial (formerly Freighter) switched to Testnet.
2. In the **Vault** (tap the Gold figure in the top bar, or Vault on the left), take today's test Gold. It is minted into
   your own Stellar account.
3. Deposit Gold into the game. It moves from your account to the treasury on chain and lands in your Vault.
4. Buy your first ship and try the Sea Battle (waves, wind and gulls at sea; the sound button mutes them). Send a ship
   on a voyage: a captain's first one is back in a minute. Then withdraw some Gold back to your account from the Vault.

**Environment variables** (all in `.env.example`, none of them secret except where noted):

| Variable | Meaning |
| --- | --- |
| `APP_URL` | The origin players open, e.g. `http://localhost:3000`. Sign-ins are bound to its host. |
| `SESSION_SECRET` | 32+ random characters; signs the session cookie. **Secret.** |
| `DATABASE_URL` | PostgreSQL. The demo sets it for the embedded database. |
| `STELLAR_NETWORK` | `testnet` (or `mainnet`). |
| `STELLAR_GOLD_CONTRACT`, `STELLAR_WEB_AUTH_CONTRACT`, `STELLAR_TREASURY_ADDRESS` | Public ids, written by `scripts/deploy.sh` or the demo. |
| `STELLAR_TREASURY_SECRET` | The treasury's key: signs withdrawals and faucet mints. Optional; without it both stay closed. **Secret.** |
| `ADMIN_WALLET_ADDRESSES` | Stellar accounts allowed into `/admin`. |

**Running it step by step** (what the demo does, for your own setup):

```sh
cp .env.example .env          # fill in SESSION_SECRET and the STELLAR_* values
npm run db:dev                # terminal 1: local PostgreSQL on port 5433, prints DATABASE_URL
npm run db:deploy             # apply migrations
npm run dev                   # http://localhost:3000
```

**Deploying your own contracts with Rust** (Rust with the `wasm32v1-none` target and the Stellar CLI):

```sh
cargo test                    # contract tests
scripts/deploy.sh testnet     # creates admin and treasury keys, deploys both contracts, writes .env.stellar
```

`.env.stellar` holds public values only. The treasury's secret stays in the Stellar CLI keystore: copy it into the
server's environment yourself, never into the repository.

**Vercel:** the live demo is a Vercel project (`vercel.json`; `.vercelignore` keeps every `.env` file out of the
upload) with a Neon PostgreSQL database. Set the variables from `.env.example` in the project, with `APP_ENV=production`,
an `https` `APP_URL`, `TRUST_PROXY=true` and `CLIENT_IP_HEADER=x-real-ip`, and run `npm run db:deploy` once against the
database.

**Production:** `docker compose up -d --build` runs the app, PostgreSQL and Caddy (automatic TLS) on one server; see
`docker-compose.yml` and `deploy/`.

## What is finished and what is not

Finished and running on testnet:

- Passkey and Varial sign-in through `web_auth`, checked by simulation.
- The Gold token, the daily faucet, deposits and withdrawals (free of fees, with daily limits and an admin review queue).
- The game: the 3D island, twelve ships, five voyage routes, the Sea Battle (with synthesised sea sounds), clans, the
  weekly Diamond race and the all-time leaderboard, a step-by-step guide for new captains, and an admin console.

Not done, or done differently than it may look:

- **Testnet only.** Nothing is on mainnet. The contracts have not had a security review.
- **The game state is off chain.** Islands, ships, voyages, battles and Diamonds live in PostgreSQL on the server. Only
  Gold touches the chain, and the Vault balance inside the game is a server-side ledger backed by the treasury's tokens.
- **On-chain trading between captains** (a Soroban marketplace) is on the roadmap, not built.
- **A passkey is the only key to its account.** If a player deletes it and has no synced copy, the account can't be
  recovered; adding a second signer is not built. Passkeys belong to one site, so one made on the live demo doesn't work on
  `localhost`. Their first version (2026-12-16) relied on a public testnet indexer and relayer that kept refusing
  sign-ins; it was replaced on 2026-12-17 by accounts the game deploys itself.
- **Soroban SDK 28, not 30.** The latest OpenZeppelin Contracts for Stellar (`stellar-tokens` 0.8.0) requires
  `soroban-sdk ^28`. Contracts built with SDK 28 run on Protocol 30 testnet unchanged.
- The Sea Battle and the 3D island need WebGL.

## Timeline

- **2026-12-14:** the hackathon's submission period opens.
- **2026-12-15:** work on War of Captains starts, on a local machine and without git. At 21:11 UTC the contracts are
  deployed to testnet for the first time. The Gold WASM uploaded then
  ([`c1ec2408…79101`](https://stellar.expert/explorer/testnet/tx/c1ec240804595faeab90df2396d980aef7e5bd28c3cb546814da4ca9a3d79101))
  is byte for byte `contracts/wasm/gold.wasm`, the code the Gold token runs today. Those first deployments carry an
  earlier working title in the token's name.
- **2026-12-16:** the first commit (`3ae2510`) holds all of the work up to that point, because until then the code was
  not in git. The same day the contracts are redeployed with new admin and treasury keys (the ids above).
- **From then on** every change is its own commit, pushed to GitHub, which records when each push happened, and checked
  by CI.

## Checks

```sh
npm run lint
npm run typecheck
npm test                      # 182 unit + integration tests (embedded PostgreSQL)
npm run test:e2e              # production build + Playwright (33 tests, about 8 minutes)
npm run test:passkey          # passkeys from end to end on the real testnet (6 tests, Chrome's virtual authenticator)
cargo test                    # Soroban contract tests
```

GitHub Actions runs lint, typecheck, the unit and integration tests and `cargo test` on every push
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)); the results are public on the
[Actions tab](https://github.com/alihano/war-of-captains/actions). The Playwright suite drives the 3D island, and
GitHub's runners have no GPU, so WebGL falls back to software and the suite is too slow to run on every push: it runs
locally (33/33 pass on Windows 11 on 2026-12-16) and on demand in Actions.

## Layout

| Path | What lives there |
| --- | --- |
| `src/app` | Pages and API routes (Next.js App Router) |
| `src/game`, `src/components/game` | Game rules, config and the island UI |
| `src/components/game3d`, `src/components/battle` | The 3D island and the Sea Battle (Three.js) |
| `src/lib/auth`, `src/lib/stellar`, `src/lib/client/stellar.ts` | Sessions, the Stellar sign-in, the Gold token and treasury, the browser wallet |
| `src/lib/game` | The island on the server, deposits, withdrawals, clans, leaderboards |
| `prisma` | Database schema and migrations |
| `contracts` | Soroban contracts (`gold`, `web-auth`) and their tests; `contracts/wasm` holds the deployed WASMs |
| `scripts` | `demo.mjs` (one-command run), `keep-alive.mjs` (testnet TTL), `deploy.sh` (contracts), admin CLI, economy simulation |
| `deploy` | Docker, Caddy and nginx deployment |
| `brand` | Logo sources. `npm run brand` renders them into `public/brand` and the site icons |

## Admin

`/admin` is open to the Stellar accounts in `ADMIN_WALLET_ADDRESSES`, after they sign in. It covers captains (ban,
unban, delete), players, withdrawals waiting for review, and the weekly race. `npm run admin` lists the same actions for
the command line.

## License

[MIT](LICENSE)
