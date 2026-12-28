#![no_std]
//! Linkora Social — on-chain social tipping & creator handle primitive for Stellar.
//!
//! Built for Stellar Hacks: Full Orbit (2026).
//!
//! What it does:
//! - Atomic multi-token tipping (`tip`) of XLM (via its Stellar Asset Contract) or any
//!   SEP-41/Stellar Asset token directly from tipper to creator, with an optional,
//!   admin-capped protocol fee (`fee_bps`, hard-capped at 5%).
//! - Human-readable, self-sovereign creator handles (`register_handle`, `tip_handle`,
//!   `resolve_handle`) so users can tip `@alice` instead of pasting a `G...` address.
//! - Verifiable, queryable social receipts: per-tip records (`get_tip`), global tip count,
//!   per-post tip count and gross volume (`post_tip_count`, `post_tip_total`), and
//!   per-creator net earnings and tip counts per token (`creator_earned`,
//!   `creator_tip_count`).
//! - Automatic storage TTL extensions on every write (and on `get_tip` reads) so active
//!   social records do not expire silently.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env,
    String,
};

/// Hard cap on protocol fee: 500 bps = 5.00%.
pub const MAX_FEE_BPS: u32 = 500;
/// Basis points denominator (10_000 bps = 100%).
const BPS_DENOMINATOR: i128 = 10_000;

/// Handle constraints (ASCII, lowercase, unambiguous).
pub const MIN_HANDLE_LEN: u32 = 3;
pub const MAX_HANDLE_LEN: u32 = 20;

/// Input size limits keep storage predictable and bound event sizes.
pub const MAX_POST_ID_LEN: u32 = 128;
pub const MAX_MESSAGE_LEN: u32 = 280;

/// 5-second ledgers -> 17,280 ledgers/day.
const LEDGERS_PER_DAY: u32 = 17_280;
/// Bump persistent entries when remaining TTL drops below 30 days to ~90 days.
const PERSISTENT_TTL_THRESHOLD: u32 = 30 * LEDGERS_PER_DAY;
const PERSISTENT_TTL_EXTEND: u32 = 90 * LEDGERS_PER_DAY;
/// Bump instance storage when remaining TTL drops below 30 days to ~90 days.
const INSTANCE_TTL_THRESHOLD: u32 = 30 * LEDGERS_PER_DAY;
const INSTANCE_TTL_EXTEND: u32 = 90 * LEDGERS_PER_DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    InvalidAmount = 4,
    SelfTip = 5,
    InvalidPostId = 6,
    MessageTooLong = 7,
    InvalidHandle = 8,
    HandleTaken = 9,
    AlreadyHasHandle = 10,
    HandleNotFound = 11,
    InvalidFeeBps = 12,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub treasury: Address,
    /// Protocol fee in basis points (e.g. 50 = 0.5%), capped at `MAX_FEE_BPS`.
    pub fee_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TipRecord {
    /// Sequential 1-based tip ID.
    pub id: u64,
    pub from: Address,
    pub to: Address,
    /// Token contract address used for the tip (e.g. native XLM SAC).
    pub token: Address,
    /// Off-chain post identifier (e.g. post UUID / content hash) this tip belongs to.
    pub post_id: String,
    /// Gross amount paid by the tipper, in token base units (stroops for XLM: 1 XLM = 10^7).
    pub amount: i128,
    /// Protocol fee transferred to treasury, in base units.
    pub fee: i128,
    /// Net amount received by the creator (`amount - fee`), in base units.
    pub net: i128,
    pub message: String,
    /// Ledger timestamp (seconds since Unix epoch) when the tip was recorded.
    pub timestamp: u64,
}

#[contracttype]
pub enum DataKey {
    Config,
    TipCount,
    Tip(u64),
    PostTipCount(String),
    PostTipTotal(String, Address),
    CreatorEarned(Address, Address),
    CreatorTipCount(Address),
    HandleOwner(String),
    OwnerHandle(Address),
}

#[contract]
pub struct LinkoraSocial;

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
}

fn get_config(env: &Env) -> Result<Config, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(Error::NotInitialized)
}

fn validate_handle(handle: &String) -> Result<(), Error> {
    let len = handle.len();
    if !(MIN_HANDLE_LEN..=MAX_HANDLE_LEN).contains(&len) {
        return Err(Error::InvalidHandle);
    }
    let mut buf = [0u8; MAX_HANDLE_LEN as usize];
    let slice = &mut buf[..len as usize];
    handle.copy_into_slice(slice);
    for (i, b) in slice.iter().enumerate() {
        let valid = if i == 0 {
            b.is_ascii_lowercase()
        } else {
            b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_'
        };
        if !valid {
            return Err(Error::InvalidHandle);
        }
    }
    Ok(())
}

fn do_tip(
    env: &Env,
    from: Address,
    to: Address,
    token_address: Address,
    post_id: String,
    amount: i128,
    message: String,
) -> Result<u64, Error> {
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    if from == to {
        return Err(Error::SelfTip);
    }
    if post_id.is_empty() || post_id.len() > MAX_POST_ID_LEN {
        return Err(Error::InvalidPostId);
    }
    if message.len() > MAX_MESSAGE_LEN {
        return Err(Error::MessageTooLong);
    }

    let config = get_config(env)?;
    let fee = amount
        .checked_mul(config.fee_bps as i128)
        .ok_or(Error::InvalidAmount)?
        / BPS_DENOMINATOR;
    let net = amount - fee;
    if net <= 0 {
        return Err(Error::InvalidAmount);
    }

    // Atomic value transfer via the token's Stellar Asset Contract / SEP-41 interface.
    // `from` authorized this `tip`/`tip_handle` invocation; Soroban auth propagates
    // to these token transfers during simulation and submission.
    let token_client = token::Client::new(env, &token_address);
    token_client.transfer(&from, &to, &net);
    if fee > 0 {
        token_client.transfer(&from, &config.treasury, &fee);
    }

    let count: u64 = env
        .storage()
        .instance()
        .get(&DataKey::TipCount)
        .unwrap_or(0u64)
        .checked_add(1u64)
        .ok_or(Error::InvalidAmount)?;

    let record = TipRecord {
        id: count,
        from: from.clone(),
        to: to.clone(),
        token: token_address.clone(),
        post_id: post_id.clone(),
        amount,
        fee,
        net,
        message,
        timestamp: env.ledger().timestamp(),
    };

    let persistent = env.storage().persistent();

    let tip_key = DataKey::Tip(count);
    persistent.set(&tip_key, &record);
    persistent.extend_ttl(&tip_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);

    let post_count_key = DataKey::PostTipCount(post_id.clone());
    let post_count: u64 = persistent.get(&post_count_key).unwrap_or(0) + 1;
    persistent.set(&post_count_key, &post_count);
    persistent.extend_ttl(
        &post_count_key,
        PERSISTENT_TTL_THRESHOLD,
        PERSISTENT_TTL_EXTEND,
    );

    let post_total_key = DataKey::PostTipTotal(post_id.clone(), token_address.clone());
    let post_total: i128 = persistent.get(&post_total_key).unwrap_or(0) + amount;
    persistent.set(&post_total_key, &post_total);
    persistent.extend_ttl(
        &post_total_key,
        PERSISTENT_TTL_THRESHOLD,
        PERSISTENT_TTL_EXTEND,
    );

    let earned_key = DataKey::CreatorEarned(to.clone(), token_address.clone());
    let earned: i128 = persistent.get(&earned_key).unwrap_or(0) + net;
    persistent.set(&earned_key, &earned);
    persistent.extend_ttl(&earned_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);

    let creator_tips_key = DataKey::CreatorTipCount(to.clone());
    let creator_tips: u64 = persistent.get(&creator_tips_key).unwrap_or(0) + 1;
    persistent.set(&creator_tips_key, &creator_tips);
    persistent.extend_ttl(
        &creator_tips_key,
        PERSISTENT_TTL_THRESHOLD,
        PERSISTENT_TTL_EXTEND,
    );

    env.storage().instance().set(&DataKey::TipCount, &count);
    bump_instance(env);

    env.events().publish(
        (symbol_short!("tip"), from, to),
        (count, token_address, post_id, amount, fee, net),
    );

    Ok(count)
}

#[contractimpl]
impl LinkoraSocial {
    /// Contract constructor — runs atomically at deploy time (no front-runnable init).
    pub fn __constructor(env: Env, admin: Address, treasury: Address, fee_bps: u32) {
        if fee_bps > MAX_FEE_BPS {
            env.panic_with_error(Error::InvalidFeeBps);
        }
        let config = Config {
            admin,
            treasury,
            fee_bps,
        };
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage().instance().set(&DataKey::TipCount, &0u64);
        bump_instance(&env);
    }

    /// Tip a creator address directly. Transfers tokens atomically and records the tip.
    pub fn tip(
        env: Env,
        from: Address,
        to: Address,
        token: Address,
        post_id: String,
        amount: i128,
        message: String,
    ) -> Result<u64, Error> {
        from.require_auth();
        do_tip(&env, from, to, token, post_id, amount, message)
    }

    /// Tip a creator by their registered handle (e.g. "alice") — no G-address needed.
    pub fn tip_handle(
        env: Env,
        from: Address,
        handle: String,
        token: Address,
        post_id: String,
        amount: i128,
        message: String,
    ) -> Result<u64, Error> {
        from.require_auth();
        let to: Address = env
            .storage()
            .persistent()
            .get(&DataKey::HandleOwner(handle))
            .ok_or(Error::HandleNotFound)?;
        do_tip(&env, from, to, token, post_id, amount, message)
    }

    /// Claim a unique handle for an address. Handles are immutable per address to prevent
    /// handle hijacking/squatting resale. Re-registering the same handle is idempotent.
    pub fn register_handle(
        env: Env,
        owner: Address,
        handle: String,
    ) -> Result<(), Error> {
        owner.require_auth();
        validate_handle(&handle)?;

        let persistent = env.storage().persistent();

        if let Some(existing) = persistent.get::<DataKey, String>(&DataKey::OwnerHandle(owner.clone()))
        {
            if existing == handle {
                return Ok(());
            }
            return Err(Error::AlreadyHasHandle);
        }

        if persistent
            .has(&DataKey::HandleOwner(handle.clone()))
        {
            return Err(Error::HandleTaken);
        }

        let owner_key = DataKey::OwnerHandle(owner.clone());
        persistent.set(&owner_key, &handle);
        persistent.extend_ttl(&owner_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);

        let handle_key = DataKey::HandleOwner(handle.clone());
        persistent.set(&handle_key, &owner);
        persistent.extend_ttl(&handle_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);

        bump_instance(&env);
        env.events()
            .publish((symbol_short!("handle"), owner), handle);

        Ok(())
    }

    /// Resolve a handle to its owner address, or `None` if unregistered.
    pub fn resolve_handle(env: Env, handle: String) -> Option<Address> {
        let key = DataKey::HandleOwner(handle);
        let owner: Option<Address> = env.storage().persistent().get(&key);
        if owner.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
        }
        owner
    }

    /// Look up the handle owned by an address, or `None` if none registered.
    pub fn handle_of(env: Env, owner: Address) -> Option<String> {
        env.storage().persistent().get(&DataKey::OwnerHandle(owner))
    }

    /// Fetch a single tip record by its sequential ID (1-based).
    pub fn get_tip(env: Env, id: u64) -> Option<TipRecord> {
        let key = DataKey::Tip(id);
        let record: Option<TipRecord> = env.storage().persistent().get(&key);
        if record.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
        }
        record
    }

    /// Total number of tips ever recorded by this contract.
    pub fn tip_count(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::TipCount).unwrap_or(0)
    }

    /// Number of tips attached to a given post ID (across all tokens).
    pub fn post_tip_count(env: Env, post_id: String) -> u64 {
        env.storage()
            .persistent()
            .get(&DataKey::PostTipCount(post_id))
            .unwrap_or(0)
    }

    /// Gross tip volume (in token base units) attached to a post for a given token.
    pub fn post_tip_total(env: Env, post_id: String, token: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::PostTipTotal(post_id, token))
            .unwrap_or(0)
    }

    /// Cumulative net earnings (after protocol fee) for a creator in a given token.
    pub fn creator_earned(env: Env, creator: Address, token: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::CreatorEarned(creator, token))
            .unwrap_or(0)
    }

    /// Number of tips received by a creator (across all tokens).
    pub fn creator_tip_count(env: Env, creator: Address) -> u64 {
        env.storage()
            .persistent()
            .get(&DataKey::CreatorTipCount(creator))
            .unwrap_or(0)
    }

    /// Current protocol configuration.
    pub fn get_config(env: Env) -> Result<Config, Error> {
        get_config(&env)
    }

    /// Hard maximum protocol fee in bps (5%).
    pub fn max_fee_bps() -> u32 {
        MAX_FEE_BPS
    }

    /// Admin-only: update the protocol fee (`fee_bps <= MAX_FEE_BPS`).
    pub fn set_fee_bps(env: Env, caller: Address, fee_bps: u32) -> Result<(), Error> {
        let mut config = get_config(&env)?;
        if caller != config.admin {
            return Err(Error::Unauthorized);
        }
        caller.require_auth();
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::InvalidFeeBps);
        }
        config.fee_bps = fee_bps;
        env.storage().instance().set(&DataKey::Config, &config);
        bump_instance(&env);
        Ok(())
    }

    /// Admin-only: upgrade contract code in place (compatible with Stellar Registry upgrades).
    pub fn upgrade(
        env: Env,
        caller: Address,
        new_wasm_hash: BytesN<32>,
    ) -> Result<(), Error> {
        let config = get_config(&env)?;
        if caller != config.admin {
            return Err(Error::Unauthorized);
        }
        caller.require_auth();
        bump_instance(&env);
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }
}

#[cfg(test)]
mod test;
