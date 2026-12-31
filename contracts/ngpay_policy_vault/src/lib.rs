#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes,
    BytesN, Env, Vec,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const PERSISTENT_BUMP: u32 = 90 * DAY_IN_LEDGERS;
/// A signed PQ freeze must be used promptly: expiry may be at most this far
/// in the future, so a leaked/pre-signed freeze cannot stay live for months.
const MAX_FREEZE_TTL_SECS: u64 = 86_400;
/// Bound the rolling-window spend log. Beyond this many entries the oldest
/// half is compacted into one entry stamped with the newest merged
/// timestamp, which can only keep amounts counting *longer* (never frees
/// cap early), so the cap invariant is preserved.
const MAX_SPEND_LOG_ENTRIES: u32 = 256;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    InvalidAmount = 1,
    InvalidPeriod = 2,
    AllowanceNotFound = 3,
    VaultFrozen = 4,
    PeriodLimitExceeded = 5,
    MerchantNotAllowed = 6,
    InsufficientVaultBalance = 7,
    PqGuardianNotSet = 8,
    /// `create_allowance` for a (sponsor, beneficiary) pair that already has
    /// a policy. Refusing protects spent/frozen/balance from being reset;
    /// use `update_allowance` / `topup_allowance` instead.
    AllowanceAlreadyExists = 9,
    /// Freeze message is not the canonical bound v2 format (wrong contract,
    /// sponsor, beneficiary, nonce or expiry encoding).
    PqFreezeMessageInvalid = 10,
    /// Freeze message expiry is in the past.
    PqFreezeExpired = 11,
    /// Freeze nonce was already consumed (or is not greater than the last
    /// consumed nonce): replay refused.
    PqFreezeReplay = 12,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowancePolicy {
    pub sponsor: Address,
    pub beneficiary: Address,
    pub token: Address,
    pub period_secs: u64,
    pub max_per_period: i128,
    /// Timestamp of the oldest spend still inside the rolling window
    /// (or of creation / last full expiry when nothing counts).
    pub window_start: u64,
    /// Sum of spends whose timestamp is within `period_secs` of now.
    /// Recomputed from the spend log on every read/write.
    pub window_spent: i128,
    pub total_spent: i128,
    pub balance: i128,
    pub frozen: bool,
    pub merchant_allowlist: Vec<Address>,
}

/// One spend inside the rolling window. Stored separately from
/// `AllowancePolicy` so the policy struct shape (and any policy written by
/// the previous contract version) stays readable after an upgrade.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendEntry {
    pub timestamp: u64,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Policy(Address, Address),       // (sponsor, beneficiary)
    PqGuardian(Address),            // sponsor -> ML-DSA-65 public key (1952 bytes)
    SpendLog(Address, Address),     // (sponsor, beneficiary) -> Vec<SpendEntry>
    PqFreezeNonce(Address, Address), // (sponsor, beneficiary) -> last consumed u64 nonce
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowanceCreated {
    #[topic]
    pub sponsor: Address,
    #[topic]
    pub beneficiary: Address,
    pub token: Address,
    pub max_per_period: i128,
    pub period_secs: u64,
    pub funded_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowanceUpdated {
    #[topic]
    pub sponsor: Address,
    #[topic]
    pub beneficiary: Address,
    pub max_per_period: i128,
    pub period_secs: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowanceSpent {
    #[topic]
    pub sponsor: Address,
    #[topic]
    pub beneficiary: Address,
    pub merchant: Address,
    pub amount: i128,
    pub window_remaining: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PqEmergencyLocked {
    #[topic]
    pub sponsor: Address,
    #[topic]
    pub beneficiary: Address,
    pub timestamp: u64,
    pub nonce: u64,
}

fn bump_ttl(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, DAY_IN_LEDGERS, PERSISTENT_BUMP);
}

fn store_policy(env: &Env, key: &DataKey, policy: &AllowancePolicy) {
    env.storage().persistent().set(key, policy);
    bump_ttl(env, key);
}

/// Spend entries still inside the rolling window at `now`, plus their sum.
/// A spend counts while `now < timestamp + period_secs` and stops counting
/// exactly `period_secs` after it happened — a true rolling window, not a
/// fixed window that resets all at once.
///
/// Legacy policies (written before the spend log existed) have no log; if
/// such a policy carries `window_spent > 0` inside its old fixed window it
/// is seeded as one entry at `window_start`, so upgrading never frees cap
/// that was already spent.
fn pruned_spend_log(
    env: &Env,
    policy: &AllowancePolicy,
    now: u64,
) -> (Vec<SpendEntry>, i128) {
    let key = DataKey::SpendLog(policy.sponsor.clone(), policy.beneficiary.clone());
    let stored: Option<Vec<SpendEntry>> = env.storage().persistent().get(&key);
    let mut log = Vec::new(env);
    let mut sum: i128 = 0;
    match stored {
        Some(entries) => {
            for entry in entries.iter() {
                if entry.timestamp.saturating_add(policy.period_secs) > now {
                    sum += entry.amount;
                    log.push_back(entry);
                }
            }
        }
        None => {
            if policy.window_spent > 0
                && policy.window_start.saturating_add(policy.period_secs) > now
            {
                sum = policy.window_spent;
                log.push_back(SpendEntry {
                    timestamp: policy.window_start,
                    amount: policy.window_spent,
                });
            }
        }
    }
    (log, sum)
}

fn store_spend_log(env: &Env, policy: &AllowancePolicy, log: &Vec<SpendEntry>) {
    let key = DataKey::SpendLog(policy.sponsor.clone(), policy.beneficiary.clone());
    env.storage().persistent().set(&key, log);
    bump_ttl(env, &key);
}

/// Refresh a policy's window fields from the pruned log (in memory only).
fn refresh_window(policy: &mut AllowancePolicy, log: &Vec<SpendEntry>, sum: i128, now: u64) {
    policy.window_spent = sum;
    policy.window_start = match log.first() {
        Some(entry) => entry.timestamp,
        None => now,
    };
}

/// Ranges of the first 7 `:`-separated fields of `message`. Anything after
/// the 7th field (the free-text reason) is ignored by validation but is
/// still covered by the signature. Returns fewer than 7 ranges' worth of
/// count when the message is malformed.
fn freeze_field_ranges(message: &Bytes) -> ([(u32, u32); 7], u32) {
    let mut ranges = [(0u32, 0u32); 7];
    let mut count: u32 = 0;
    let mut start: u32 = 0;
    let len = message.len();
    let mut i: u32 = 0;
    while i < len {
        if message.get(i) == Some(b':') && count < 7 {
            ranges[count as usize] = (start, i);
            count += 1;
            start = i + 1;
            if count == 7 {
                return (ranges, count);
            }
        }
        i += 1;
    }
    if count < 7 {
        ranges[count as usize] = (start, len);
        count += 1;
    }
    (ranges, count)
}

fn field_eq(message: &Bytes, range: (u32, u32), expected: &Bytes) -> bool {
    if range.1 - range.0 != expected.len() {
        return false;
    }
    let mut i: u32 = 0;
    while i < expected.len() {
        if message.get(range.0 + i) != expected.get(i) {
            return false;
        }
        i += 1;
    }
    true
}

/// Canonical decimal u64: digits only, no sign/space, no leading zeros
/// (except the single digit `0`). Matches `src/lib/pq.ts` exactly.
fn parse_u64_field(message: &Bytes, range: (u32, u32)) -> Option<u64> {
    if range.0 >= range.1 {
        return None;
    }
    if range.1 - range.0 > 1 && message.get(range.0) == Some(b'0') {
        return None;
    }
    let mut value: u64 = 0;
    let mut i = range.0;
    while i < range.1 {
        let digit = message.get(i)?;
        if !(b'0'..=b'9').contains(&digit) {
            return None;
        }
        value = value
            .checked_mul(10)?
            .checked_add((digit - b'0') as u64)?;
        i += 1;
    }
    Some(value)
}

/// Validate the canonical bound freeze message:
///
/// `FREEZE:v2:{contractId}:{sponsor}:{beneficiary}:{nonce}:{expiry}[:{reason}]`
///
/// The contract, sponsor and beneficiary in the signed bytes must equal
/// this contract and the call arguments, the expiry must be in the future
/// (and at most `MAX_FREEZE_TTL_SECS` out), and the nonce must be greater
/// than the last consumed nonce for this (sponsor, beneficiary). This is
/// what makes a freeze signature single-use and non-transferable between
/// vaults, sponsors, beneficiaries or deployments. `src/lib/pq.ts`
/// (`buildPqFreezeMessage`) produces exactly this format.
fn validate_freeze_message(
    env: &Env,
    sponsor: &Address,
    beneficiary: &Address,
    message: &Bytes,
    last_consumed_nonce: u64,
    now: u64,
) -> Result<(u64, u64), VaultError> {
    let (ranges, count) = freeze_field_ranges(message);
    if count != 7 {
        return Err(VaultError::PqFreezeMessageInvalid);
    }
    let contract_bytes = env.current_contract_address().to_string().to_bytes();
    let sponsor_bytes = sponsor.to_string().to_bytes();
    let beneficiary_bytes = beneficiary.to_string().to_bytes();
    if !field_eq(message, ranges[0], &Bytes::from_slice(env, b"FREEZE"))
        || !field_eq(message, ranges[1], &Bytes::from_slice(env, b"v2"))
        || !field_eq(message, ranges[2], &contract_bytes)
        || !field_eq(message, ranges[3], &sponsor_bytes)
        || !field_eq(message, ranges[4], &beneficiary_bytes)
    {
        return Err(VaultError::PqFreezeMessageInvalid);
    }
    let nonce = parse_u64_field(message, ranges[5])
        .ok_or(VaultError::PqFreezeMessageInvalid)?;
    let expiry = parse_u64_field(message, ranges[6])
        .ok_or(VaultError::PqFreezeMessageInvalid)?;
    if nonce == 0 {
        return Err(VaultError::PqFreezeMessageInvalid);
    }
    if expiry < now {
        return Err(VaultError::PqFreezeExpired);
    }
    if expiry > now.saturating_add(MAX_FREEZE_TTL_SECS) {
        return Err(VaultError::PqFreezeMessageInvalid);
    }
    if nonce <= last_consumed_nonce {
        return Err(VaultError::PqFreezeReplay);
    }
    Ok((nonce, expiry))
}

#[contract]
pub struct NgpayPolicyVault;

#[contractimpl]
impl NgpayPolicyVault {
    /// Create and fund a delegated rolling-budget allowance vault for a family member,
    /// remote teammate, or AI agent (Protocol 27 delegated spend pattern).
    ///
    /// Refuses to overwrite an existing policy for the same
    /// (sponsor, beneficiary): re-creating must never reset spent amounts,
    /// the frozen flag or the balance. Change terms with
    /// `update_allowance`, add funds with `topup_allowance`.
    #[allow(clippy::too_many_arguments)]
    pub fn create_allowance(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
        token: Address,
        period_secs: u64,
        max_per_period: i128,
        initial_fund: i128,
        merchant_allowlist: Vec<Address>,
    ) -> Result<AllowancePolicy, VaultError> {
        sponsor.require_auth();

        if max_per_period <= 0 || initial_fund < 0 {
            return Err(VaultError::InvalidAmount);
        }
        if period_secs < 60 {
            return Err(VaultError::InvalidPeriod);
        }

        let key = DataKey::Policy(sponsor.clone(), beneficiary.clone());
        if env.storage().persistent().has(&key) {
            return Err(VaultError::AllowanceAlreadyExists);
        }

        if initial_fund > 0 {
            let sac = token::Client::new(&env, &token);
            sac.transfer(&sponsor, &env.current_contract_address(), &initial_fund);
        }

        let policy = AllowancePolicy {
            sponsor: sponsor.clone(),
            beneficiary: beneficiary.clone(),
            token: token.clone(),
            period_secs,
            max_per_period,
            window_start: env.ledger().timestamp(),
            window_spent: 0,
            total_spent: 0,
            balance: initial_fund,
            frozen: false,
            merchant_allowlist,
        };

        store_policy(&env, &key, &policy);

        AllowanceCreated {
            sponsor,
            beneficiary,
            token,
            max_per_period,
            period_secs,
            funded_amount: initial_fund,
        }
        .publish(&env);

        Ok(policy)
    }

    /// Change an existing allowance's cap, period and merchant allowlist.
    /// Balance, frozen state, total spent and the rolling-window spend log
    /// are preserved — updating terms can never launder past spending or
    /// silently unfreeze a paused allowance. The token cannot change.
    pub fn update_allowance(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
        period_secs: u64,
        max_per_period: i128,
        merchant_allowlist: Vec<Address>,
    ) -> Result<AllowancePolicy, VaultError> {
        sponsor.require_auth();
        if max_per_period <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        if period_secs < 60 {
            return Err(VaultError::InvalidPeriod);
        }

        let key = DataKey::Policy(sponsor.clone(), beneficiary.clone());
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::AllowanceNotFound)?;

        policy.period_secs = period_secs;
        policy.max_per_period = max_per_period;
        policy.merchant_allowlist = merchant_allowlist;

        // Recompute the rolling window under the new period immediately so
        // reads are accurate (a shorter period may free old spends; a
        // longer one keeps them counting — neither resets them).
        let now = env.ledger().timestamp();
        let (log, sum) = pruned_spend_log(&env, &policy, now);
        refresh_window(&mut policy, &log, sum, now);
        store_spend_log(&env, &policy, &log);
        store_policy(&env, &key, &policy);

        AllowanceUpdated {
            sponsor,
            beneficiary,
            max_per_period,
            period_secs,
        }
        .publish(&env);

        Ok(policy)
    }

    pub fn topup_allowance(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
        amount: i128,
    ) -> Result<AllowancePolicy, VaultError> {
        sponsor.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let key = DataKey::Policy(sponsor.clone(), beneficiary);
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::AllowanceNotFound)?;

        let sac = token::Client::new(&env, &policy.token);
        sac.transfer(&sponsor, &env.current_contract_address(), &amount);

        policy.balance += amount;
        store_policy(&env, &key, &policy);

        Ok(policy)
    }

    /// Beneficiary spends directly to an approved merchant within rolling period limits.
    /// The cap applies to any rolling `period_secs` window: each spend stops
    /// counting exactly `period_secs` after it happened.
    pub fn spend_allowance(
        env: Env,
        beneficiary: Address,
        sponsor: Address,
        merchant: Address,
        amount: i128,
    ) -> Result<AllowancePolicy, VaultError> {
        beneficiary.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let key = DataKey::Policy(sponsor.clone(), beneficiary.clone());
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::AllowanceNotFound)?;

        if policy.frozen {
            return Err(VaultError::VaultFrozen);
        }
        if policy.balance < amount {
            return Err(VaultError::InsufficientVaultBalance);
        }

        // Enforce optional merchant allowlist
        if !policy.merchant_allowlist.is_empty() {
            let mut allowed = false;
            for m in policy.merchant_allowlist.iter() {
                if m == merchant {
                    allowed = true;
                    break;
                }
            }
            if !allowed {
                return Err(VaultError::MerchantNotAllowed);
            }
        }

        // True rolling window: sum spends younger than one period.
        let now = env.ledger().timestamp();
        let (mut log, window_sum) = pruned_spend_log(&env, &policy, now);
        let new_window_sum = window_sum
            .checked_add(amount)
            .ok_or(VaultError::PeriodLimitExceeded)?;
        if new_window_sum > policy.max_per_period {
            return Err(VaultError::PeriodLimitExceeded);
        }

        let sac = token::Client::new(&env, &policy.token);
        sac.transfer(&env.current_contract_address(), &merchant, &amount);

        log.push_back(SpendEntry {
            timestamp: now,
            amount,
        });
        if log.len() > MAX_SPEND_LOG_ENTRIES {
            // Compact the oldest half into one entry stamped with the
            // newest merged timestamp (conservative: frees cap later,
            // never earlier).
            let half = log.len() / 2;
            let mut merged_amount: i128 = 0;
            let mut merged_ts: u64 = now;
            let mut compacted = Vec::new(&env);
            let mut i: u32 = 0;
            while i < log.len() {
                let entry = log.get_unchecked(i);
                if i < half {
                    merged_amount += entry.amount;
                    merged_ts = entry.timestamp;
                } else {
                    if i == half {
                        compacted.push_back(SpendEntry {
                            timestamp: merged_ts,
                            amount: merged_amount,
                        });
                    }
                    compacted.push_back(entry);
                }
                i += 1;
            }
            log = compacted;
        }
        store_spend_log(&env, &policy, &log);

        policy.total_spent += amount;
        policy.balance -= amount;
        refresh_window(&mut policy, &log, new_window_sum, now);
        store_policy(&env, &key, &policy);

        AllowanceSpent {
            sponsor,
            beneficiary,
            merchant,
            amount,
            window_remaining: policy.max_per_period - policy.window_spent,
        }
        .publish(&env);

        Ok(policy)
    }

    /// Instant 1-tap sponsor freeze or unfreeze.
    pub fn set_frozen(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
        frozen: bool,
    ) -> Result<AllowancePolicy, VaultError> {
        sponsor.require_auth();
        let key = DataKey::Policy(sponsor, beneficiary);
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::AllowanceNotFound)?;
        policy.frozen = frozen;
        store_policy(&env, &key, &policy);
        Ok(policy)
    }

    /// Sponsor withdraws remaining unspent balance back to their own wallet.
    pub fn withdraw_unspent(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
        amount: i128,
    ) -> Result<AllowancePolicy, VaultError> {
        sponsor.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let key = DataKey::Policy(sponsor.clone(), beneficiary);
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::AllowanceNotFound)?;
        if policy.balance < amount {
            return Err(VaultError::InsufficientVaultBalance);
        }

        let sac = token::Client::new(&env, &policy.token);
        sac.transfer(&env.current_contract_address(), &sponsor, &amount);

        policy.balance -= amount;
        store_policy(&env, &key, &policy);
        Ok(policy)
    }

    /// Register a Protocol 30 CAP-87 Post-Quantum ML-DSA-65 (FIPS 204) guardian key
    /// capable of triggering an emergency freeze even if an Ed25519 key is compromised.
    /// Sponsor-authenticated rotation is allowed; consumed freeze nonces are
    /// NOT reset by rotation, so an old guardian's signatures stay dead.
    pub fn set_pq_guardian(
        env: Env,
        sponsor: Address,
        ml_dsa_65_pubkey: BytesN<1952>,
    ) -> Result<(), VaultError> {
        sponsor.require_auth();
        let key = DataKey::PqGuardian(sponsor);
        env.storage().persistent().set(&key, &ml_dsa_65_pubkey);
        bump_ttl(&env, &key);
        Ok(())
    }

    /// Verify a FIPS 204 ML-DSA-65 post-quantum signature on-chain via Stellar Protocol 30
    /// host function `ml_dsa_65_verify` and freeze the vault immediately.
    ///
    /// The signed message must be the canonical bound v2 format (see
    /// `validate_freeze_message`): it names this contract, the sponsor and
    /// the beneficiary, and carries a single-use monotonic nonce plus a
    /// short expiry. The nonce is consumed on success, so the same
    /// signature can never freeze again after an unfreeze, and a signature
    /// made for another beneficiary/vault/deployment is rejected before
    /// signature verification even runs.
    pub fn pq_emergency_freeze(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
        message: Bytes,
        signature: BytesN<3309>,
    ) -> Result<AllowancePolicy, VaultError> {
        let guardian_key = DataKey::PqGuardian(sponsor.clone());
        let pubkey: BytesN<1952> = env
            .storage()
            .persistent()
            .get(&guardian_key)
            .ok_or(VaultError::PqGuardianNotSet)?;

        // Policy must exist before anything is consumed, so a freeze aimed
        // at a missing allowance does not burn the nonce.
        let key = DataKey::Policy(sponsor.clone(), beneficiary.clone());
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::AllowanceNotFound)?;

        let nonce_key = DataKey::PqFreezeNonce(sponsor.clone(), beneficiary.clone());
        let last_consumed_nonce: u64 = env
            .storage()
            .persistent()
            .get(&nonce_key)
            .unwrap_or(0);
        let now = env.ledger().timestamp();
        let (nonce, _expiry) = validate_freeze_message(
            &env,
            &sponsor,
            &beneficiary,
            &message,
            last_consumed_nonce,
            now,
        )?;

        // Native Protocol 30 "Bell" CAP-87 Post-Quantum verification (traps on invalid signature)
        let context = Bytes::from_slice(&env, b"ngPAY-PQ-FREEZE-v1");
        env.crypto()
            .ml_dsa_65_verify(&pubkey, &message, &signature, &context);

        // Consume the nonce first, then freeze: this signature is now dead
        // even if the sponsor unfreezes a second later.
        env.storage().persistent().set(&nonce_key, &nonce);
        bump_ttl(&env, &nonce_key);
        bump_ttl(&env, &guardian_key);

        policy.frozen = true;
        store_policy(&env, &key, &policy);

        PqEmergencyLocked {
            sponsor,
            beneficiary,
            timestamp: now,
            nonce,
        }
        .publish(&env);

        Ok(policy)
    }

    pub fn get_policy(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
    ) -> Result<AllowancePolicy, VaultError> {
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(sponsor, beneficiary))
            .ok_or(VaultError::AllowanceNotFound)?;
        // Report the rolling window as of now, not as of the last write.
        let now = env.ledger().timestamp();
        let (log, sum) = pruned_spend_log(&env, &policy, now);
        refresh_window(&mut policy, &log, sum, now);
        Ok(policy)
    }

    pub fn has_pq_guardian(env: Env, sponsor: Address) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::PqGuardian(sponsor))
    }

    /// Last consumed PQ freeze nonce for this allowance (0 = none yet).
    /// Clients must sign with a strictly greater nonce.
    pub fn get_pq_freeze_nonce(env: Env, sponsor: Address, beneficiary: Address) -> u64 {
        env.storage()
            .persistent()
            .get(&DataKey::PqFreezeNonce(sponsor, beneficiary))
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};

    const T0: u64 = 1_767_000_000;

    fn setup(env: &Env) -> (NgpayPolicyVaultClient<'_>, Address, Address, Address, Address) {
        env.mock_all_auths();
        env.ledger().set_timestamp(T0);
        let vault_id = env.register(NgpayPolicyVault, ());
        let client = NgpayPolicyVaultClient::new(env, &vault_id);
        let token_admin = Address::generate(env);
        let sac_addr = env
            .register_stellar_asset_contract_v2(token_admin)
            .address();
        let sponsor = Address::generate(env);
        let beneficiary = Address::generate(env);
        StellarAssetClient::new(env, &sac_addr).mint(&sponsor, &2_000_000_000);
        (client, vault_id, sac_addr, sponsor, beneficiary)
    }

    fn freeze_message(
        env: &Env,
        vault: &Address,
        sponsor: &Address,
        beneficiary: &Address,
        nonce: &[u8],
        expiry: &[u8],
    ) -> Bytes {
        let mut m = Bytes::from_slice(env, b"FREEZE:v2:");
        m.append(&vault.to_string().to_bytes());
        m.push_back(b':');
        m.append(&sponsor.to_string().to_bytes());
        m.push_back(b':');
        m.append(&beneficiary.to_string().to_bytes());
        m.push_back(b':');
        m.extend_from_slice(nonce);
        m.push_back(b':');
        m.extend_from_slice(expiry);
        m.extend_from_slice(b":emergency-lock");
        m
    }

    #[test]
    fn test_delegated_allowance_limits_allowlist_rollover_and_freeze() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(T0);

        let vault_id = env.register(NgpayPolicyVault, ());
        let client = NgpayPolicyVaultClient::new(&env, &vault_id);

        let token_admin = Address::generate(&env);
        let sac_addr = env
            .register_stellar_asset_contract_v2(token_admin.clone())
            .address();
        let sac_admin = StellarAssetClient::new(&env, &sac_addr);
        let token = TokenClient::new(&env, &sac_addr);

        let sponsor = Address::generate(&env);
        let beneficiary = Address::generate(&env);
        let aws_merchant = Address::generate(&env);
        let random_merchant = Address::generate(&env);

        sac_admin.mint(&sponsor, &2_000_000_000); // 200 USDC

        let mut allowlist = Vec::new(&env);
        allowlist.push_back(aws_merchant.clone());

        // $50/week max, funded with $150
        let policy = client.create_allowance(
            &sponsor,
            &beneficiary,
            &sac_addr,
            &(7 * 86_400),
            &500_000_000,
            &1_500_000_000,
            &allowlist,
        );
        assert_eq!(policy.balance, 1_500_000_000);

        // Allowed merchant within weekly budget succeeds
        client.spend_allowance(&beneficiary, &sponsor, &aws_merchant, &300_000_000);
        assert_eq!(token.balance(&aws_merchant), 300_000_000);

        // Exceeding remaining $20 weekly cap reverts
        let over = client.try_spend_allowance(&beneficiary, &sponsor, &aws_merchant, &250_000_000);
        assert_eq!(over, Err(Ok(VaultError::PeriodLimitExceeded)));

        // Non-allowlisted merchant reverts
        let bad_m =
            client.try_spend_allowance(&beneficiary, &sponsor, &random_merchant, &10_000_000);
        assert_eq!(bad_m, Err(Ok(VaultError::MerchantNotAllowed)));

        // Advance 7 days -> the first spend ages out of the rolling window
        env.ledger().set_timestamp(T0 + 7 * 86_400 + 1);
        client.spend_allowance(&beneficiary, &sponsor, &aws_merchant, &400_000_000);
        assert_eq!(token.balance(&aws_merchant), 700_000_000);

        // 1-tap sponsor freeze blocks further spending
        client.set_frozen(&sponsor, &beneficiary, &true);
        let frozen_err =
            client.try_spend_allowance(&beneficiary, &sponsor, &aws_merchant, &10_000_000);
        assert_eq!(frozen_err, Err(Ok(VaultError::VaultFrozen)));
    }

    #[test]
    fn test_create_allowance_refuses_overwrite_and_update_preserves_state() {
        let env = Env::default();
        let (client, _vault, sac_addr, sponsor, beneficiary) = setup(&env);
        let token = TokenClient::new(&env, &sac_addr);
        let merchant = Address::generate(&env);
        let empty = Vec::new(&env);

        client.create_allowance(
            &sponsor,
            &beneficiary,
            &sac_addr,
            &3600,
            &100,
            &1_000,
            &empty,
        );
        client.spend_allowance(&beneficiary, &sponsor, &merchant, &60);
        client.set_frozen(&sponsor, &beneficiary, &true);
        let sponsor_before = token.balance(&sponsor);

        // Re-creating must refuse — and must not reset spent/frozen/balance
        // or take the new initial fund.
        let again = client.try_create_allowance(
            &sponsor,
            &beneficiary,
            &sac_addr,
            &3600,
            &10_000,
            &500,
            &empty,
        );
        assert_eq!(again, Err(Ok(VaultError::AllowanceAlreadyExists)));
        let policy = client.get_policy(&sponsor, &beneficiary);
        assert_eq!(policy.window_spent, 60);
        assert_eq!(policy.total_spent, 60);
        assert_eq!(policy.balance, 940);
        assert!(policy.frozen);
        assert_eq!(policy.max_per_period, 100);
        assert_eq!(token.balance(&sponsor), sponsor_before);

        // Explicit update changes terms but preserves everything else,
        // including the frozen flag and already-spent window amount.
        let updated = client.update_allowance(&sponsor, &beneficiary, &7200, &200, &empty);
        assert_eq!(updated.max_per_period, 200);
        assert_eq!(updated.period_secs, 7200);
        assert_eq!(updated.window_spent, 60);
        assert_eq!(updated.balance, 940);
        assert!(updated.frozen);

        // After unfreezing, the preserved 60 still counts against the new cap.
        client.set_frozen(&sponsor, &beneficiary, &false);
        let over = client.try_spend_allowance(&beneficiary, &sponsor, &merchant, &141);
        assert_eq!(over, Err(Ok(VaultError::PeriodLimitExceeded)));
        client.spend_allowance(&beneficiary, &sponsor, &merchant, &140);
    }

    #[test]
    fn test_rolling_window_ages_out_each_spend_individually() {
        let env = Env::default();
        let (client, _vault, sac_addr, sponsor, beneficiary) = setup(&env);
        let merchant = Address::generate(&env);
        let empty = Vec::new(&env);

        // Cap 100 per rolling hour.
        client.create_allowance(&sponsor, &beneficiary, &sac_addr, &3600, &100, &1_000, &empty);
        client.spend_allowance(&beneficiary, &sponsor, &merchant, &60);

        // Half an hour later another 40 fits (60 + 40 = cap).
        env.ledger().set_timestamp(T0 + 1800);
        client.spend_allowance(&beneficiary, &sponsor, &merchant, &40);
        let over = client.try_spend_allowance(&beneficiary, &sponsor, &merchant, &1);
        assert_eq!(over, Err(Ok(VaultError::PeriodLimitExceeded)));

        // Just before the first spend ages out, still full. A fixed window
        // anchored at creation would behave the same here…
        env.ledger().set_timestamp(T0 + 3599);
        let still_over = client.try_spend_allowance(&beneficiary, &sponsor, &merchant, &1);
        assert_eq!(still_over, Err(Ok(VaultError::PeriodLimitExceeded)));
        assert_eq!(client.get_policy(&sponsor, &beneficiary).window_spent, 100);

        // …but one second after the first spend is an hour old, only the
        // second spend (40) counts — a fixed window would have reset to 0
        // and wrongly allowed another 100.
        env.ledger().set_timestamp(T0 + 3601);
        assert_eq!(client.get_policy(&sponsor, &beneficiary).window_spent, 40);
        let too_much = client.try_spend_allowance(&beneficiary, &sponsor, &merchant, &61);
        assert_eq!(too_much, Err(Ok(VaultError::PeriodLimitExceeded)));
        let policy = client.spend_allowance(&beneficiary, &sponsor, &merchant, &60);
        assert_eq!(policy.window_spent, 100);
        assert_eq!(policy.window_start, T0 + 1800);
    }

    #[test]
    fn test_pq_freeze_message_binding_expiry_and_replay_validation() {
        let env = Env::default();
        let (client, vault_id, sac_addr, sponsor, beneficiary) = setup(&env);
        let other_beneficiary = Address::generate(&env);
        let empty = Vec::new(&env);
        client.create_allowance(&sponsor, &beneficiary, &sac_addr, &3600, &100, &0, &empty);
        let fake_pk = BytesN::from_array(&env, &[7u8; 1952]);
        let fake_sig = BytesN::from_array(&env, &[9u8; 3309]);
        client.set_pq_guardian(&sponsor, &fake_pk);
        assert_eq!(client.get_pq_freeze_nonce(&sponsor, &beneficiary), 0);

        // Expiry T0 + 600 = 1767000600. A message bound to a DIFFERENT
        // beneficiary is rejected as invalid before signature checking,
        // even though the call targets the real beneficiary.
        let wrong_ben = freeze_message(
            &env,
            &vault_id,
            &sponsor,
            &other_beneficiary,
            b"1001",
            b"1767000600",
        );
        let res = client.try_pq_emergency_freeze(&sponsor, &beneficiary, &wrong_ben, &fake_sig);
        assert_eq!(res, Err(Ok(VaultError::PqFreezeMessageInvalid)));

        // Legacy unbound format is rejected too.
        let legacy = Bytes::from_slice(&env, b"FREEZE:sponsor:beneficiary:emergency-lock");
        let res = client.try_pq_emergency_freeze(&sponsor, &beneficiary, &legacy, &fake_sig);
        assert_eq!(res, Err(Ok(VaultError::PqFreezeMessageInvalid)));

        // Expired (expiry before T0) is its own error.
        let expired = freeze_message(&env, &vault_id, &sponsor, &beneficiary, b"1002", b"1766999999");
        let res = client.try_pq_emergency_freeze(&sponsor, &beneficiary, &expired, &fake_sig);
        assert_eq!(res, Err(Ok(VaultError::PqFreezeExpired)));

        // Expiry more than a day out is invalid (no long-lived pre-signed freeze).
        let far = freeze_message(&env, &vault_id, &sponsor, &beneficiary, b"1003", b"1767200000");
        let res = client.try_pq_emergency_freeze(&sponsor, &beneficiary, &far, &fake_sig);
        assert_eq!(res, Err(Ok(VaultError::PqFreezeMessageInvalid)));

        // Replay: nonce at or below the last consumed nonce is refused;
        // a greater nonce validates. (Exercised directly because a valid
        // ML-DSA signature cannot be produced in this unit test; the
        // consumed-nonce write itself is in pq_emergency_freeze.)
        env.as_contract(&vault_id, || {
            let msg = freeze_message(&env, &vault_id, &sponsor, &beneficiary, b"1004", b"1767000600");
            assert_eq!(
                validate_freeze_message(&env, &sponsor, &beneficiary, &msg, 1004, T0),
                Err(VaultError::PqFreezeReplay)
            );
            assert_eq!(
                validate_freeze_message(&env, &sponsor, &beneficiary, &msg, 1005, T0),
                Err(VaultError::PqFreezeReplay)
            );
            assert_eq!(
                validate_freeze_message(&env, &sponsor, &beneficiary, &msg, 1003, T0),
                Ok((1004, 1_767_000_600))
            );
        });
    }

    #[test]
    #[should_panic]
    fn test_pq_ml_dsa_65_rejects_invalid_signature() {
        let env = Env::default();
        let (client, vault_id, sac_addr, sponsor, beneficiary) = setup(&env);
        let empty = Vec::new(&env);

        client.create_allowance(&sponsor, &beneficiary, &sac_addr, &3600, &100, &0, &empty);
        let fake_pk = BytesN::from_array(&env, &[7u8; 1952]);
        let fake_sig = BytesN::from_array(&env, &[9u8; 3309]);
        client.set_pq_guardian(&sponsor, &fake_pk);
        assert!(client.has_pq_guardian(&sponsor));

        // Well-formed bound v2 message, bogus signature: must trap inside
        // Protocol 30 CAP-87 host `ml_dsa_65_verify`.
        let msg = freeze_message(&env, &vault_id, &sponsor, &beneficiary, b"1001", b"1767000600");
        client.pq_emergency_freeze(&sponsor, &beneficiary, &msg, &fake_sig);
    }
}
