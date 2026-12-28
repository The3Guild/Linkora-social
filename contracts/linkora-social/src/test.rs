use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::StellarAssetClient,
    Env, String,
};

const DEFAULT_FEE_BPS: u32 = 50; // 0.5%
const ONE_XLM: i128 = 10_000_000; // 1e7 stroops

struct Fixture {
    env: Env,
    client: LinkoraSocialClient<'static>,
    admin: Address,
    treasury: Address,
    token: Address,
    token_admin: StellarAssetClient<'static>,
}

fn setup(fee_bps: u32) -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);

    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let contract_id = env.register(LinkoraSocial, (admin.clone(), treasury.clone(), fee_bps));
    let client = LinkoraSocialClient::new(&env, &contract_id);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token = sac.address();
    let token_admin = StellarAssetClient::new(&env, &token);

    Fixture {
        env,
        client,
        admin,
        treasury,
        token,
        token_admin,
    }
}

fn str(env: &Env, s: &str) -> String {
    String::from_str(env, s)
}

#[test]
fn test_constructor_sets_config() {
    let f = setup(DEFAULT_FEE_BPS);
    let cfg = f.client.get_config();
    assert_eq!(cfg.admin, f.admin);
    assert_eq!(cfg.treasury, f.treasury);
    assert_eq!(cfg.fee_bps, DEFAULT_FEE_BPS);
    assert_eq!(f.client.max_fee_bps(), 500);
    assert_eq!(f.client.tip_count(), 0);
}

#[test]
#[should_panic]
fn test_constructor_rejects_fee_above_cap() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    env.register(LinkoraSocial, (admin, treasury, 501u32));
}

#[test]
fn test_tip_transfers_tokens_and_records_everything() {
    let f = setup(DEFAULT_FEE_BPS); // 0.5% fee
    let tipper = Address::generate(&f.env);
    let creator = Address::generate(&f.env);
    f.token_admin.mint(&tipper, &(1000 * ONE_XLM));

    let amount = 20 * ONE_XLM; // 20 XLM in stroops
    let expected_fee = amount * (DEFAULT_FEE_BPS as i128) / 10_000;
    let expected_net = amount - expected_fee;

    let id = f.client.tip(
        &tipper,
        &creator,
        &f.token,
        &str(&f.env, "post-001"),
        &amount,
        &str(&f.env, "keep building!"),
    );
    assert_eq!(id, 1);

    let balances = token::Client::new(&f.env, &f.token);
    assert_eq!(balances.balance(&tipper), 1000 * ONE_XLM - amount);
    assert_eq!(balances.balance(&creator), expected_net);
    assert_eq!(balances.balance(&f.treasury), expected_fee);

    let rec = f.client.get_tip(&1).unwrap();
    assert_eq!(rec.id, 1);
    assert_eq!(rec.from, tipper);
    assert_eq!(rec.to, creator);
    assert_eq!(rec.token, f.token);
    assert_eq!(rec.amount, amount);
    assert_eq!(rec.fee, expected_fee);
    assert_eq!(rec.net, expected_net);
    assert_eq!(rec.post_id, str(&f.env, "post-001"));
    assert_eq!(rec.timestamp, 1_800_000_000);
    assert_eq!(rec.message, str(&f.env, "keep building!"));

    assert_eq!(f.client.tip_count(), 1);
    assert_eq!(f.client.post_tip_count(&str(&f.env, "post-001")), 1);
    assert_eq!(
        f.client.post_tip_total(&str(&f.env, "post-001"), &f.token),
        amount
    );
    assert_eq!(f.client.creator_earned(&creator, &f.token), expected_net);
    assert_eq!(f.client.creator_tip_count(&creator), 1);
    assert_eq!(f.client.get_tip(&99), None);
}

#[test]
fn test_multiple_tips_accumulate_and_timestamp_advances() {
    let f = setup(0); // zero-fee mode
    let tipper_a = Address::generate(&f.env);
    let tipper_b = Address::generate(&f.env);
    let creator = Address::generate(&f.env);
    f.token_admin.mint(&tipper_a, &(500 * ONE_XLM));
    f.token_admin.mint(&tipper_b, &(500 * ONE_XLM));

    f.client.tip(
        &tipper_a,
        &creator,
        &f.token,
        &str(&f.env, "post-x"),
        &ONE_XLM,
        &str(&f.env, ""),
    );

    f.env.ledger().set_timestamp(1_800_000_100);
    let id2 = f.client.tip(
        &tipper_b,
        &creator,
        &f.token,
        &str(&f.env, "post-x"),
        &(2 * ONE_XLM),
        &str(&f.env, "second"),
    );

    assert_eq!(id2, 2);
    assert_eq!(f.client.tip_count(), 2);
    assert_eq!(f.client.post_tip_count(&str(&f.env, "post-x")), 2);
    assert_eq!(
        f.client.post_tip_total(&str(&f.env, "post-x"), &f.token),
        3 * ONE_XLM
    );
    assert_eq!(f.client.creator_earned(&creator, &f.token), 3 * ONE_XLM);
    assert_eq!(f.client.creator_tip_count(&creator), 2);
    assert_eq!(f.client.get_tip(&2).unwrap().timestamp, 1_800_000_100);
    assert_eq!(f.client.get_tip(&1).unwrap().timestamp, 1_800_000_000);
}

#[test]
fn test_multi_token_tips_tracked_separately_per_token() {
    let f = setup(0);
    let tipper = Address::generate(&f.env);
    let creator = Address::generate(&f.env);

    let sac2 = f.env.register_stellar_asset_contract_v2(f.admin.clone());
    let token_b = sac2.address();
    let mint_b = StellarAssetClient::new(&f.env, &token_b);

    f.token_admin.mint(&tipper, &(100 * ONE_XLM));
    mint_b.mint(&tipper, &(50 * ONE_XLM));

    f.client.tip(
        &tipper,
        &creator,
        &f.token,
        &str(&f.env, "post-multi"),
        &ONE_XLM,
        &str(&f.env, "token a"),
    );
    f.client.tip(
        &tipper,
        &creator,
        &token_b,
        &str(&f.env, "post-multi"),
        &(2 * ONE_XLM),
        &str(&f.env, "token b"),
    );

    assert_eq!(f.client.creator_earned(&creator, &f.token), ONE_XLM);
    assert_eq!(f.client.creator_earned(&creator, &token_b), 2 * ONE_XLM);
    assert_eq!(f.client.creator_tip_count(&creator), 2);
    assert_eq!(
        f.client.post_tip_total(&str(&f.env, "post-multi"), &f.token),
        ONE_XLM
    );
    assert_eq!(
        f.client.post_tip_total(&str(&f.env, "post-multi"), &token_b),
        2 * ONE_XLM
    );
}

#[test]
fn test_handle_registration_and_idempotency() {
    let f = setup(0);
    let alice = Address::generate(&f.env);
    let handle = str(&f.env, "alice_01");

    assert_eq!(f.client.resolve_handle(&handle), None);
    assert_eq!(f.client.handle_of(&alice), None);

    f.client.register_handle(&alice, &handle);
    assert_eq!(f.client.resolve_handle(&handle), Some(alice.clone()));
    assert_eq!(f.client.handle_of(&alice), Some(handle.clone()));

    // Re-registering the exact same handle is a no-op success.
    assert_eq!(f.client.try_register_handle(&alice, &handle), Ok(Ok(())));
}

#[test]
fn test_duplicate_and_second_handle_rejected() {
    let f = setup(0);
    let alice = Address::generate(&f.env);
    let bob = Address::generate(&f.env);

    f.client
        .register_handle(&alice, &str(&f.env, "alice"));
    assert_eq!(
        f.client.try_register_handle(&bob, &str(&f.env, "alice")),
        Err(Ok(Error::HandleTaken))
    );
    assert_eq!(
        f.client.try_register_handle(&alice, &str(&f.env, "alice2")),
        Err(Ok(Error::AlreadyHasHandle))
    );
    assert_eq!(f.client.resolve_handle(&str(&f.env, "alice")), Some(alice));
}

#[test]
fn test_invalid_handles_rejected() {
    let f = setup(0);
    let owner = Address::generate(&f.env);

    for bad in [
        "ab",          // too short
        "Alice",       // uppercase not allowed
        "ali!ce",      // invalid punctuation
        "1alice",      // must start with a-z
        "has space",   // no spaces
        "alice_______longer_than_twenty", // too long
        "",            // empty
    ] {
        assert_eq!(
            f.client.try_register_handle(&owner, &str(&f.env, bad)),
            Err(Ok(Error::InvalidHandle)),
            "expected {bad} to be rejected"
        );
    }

    // Exact boundaries are accepted.
    assert!(f.client.try_register_handle(&owner, &str(&f.env, "abc")).is_ok());
}

#[test]
fn test_handle_max_length_20_accepted() {
    let f = setup(0);
    let owner = Address::generate(&f.env);
    let twenty = "abcdefghij1234567890"; // 20 chars
    f.client.register_handle(&owner, &str(&f.env, twenty));
    assert_eq!(
        f.client.resolve_handle(&str(&f.env, twenty)),
        Some(owner)
    );
}

#[test]
fn test_tip_handle_end_to_end() {
    let f = setup(100); // 1% fee
    let tipper = Address::generate(&f.env);
    let creator = Address::generate(&f.env);
    f.token_admin.mint(&tipper, &(100 * ONE_XLM));

    f.client
        .register_handle(&creator, &str(&f.env, "bob_creator"));

    let amount = 10 * ONE_XLM;
    let id = f.client.tip_handle(
        &tipper,
        &str(&f.env, "bob_creator"),
        &f.token,
        &str(&f.env, "post-h1"),
        &amount,
        &str(&f.env, "via handle"),
    );

    assert_eq!(id, 1);
    let rec = f.client.get_tip(&id).unwrap();
    assert_eq!(rec.to, creator);
    assert_eq!(rec.net, amount - amount / 100);
    assert_eq!(
        f.client.creator_earned(&creator, &f.token),
        amount - amount / 100
    );
}

#[test]
fn test_tip_handle_unknown_handle_fails_without_transfer() {
    let f = setup(0);
    let tipper = Address::generate(&f.env);
    f.token_admin.mint(&tipper, &(100 * ONE_XLM));

    assert_eq!(
        f.client.try_tip_handle(
            &tipper,
            &str(&f.env, "ghost_user"),
            &f.token,
            &str(&f.env, "post-h"),
            &ONE_XLM,
            &str(&f.env, "boo"),
        ),
        Err(Ok(Error::HandleNotFound))
    );

    let balances = token::Client::new(&f.env, &f.token);
    assert_eq!(balances.balance(&tipper), 100 * ONE_XLM);
    assert_eq!(f.client.tip_count(), 0);
}

#[test]
fn test_invalid_tip_inputs_rejected_atomically() {
    let f = setup(0);
    let tipper = Address::generate(&f.env);
    let creator = Address::generate(&f.env);
    f.token_admin.mint(&tipper, &(100 * ONE_XLM));

    let long_post = "p".repeat(129);
    let long_msg = "m".repeat(281);

    assert_eq!(
        f.client.try_tip(
            &tipper,
            &creator,
            &f.token,
            &str(&f.env, "post"),
            &0,
            &str(&f.env, "")
        ),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        f.client.try_tip(
            &tipper,
            &creator,
            &f.token,
            &str(&f.env, "post"),
            &-5,
            &str(&f.env, "")
        ),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        f.client.try_tip(
            &tipper,
            &tipper,
            &f.token,
            &str(&f.env, "post"),
            &ONE_XLM,
            &str(&f.env, "")
        ),
        Err(Ok(Error::SelfTip))
    );
    assert_eq!(
        f.client.try_tip(
            &tipper,
            &creator,
            &f.token,
            &str(&f.env, ""),
            &ONE_XLM,
            &str(&f.env, "")
        ),
        Err(Ok(Error::InvalidPostId))
    );
    assert_eq!(
        f.client.try_tip(
            &tipper,
            &creator,
            &f.token,
            &str(&f.env, &long_post),
            &ONE_XLM,
            &str(&f.env, "")
        ),
        Err(Ok(Error::InvalidPostId))
    );
    assert_eq!(
        f.client.try_tip(
            &tipper,
            &creator,
            &f.token,
            &str(&f.env, "post"),
            &ONE_XLM,
            &str(&f.env, &long_msg)
        ),
        Err(Ok(Error::MessageTooLong))
    );

    assert_eq!(f.client.tip_count(), 0);
    assert_eq!(
        token::Client::new(&f.env, &f.token).balance(&tipper),
        100 * ONE_XLM
    );
}

#[test]
fn test_insufficient_balance_fails_and_records_nothing() {
    let f = setup(0);
    let tipper = Address::generate(&f.env);
    let creator = Address::generate(&f.env);
    f.token_admin.mint(&tipper, &(2 * ONE_XLM));

    assert!(f
        .client
        .try_tip(
            &tipper,
            &creator,
            &f.token,
            &str(&f.env, "post"),
            &(5 * ONE_XLM),
            &str(&f.env, "too much"),
        )
        .is_err());

    assert_eq!(f.client.tip_count(), 0);
    assert_eq!(f.client.creator_earned(&creator, &f.token), 0);
    assert_eq!(
        token::Client::new(&f.env, &f.token).balance(&tipper),
        2 * ONE_XLM
    );
}

#[test]
#[should_panic]
fn test_tip_requires_from_auth() {
    // No mock_all_auths: without `from` signing, `tip` must fail `require_auth()`.
    let env = Env::default();
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let id = env.register(LinkoraSocial, (admin, treasury.clone(), 0u32));
    let client = LinkoraSocialClient::new(&env, &id);
    let tipper = Address::generate(&env);
    let creator = Address::generate(&env);
    client.tip(
        &tipper,
        &creator,
        &treasury,
        &String::from_str(&env, "p1"),
        &100,
        &String::from_str(&env, "m"),
    );
}

#[test]
fn test_admin_controls_fee_and_upgrade_auth() {
    let f = setup(DEFAULT_FEE_BPS);
    let stranger = Address::generate(&f.env);

    // Non-admin cannot change fees (mock_all_auths satisfies require_auth, so our
    // explicit admin check is what rejects them).
    assert_eq!(
        f.client.try_set_fee_bps(&stranger, &100),
        Err(Ok(Error::Unauthorized))
    );

    // Admin cannot exceed the 5% hard cap.
    assert_eq!(
        f.client.try_set_fee_bps(&f.admin, &501),
        Err(Ok(Error::InvalidFeeBps))
    );
    assert_eq!(f.client.get_config().fee_bps, DEFAULT_FEE_BPS);

    // Admin can set a valid fee (including 0 and 500).
    f.client.set_fee_bps(&f.admin, &500);
    assert_eq!(f.client.get_config().fee_bps, 500);
    f.client.set_fee_bps(&f.admin, &0);
    assert_eq!(f.client.get_config().fee_bps, 0);

    // Non-admin cannot call upgrade.
    let dummy_hash = BytesN::from_array(&f.env, &[1u8; 32]);
    assert_eq!(
        f.client.try_upgrade(&stranger, &dummy_hash),
        Err(Ok(Error::Unauthorized))
    );
}

#[test]
fn test_persistent_entries_have_extended_ttl() {
    use soroban_sdk::testutils::storage::Persistent as _;

    let f = setup(0);
    let tipper = Address::generate(&f.env);
    let creator = Address::generate(&f.env);
    f.token_admin.mint(&tipper, &(10 * ONE_XLM));

    f.client.tip(
        &tipper,
        &creator,
        &f.token,
        &str(&f.env, "ttl-post"),
        &ONE_XLM,
        &str(&f.env, ""),
    );

    let contract_id = f.client.address.clone();
    f.env.as_contract(&contract_id, || {
        let tip_ttl = f.env.storage().persistent().get_ttl(&DataKey::Tip(1));
        // Initialized well above the 30-day threshold and extended to ~90 days.
        assert!(tip_ttl > PERSISTENT_TTL_THRESHOLD);
        let count_ttl = f
            .env
            .storage()
            .persistent()
            .get_ttl(&DataKey::PostTipCount(str(&f.env, "ttl-post")));
        assert!(count_ttl > PERSISTENT_TTL_THRESHOLD);
    });
}
