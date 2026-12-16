# War of Captains

A pirate idle tycoon on Stellar. Build your island, send your fleet on voyages, fight in the Sea Battle and race for
Diamonds each week, in the browser. Players sign in with a passkey (a Stellar smart account, no seed phrase, no
extension, no fee) or with Varial (formerly Freighter), and the game's currency, Gold, is a token on Stellar.

**Status: live on Stellar Testnet.** Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
(December 14–29, 2026). All of the code in this repository was written during the hackathon's submission period.

## Quick start

```sh
npm install && npm run demo      # Node 22.12+; then open http://localhost:3000
```

That one command deploys your own copy of the contracts on Stellar Testnet, starts a local PostgreSQL, applies the
migrations and starts the game. No Docker, Rust, Stellar CLI or keys from us are needed. Details in [How to run](#how-to-run).

## Who it is for

- **Casual and idle-game players** who would never install a wallet extension or write down a seed phrase. A passkey
  (fingerprint, face or screen lock) creates a Stellar smart account for them, its fees are sponsored, and signing in
  costs nothing. They get a real on-chain balance without having to learn crypto first.
- **Stellar users** who already hold an account in Varial and want a game where the currency is a normal SEP-41 token
  they can deposit, withdraw and hold in their own wallet.
- **Game builders on Stellar**, as a working reference: passkey sign-in checked by simulation (no transaction, no fee),
  a custodial in-game balance that settles to a token on chain, and a treasury that pays withdrawals.

## How it uses Stellar

| Piece | What happens on Stellar |
| --- | --- |
| **Sign-in** (`contracts/web-auth`) | The server issues a one-time nonce. The player's account authorizes `web_auth.sign_in(account, domain, nonce)`, a passkey smart account through its `__check_auth`, a classic account with its key. The server **simulates** the call with that authorization ("enforce" mode) and accepts the sign-in only if the network says it is valid. Nothing is submitted, so signing in is free. Nonces are single-use and bound to the browser session and the site's domain. |
| **Passkey accounts** | Created with [Smart Account Kit](https://github.com/stellar/smart-account-kit) (OpenZeppelin smart accounts, WebAuthn verifier). Their transactions go through a fee-sponsoring relayer (SDF's public testnet relayer for OpenZeppelin smart accounts), so the player never pays a fee. |
| **Gold** (`contracts/gold`) | A SEP-41 fungible token built on OpenZeppelin Contracts for Stellar v0.8 (`stellar-tokens`, `stellar-access`), with 0 decimals: 1 token is 1 Gold. The owner sets a single minter, the treasury. Holders can burn their own Gold. |
| **Faucet** (testnet) | Once a day the treasury mints test Gold into the captain's own Stellar account. |
| **Deposits** | The captain transfers Gold to the treasury from their own account. The server reads the transaction's `transfer` events from Soroban RPC and credits the in-game Vault once per transaction. |
| **Withdrawals** | The treasury transfers Gold back to the captain's account, less a flat 2 % fee, within per-player and global daily limits. Large withdrawals wait for an admin's review. Gold earned in the game stays in the game. |

The island itself (buildings, voyages, battles, clans, the Diamond race) runs on the server in one rules engine
(`src/game/rules.ts`, `src/components/game/game-state.ts`, config in `src/game/config/v1.ts`). Gold is the part that
crosses between the game and the chain.

## On Stellar (Testnet)

The project's own deployment, made with `scripts/deploy.sh testnet`:

| | Address | Explorer |
| --- | --- | --- |
| Gold token | `CAXV7O4ZSPPYSMM3SOS2AA5YGRQELK4JILGOMJT2R4FTVHOVWWZYK4V5` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CAXV7O4ZSPPYSMM3SOS2AA5YGRQELK4JILGOMJT2R4FTVHOVWWZYK4V5) |
| Sign-in (`web_auth`) | `CBB3OF2GY52KOUM54WRLB2FHOEHTKXCM37RRYSTCH56N3L57TP5I26AP` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBB3OF2GY52KOUM54WRLB2FHOEHTKXCM37RRYSTCH56N3L57TP5I26AP) |
| Treasury (minter) | `GDPL37BXWASPGBCU72S7ZMUW55VOT7RK6CNL772J4EHMP2JROHTJSWJC` | [stellar.expert](https://stellar.expert/explorer/testnet/account/GDPL37BXWASPGBCU72S7ZMUW55VOT7RK6CNL772J4EHMP2JROHTJSWJC) |
| Admin (token owner) | `GAN26AGWSQBDTAVRH2U5YQJ7NR357GPMCCUGK4F75E3T2NL73TBXSR3O` | [stellar.expert](https://stellar.expert/explorer/testnet/account/GAN26AGWSQBDTAVRH2U5YQJ7NR357GPMCCUGK4F75E3T2NL73TBXSR3O) |

WASM hashes: Gold `cb9a790c909be4a86b82dda77970b22abf032e0b9455d21aa02878f474a55e8e`, web_auth
`76f99414ce7dd91d6a6a684a2bdf7b4fe4f0c494857da1b17a3735bf59db9886`.

Transactions:

| What | Transaction |
| --- | --- |
| Gold deployed (owner, "War of Captains Gold", GOLD) | [`60829e05…34de4`](https://stellar.expert/explorer/testnet/tx/60829e0594998e8cf81c7e96605a2b6405af9f8612a2a029075c7294eef34de4) |
| `set_minter`: the treasury becomes the only minter | [`818e439a…a5a4b`](https://stellar.expert/explorer/testnet/tx/818e439aa41fbdf90ec3497ced24ab8f2d66587a6743013edad166a2c46e5a4b) |
| `web_auth` deployed | [`c81ecf94…46e00`](https://stellar.expert/explorer/testnet/tx/c81ecf94134081ad4585f7ae51044a29385d306c33c3dbf86b11e2f2c5246e00) |
| Faucet: the treasury mints 2,000,000 test Gold to a captain | [`591693e8…3ec16c`](https://stellar.expert/explorer/testnet/tx/591693e821fbcd541842b9f8a6a4add13cc7c79ef991016c5f461df7da7ec16c) |
| Deposit: the captain sends 2,000,000 Gold to the treasury | [`af67e9af…bc96`](https://stellar.expert/explorer/testnet/tx/af67e9af3a2273e58fd3c2cd4a009992246155540d3812cc8c264538ecc3bc96) |

Sign-ins leave no transaction on purpose: they are only simulated.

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
  deploys the Gold token and the sign-in contract from the WASM already on chain (the hashes above), with that key as
  owner, minter and treasury. It prints the contract ids and transaction links. So the faucet and withdrawals work
  locally too, and nobody needs our treasury key. `npm run demo -- --shared` uses the project's contracts above
  instead; then the faucet and withdrawals stay closed, because their key is never in the repository.

An existing `.env` is used as it is. To start over, delete it.

**Playing it:**

1. Open <http://localhost:3000> and choose **Play Game** (or go to `/play`). Sign in with a passkey (Chrome, Edge or Safari; passkeys work on
   `localhost`) or with Varial switched to Testnet.
2. In the **Vault**, take today's test Gold. It is minted into your own Stellar account.
3. Deposit Gold into the game. It moves from your account to the treasury on chain and lands in your Vault.
4. Buy your first ship, send it on a voyage, try the Sea Battle, then withdraw some Gold back to your account.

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

**Production:** `docker compose up -d --build` runs the app, PostgreSQL and Caddy (automatic TLS) on one server; see
`docker-compose.yml` and `deploy/`.

## What is finished and what is not

Finished and running on testnet:

- Passkey and Varial sign-in through `web_auth`, checked by simulation.
- The Gold token, the daily faucet, deposits and withdrawals (with the 2 % fee, daily limits and an admin review queue).
- The game: the 3D island, twelve ships, five voyage routes, the Sea Battle, clans, the weekly Diamond race and the
  all-time leaderboard, and an admin console.

Not done, or done differently than it may look:

- **Testnet only.** Nothing is on mainnet. The contracts have not had a security review, and the smart-account client
  kits have not completed a public audit either.
- **The game state is off chain.** Islands, ships, voyages, battles and Diamonds live in PostgreSQL on the server. Only
  Gold touches the chain, and the Vault balance inside the game is a server-side ledger backed by the treasury's tokens.
- **On-chain trading between captains** (a Soroban marketplace) is on the roadmap, not built.
- **Passkey sign-up depends on public testnet services** (SDF's testnet relayer and the OpenZeppelin smart-account and WebAuthn verifier deployments).
  If they are down, sign in with Varial.
- **Soroban SDK 28, not 30.** The latest OpenZeppelin Contracts for Stellar (`stellar-tokens` 0.8.0) requires
  `soroban-sdk ^28`. Contracts built with SDK 28 run on Protocol 30 testnet unchanged.
- The Sea Battle and the 3D island need WebGL.

## Checks

```sh
npm run lint
npm run typecheck
npm test                      # 169 unit + integration tests (embedded PostgreSQL)
npm run test:e2e              # production build + Playwright
cargo test                    # Soroban contract tests
```

## Layout

| Path | What lives there |
| --- | --- |
| `src/app` | Pages and API routes (Next.js App Router) |
| `src/game`, `src/components/game` | Game rules, config and the island UI |
| `src/components/game3d`, `src/components/battle` | The 3D island and the Sea Battle (Three.js) |
| `src/lib/auth`, `src/lib/stellar`, `src/lib/client/stellar.ts` | Sessions, the Stellar sign-in, the Gold token and treasury, the browser wallet |
| `src/lib/game` | The island on the server, deposits, withdrawals, clans, leaderboards |
| `prisma` | Database schema and migrations |
| `contracts` | Soroban contracts (`gold`, `web-auth`) and their tests |
| `scripts` | `demo.mjs` (one-command run), `deploy.sh` (contracts), admin CLI, economy simulation |
| `deploy` | Docker, Caddy and nginx deployment |
| `brand` | Logo sources. `npm run brand` renders them into `public/brand` and the site icons |

## Admin

`/admin` is open to the Stellar accounts in `ADMIN_WALLET_ADDRESSES`, after they sign in. It covers captains (ban,
unban, delete), players, withdrawals waiting for review, and the weekly race. `npm run admin` lists the same actions for
the command line.

## License

[MIT](LICENSE)
