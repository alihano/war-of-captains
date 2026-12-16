//! Gold, the War of Captains currency, as a standard Stellar fungible token.
//!
//! Gold in a player's own account can be sent, held by a passkey smart account,
//! or deposited into the game by transferring it to the game's treasury; the
//! treasury pays withdrawals back the same way. Only the minter (the treasury,
//! which mints test Gold on testnet) creates Gold; holders can burn their own.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, MuxedAddress, String};
use stellar_access::ownable::{self as ownable, Ownable};
use stellar_macros::only_owner;
use stellar_tokens::fungible::{
    burnable::FungibleBurnable,
    total_supply::{FungibleTotalSupply, TotalSupply},
    Base, Compose, FungibleToken,
};

/// Gold is counted in whole coins.
pub const DECIMALS: u32 = 0;

#[contracttype]
enum DataKey {
    Minter,
}

#[contract]
pub struct Gold;

#[contractimpl]
impl Gold {
    pub fn __constructor(e: &Env, owner: Address, name: String, symbol: String) {
        Base::set_metadata(e, DECIMALS, name, symbol);
        ownable::set_owner(e, &owner);
    }

    /// Sets the only address allowed to mint (the game contract).
    #[only_owner]
    pub fn set_minter(e: &Env, minter: Address) {
        e.storage().instance().set(&DataKey::Minter, &minter);
    }

    pub fn minter(e: &Env) -> Option<Address> {
        e.storage().instance().get(&DataKey::Minter)
    }

    /// Mints `amount` Gold to `to`. Only the minter can call it.
    pub fn mint(e: &Env, to: Address, amount: i128) {
        let minter: Address = e
            .storage()
            .instance()
            .get(&DataKey::Minter)
            .expect("minter not set");
        minter.require_auth();
        <Self as FungibleToken>::ContractType::mint(e, &to, amount);
    }
}

#[contractimpl(contracttrait)]
impl FungibleToken for Gold {
    type ContractType = Compose<(TotalSupply,)>;
}

#[contractimpl(contracttrait)]
impl FungibleTotalSupply for Gold {}

#[contractimpl(contracttrait)]
impl FungibleBurnable for Gold {}

#[contractimpl(contracttrait)]
impl Ownable for Gold {}

#[cfg(test)]
mod test;
