extern crate std;

use soroban_sdk::{testutils::Address as _, Address, Env, String};

use crate::{Gold, GoldClient};

fn setup(e: &Env) -> GoldClient<'_> {
    let id = e.register(
        Gold,
        (Address::generate(e), String::from_str(e, "War of Captains Gold"), String::from_str(e, "GOLD")),
    );
    GoldClient::new(e, &id)
}

#[test]
fn mint_transfer_burn() {
    let e = Env::default();
    e.mock_all_auths();
    let gold = setup(&e);
    let game = Address::generate(&e);
    let alice = Address::generate(&e);
    let bob = Address::generate(&e);

    gold.set_minter(&game);
    gold.mint(&alice, &1_000);
    gold.transfer(&alice, &soroban_sdk::MuxedAddress::from(bob.clone()), &300);
    gold.burn(&bob, &100);

    assert_eq!(gold.balance(&alice), 700);
    assert_eq!(gold.balance(&bob), 200);
    assert_eq!(gold.total_supply(), 900);
    assert_eq!(gold.decimals(), 0);
}

#[test]
#[should_panic]
fn only_the_minter_can_mint() {
    let e = Env::default();
    e.mock_all_auths();
    let gold = setup(&e);
    gold.set_minter(&Address::generate(&e));
    e.set_auths(&[]);
    gold.mint(&Address::generate(&e), &1);
}
