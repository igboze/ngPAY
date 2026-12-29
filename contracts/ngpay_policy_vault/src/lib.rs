#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes,
    BytesN, Env, Vec,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const PERSISTENT_BUMP: u32 = 90 * DAY_IN_LEDGERS;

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
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowancePolicy {
    pub sponsor: Address,
    pub beneficiary: Address,
    pub token: Address,
    pub period_secs: u64,
    pub max_per_period: i128,
    pub window_start: u64,
    pub window_spent: i128,
    pub total_spent: i128,
    pub balance: i128,
    pub frozen: bool,
    pub merchant_allowlist: Vec<Address>,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Policy(Address, Address), // (sponsor, beneficiary)
    PqGuardian(Address),      // sponsor -> ML-DSA-65 public key (1952 bytes)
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
}

#[contract]
pub struct NgpayPolicyVault;

#[contractimpl]
impl NgpayPolicyVault {
    /// Create and fund a delegated rolling-budget allowance vault for a family member,
    /// remote teammate, or AI agent (Protocol 27 delegated spend pattern).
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

        let key = DataKey::Policy(sponsor.clone(), beneficiary.clone());
        env.storage().persistent().set(&key, &policy);
        env.storage()
            .persistent()
            .extend_ttl(&key, DAY_IN_LEDGERS, PERSISTENT_BUMP);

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
        env.storage().persistent().set(&key, &policy);
        env.storage()
            .persistent()
            .extend_ttl(&key, DAY_IN_LEDGERS, PERSISTENT_BUMP);

        Ok(policy)
    }

    /// Beneficiary spends directly to an approved merchant within rolling period limits.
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

        // Roll spending window if current period has elapsed
        let now = env.ledger().timestamp();
        if now >= policy.window_start + policy.period_secs {
            policy.window_start = now;
            policy.window_spent = 0;
        }

        if policy.window_spent + amount > policy.max_per_period {
            return Err(VaultError::PeriodLimitExceeded);
        }

        let sac = token::Client::new(&env, &policy.token);
        sac.transfer(&env.current_contract_address(), &merchant, &amount);

        policy.window_spent += amount;
        policy.total_spent += amount;
        policy.balance -= amount;

        env.storage().persistent().set(&key, &policy);
        env.storage()
            .persistent()
            .extend_ttl(&key, DAY_IN_LEDGERS, PERSISTENT_BUMP);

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
        env.storage().persistent().set(&key, &policy);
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
        env.storage().persistent().set(&key, &policy);
        Ok(policy)
    }

    /// Register a Protocol 30 CAP-87 Post-Quantum ML-DSA-65 (FIPS 204) guardian key
    /// capable of triggering an emergency freeze even if an Ed25519 key is compromised.
    pub fn set_pq_guardian(
        env: Env,
        sponsor: Address,
        ml_dsa_65_pubkey: BytesN<1952>,
    ) -> Result<(), VaultError> {
        sponsor.require_auth();
        let key = DataKey::PqGuardian(sponsor);
        env.storage().persistent().set(&key, &ml_dsa_65_pubkey);
        env.storage()
            .persistent()
            .extend_ttl(&key, DAY_IN_LEDGERS, PERSISTENT_BUMP);
        Ok(())
    }

    /// Verify a FIPS 204 ML-DSA-65 post-quantum signature on-chain via Stellar Protocol 30
    /// host function `ml_dsa_65_verify` and freeze the vault immediately.
    pub fn pq_emergency_freeze(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
        message: Bytes,
        signature: BytesN<3309>,
    ) -> Result<AllowancePolicy, VaultError> {
        let pubkey: BytesN<1952> = env
            .storage()
            .persistent()
            .get(&DataKey::PqGuardian(sponsor.clone()))
            .ok_or(VaultError::PqGuardianNotSet)?;

        // Native Protocol 30 "Bell" CAP-87 Post-Quantum verification (traps on invalid signature)
        let context = Bytes::from_slice(&env, b"ngPAY-PQ-FREEZE-v1");
        env.crypto()
            .ml_dsa_65_verify(&pubkey, &message, &signature, &context);

        let key = DataKey::Policy(sponsor.clone(), beneficiary.clone());
        let mut policy: AllowancePolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::AllowanceNotFound)?;
        policy.frozen = true;
        env.storage().persistent().set(&key, &policy);

        PqEmergencyLocked {
            sponsor,
            beneficiary,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(policy)
    }

    pub fn get_policy(
        env: Env,
        sponsor: Address,
        beneficiary: Address,
    ) -> Result<AllowancePolicy, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Policy(sponsor, beneficiary))
            .ok_or(VaultError::AllowanceNotFound)
    }

    pub fn has_pq_guardian(env: Env, sponsor: Address) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::PqGuardian(sponsor))
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};

    #[test]
    fn test_delegated_allowance_limits_allowlist_rollover_and_freeze() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_767_000_000);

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

        // Advance 7 days -> budget window rolls over cleanly
        env.ledger().set_timestamp(1_767_000_000 + 7 * 86_400 + 1);
        client.spend_allowance(&beneficiary, &sponsor, &aws_merchant, &400_000_000);
        assert_eq!(token.balance(&aws_merchant), 700_000_000);

        // 1-tap sponsor freeze blocks further spending
        client.set_frozen(&sponsor, &beneficiary, &true);
        let frozen_err =
            client.try_spend_allowance(&beneficiary, &sponsor, &aws_merchant, &10_000_000);
        assert_eq!(frozen_err, Err(Ok(VaultError::VaultFrozen)));
    }

    #[test]
    #[should_panic]
    fn test_pq_ml_dsa_65_rejects_invalid_signature() {
        let env = Env::default();
        env.mock_all_auths();

        let vault_id = env.register(NgpayPolicyVault, ());
        let client = NgpayPolicyVaultClient::new(&env, &vault_id);

        let sponsor = Address::generate(&env);
        let beneficiary = Address::generate(&env);
        let token = Address::generate(&env);
        let empty = Vec::new(&env);

        client.create_allowance(&sponsor, &beneficiary, &token, &3600, &100, &0, &empty);
        let fake_pk = BytesN::from_array(&env, &[7u8; 1952]);
        let fake_sig = BytesN::from_array(&env, &[9u8; 3309]);
        client.set_pq_guardian(&sponsor, &fake_pk);
        assert!(client.has_pq_guardian(&sponsor));

        // Must trap inside Protocol 30 CAP-87 host `ml_dsa_65_verify`
        client.pq_emergency_freeze(
            &sponsor,
            &beneficiary,
            &Bytes::from_slice(&env, b"freeze:vault"),
            &fake_sig,
        );
    }
}
