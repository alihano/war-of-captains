extern crate std;

use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation},
    Address, BytesN, Env, IntoVal, String, Symbol,
};

use crate::{WebAuth, WebAuthClient};

#[test]
fn the_account_authorizes_domain_and_nonce() {
    let e = Env::default();
    e.mock_all_auths();
    let id = e.register(WebAuth, ());
    let client = WebAuthClient::new(&e, &id);
    let account = Address::generate(&e);
    let domain = String::from_str(&e, "war-of-captains.test");
    let nonce = BytesN::from_array(&e, &[7; 32]);

    client.sign_in(&account, &domain, &nonce);

    assert_eq!(
        e.auths(),
        std::vec![(
            account.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    id.clone(),
                    Symbol::new(&e, "sign_in"),
                    (account.clone(), domain.clone(), nonce.clone()).into_val(&e),
                )),
                sub_invocations: std::vec![],
            }
        )]
    );
}

#[test]
#[should_panic]
fn without_the_accounts_authorization_it_fails() {
    let e = Env::default();
    let id = e.register(WebAuth, ());
    let client = WebAuthClient::new(&e, &id);
    let account = Address::generate(&e);
    client.sign_in(&account, &String::from_str(&e, "war-of-captains.test"), &BytesN::from_array(&e, &[1; 32]));
}
