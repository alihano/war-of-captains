//! Sign-in for War of Captains with any Stellar account.
//!
//! The server hands out a one-time `nonce`; the player's account authorizes a
//! call to `sign_in(account, domain, nonce)`. A classic account signs with its
//! key, a passkey smart account with its passkey (its `__check_auth` runs). The
//! server never submits the call: it simulates it with the signed authorization
//! and accepts the sign-in only if the network says the authorization is valid.
//! Because `domain` and `nonce` are part of what is signed, a signature made for
//! another site or an older challenge is useless here.
#![no_std]

use soroban_sdk::{contract, contractimpl, Address, BytesN, Env, String};

#[contract]
pub struct WebAuth;

#[contractimpl]
impl WebAuth {
    /// Succeeds only when `account` authorizes this exact call.
    pub fn sign_in(_e: Env, account: Address, domain: String, nonce: BytesN<32>) {
        let _ = (&domain, &nonce);
        account.require_auth();
    }
}

#[cfg(test)]
mod test;
