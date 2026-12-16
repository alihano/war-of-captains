#!/usr/bin/env bash
# Deploys War of Captains's Stellar contracts and treasury.
#
#   scripts/deploy.sh [network]        network: testnet (default) or mainnet
#
# Creates (once) two keys in the Stellar CLI keystore:
#   war-of-captains-admin     owns the Gold token
#   war-of-captains-treasury  holds the game's Gold, pays withdrawals and mints test Gold (the token's minter)
# then deploys the Gold token and the sign-in contract and writes their ids to .env.stellar
# (public values only). The treasury's secret never leaves the keystore: copy it into the
# server's environment yourself with `stellar keys show war-of-captains-treasury`.
set -euo pipefail
NETWORK="${1:-testnet}"
cd "$(dirname "$0")/.."
TARGET="${CARGO_TARGET_DIR:-target}"

key() {
  if ! stellar keys address "$1" >/dev/null 2>&1; then
    if [ "$NETWORK" = "testnet" ]; then
      stellar keys generate "$1" --network "$NETWORK" --fund >/dev/null
    else
      stellar keys generate "$1" >/dev/null
      echo "Fund $(stellar keys address "$1") with XLM on $NETWORK, then run this again." >&2
      exit 1
    fi
  fi
  stellar keys address "$1"
}

ADMIN="$(key war-of-captains-admin)"
TREASURY="$(key war-of-captains-treasury)"

stellar contract build
WASM="$TARGET/wasm32v1-none/release"

GOLD="$(stellar contract deploy --wasm "$WASM/war_of_captains_gold.wasm" --source war-of-captains-admin --network "$NETWORK" \
  -- --owner "$ADMIN" --name "War of Captains Gold" --symbol GOLD)"
stellar contract invoke --id "$GOLD" --source war-of-captains-admin --network "$NETWORK" -- set_minter --minter "$TREASURY" >/dev/null
WEB_AUTH="$(stellar contract deploy --wasm "$WASM/war_of_captains_web_auth.wasm" --source war-of-captains-admin --network "$NETWORK")"

cat > .env.stellar <<ENV
# Written by scripts/deploy.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ). Public values; merge into .env.
STELLAR_NETWORK=$NETWORK
STELLAR_GOLD_CONTRACT=$GOLD
STELLAR_WEB_AUTH_CONTRACT=$WEB_AUTH
STELLAR_TREASURY_ADDRESS=$TREASURY
ENV
echo "Gold token:      $GOLD"
echo "Sign-in:         $WEB_AUTH"
echo "Treasury:        $TREASURY"
echo "Wrote .env.stellar. Add STELLAR_TREASURY_SECRET to the server's .env from: stellar keys show war-of-captains-treasury"
