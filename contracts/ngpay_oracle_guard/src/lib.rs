#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, Address,
    Env, Symbol,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;

/// SEP-40 Standard Asset enum used by Reflector Oracles on Stellar Mainnet & Testnet.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Sep40Asset {
    Stellar(Address),
    Other(Symbol),
}

/// SEP-40 PriceData returned by Reflector (`lastprice`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "Sep40OracleClient")]
pub trait Sep40Oracle {
    fn lastprice(env: Env, asset: Sep40Asset) -> Option<PriceData>;
    fn decimals(env: Env) -> u32;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum GuardError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    FeedNotConfigured = 4,
    OracleUnavailable = 5,
    StalePrice = 6,
    ExcessiveDeviation = 7,
    InvalidAmount = 8,
    ZeroPrice = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedConfig {
    pub symbol: Symbol,
    pub primary_oracle: Address,
    pub secondary_oracle: Option<Address>,
    pub asset: Sep40Asset,
    pub max_age_secs: u64,
    pub max_deviation_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SafePrice {
    pub symbol: Symbol,
    pub median_price: i128,
    pub primary_price: i128,
    pub secondary_price: i128,
    pub decimals: u32,
    pub spread_bps: u32,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Feed(Symbol),
    SecondaryAttestation(Symbol),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedConfigured {
    #[topic]
    pub symbol: Symbol,
    pub primary_oracle: Address,
    pub max_age_secs: u64,
    pub max_deviation_bps: u32,
}

#[contract]
pub struct NgpayOracleGuard;

#[contractimpl]
impl NgpayOracleGuard {
    pub fn initialize(env: Env, admin: Address) -> Result<(), GuardError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(GuardError::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .extend_ttl(DAY_IN_LEDGERS, INSTANCE_BUMP);
        Ok(())
    }

    pub fn configure_feed(
        env: Env,
        symbol: Symbol,
        primary_oracle: Address,
        secondary_oracle: Option<Address>,
        asset: Sep40Asset,
        max_age_secs: u64,
        max_deviation_bps: u32,
    ) -> Result<(), GuardError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(GuardError::NotInitialized)?;
        admin.require_auth();

        let cfg = FeedConfig {
            symbol: symbol.clone(),
            primary_oracle: primary_oracle.clone(),
            secondary_oracle,
            asset,
            max_age_secs,
            max_deviation_bps,
        };
        env.storage()
            .instance()
            .set(&DataKey::Feed(symbol.clone()), &cfg);
        env.storage()
            .instance()
            .extend_ttl(DAY_IN_LEDGERS, INSTANCE_BUMP);

        FeedConfigured {
            symbol,
            primary_oracle,
            max_age_secs,
            max_deviation_bps,
        }
        .publish(&env);

        Ok(())
    }

    /// Allows an authorized secondary price publisher (e.g. RedStone / Pyth / Naira FX anchor)
    /// to post a timestamped secondary observation for dual-source deviation checking.
    pub fn push_secondary_attestation(
        env: Env,
        symbol: Symbol,
        price: i128,
        timestamp: u64,
    ) -> Result<(), GuardError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(GuardError::NotInitialized)?;
        admin.require_auth();

        if price <= 0 {
            return Err(GuardError::ZeroPrice);
        }
        env.storage().instance().set(
            &DataKey::SecondaryAttestation(symbol),
            &PriceData { price, timestamp },
        );
        env.storage()
            .instance()
            .extend_ttl(DAY_IN_LEDGERS, INSTANCE_BUMP);
        Ok(())
    }

    /// Reads primary SEP-40 oracle (Reflector) + secondary source, enforces freshness
    /// and max deviation circuit breaker, and returns the guarded median price.
    pub fn get_safe_price(env: Env, symbol: Symbol) -> Result<SafePrice, GuardError> {
        let cfg: FeedConfig = env
            .storage()
            .instance()
            .get(&DataKey::Feed(symbol.clone()))
            .ok_or(GuardError::FeedNotConfigured)?;

        let now = env.ledger().timestamp();

        let primary_client = Sep40OracleClient::new(&env, &cfg.primary_oracle);
        let decimals = primary_client.decimals();
        let primary_data = primary_client
            .lastprice(&cfg.asset)
            .ok_or(GuardError::OracleUnavailable)?;

        if primary_data.price <= 0 {
            return Err(GuardError::ZeroPrice);
        }
        if now > primary_data.timestamp && (now - primary_data.timestamp) > cfg.max_age_secs {
            return Err(GuardError::StalePrice);
        }

        // Read secondary SEP-40 contract if configured, else read secondary attestation
        let secondary_data: PriceData = if let Some(sec_addr) = cfg.secondary_oracle {
            let sec_client = Sep40OracleClient::new(&env, &sec_addr);
            sec_client
                .lastprice(&cfg.asset)
                .ok_or(GuardError::OracleUnavailable)?
        } else {
            env.storage()
                .instance()
                .get(&DataKey::SecondaryAttestation(symbol.clone()))
                .unwrap_or(primary_data.clone())
        };

        if secondary_data.price <= 0 {
            return Err(GuardError::ZeroPrice);
        }
        if now > secondary_data.timestamp && (now - secondary_data.timestamp) > cfg.max_age_secs {
            return Err(GuardError::StalePrice);
        }

        let p1 = primary_data.price;
        let p2 = secondary_data.price;
        let diff = if p1 >= p2 { p1 - p2 } else { p2 - p1 };
        let min_p = if p1 < p2 { p1 } else { p2 };
        let spread_bps = ((diff * 10_000) / min_p) as u32;

        if spread_bps > cfg.max_deviation_bps {
            return Err(GuardError::ExcessiveDeviation);
        }

        let median_price = (p1 + p2) / 2;
        let ts = if primary_data.timestamp < secondary_data.timestamp {
            primary_data.timestamp
        } else {
            secondary_data.timestamp
        };

        Ok(SafePrice {
            symbol,
            median_price,
            primary_price: p1,
            secondary_price: p2,
            decimals,
            spread_bps,
            timestamp: ts,
        })
    }

    /// Safely converts an amount using a guarded feed where price = quote per 1 base.
    pub fn quote_convert(
        env: Env,
        symbol: Symbol,
        amount_in: i128,
        invert: bool,
    ) -> Result<i128, GuardError> {
        if amount_in <= 0 {
            return Err(GuardError::InvalidAmount);
        }
        let safe = Self::get_safe_price(env, symbol)?;
        let scale = 10_i128.pow(safe.decimals);
        if invert {
            Ok((amount_in * scale) / safe.median_price)
        } else {
            Ok((amount_in * safe.median_price) / scale)
        }
    }

    pub fn get_feed_config(env: Env, symbol: Symbol) -> Result<FeedConfig, GuardError> {
        env.storage()
            .instance()
            .get(&DataKey::Feed(symbol))
            .ok_or(GuardError::FeedNotConfigured)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::symbol_short;

    #[contract]
    pub struct MockSep40Oracle;

    #[contractimpl]
    impl MockSep40Oracle {
        pub fn set_price(env: Env, price: i128, timestamp: u64) {
            env.storage().instance().set(&symbol_short!("P"), &price);
            env.storage().instance().set(&symbol_short!("T"), &timestamp);
        }
        pub fn lastprice(env: Env, _asset: Sep40Asset) -> Option<PriceData> {
            let price: i128 = env.storage().instance().get(&symbol_short!("P"))?;
            let timestamp: u64 = env.storage().instance().get(&symbol_short!("T"))?;
            Some(PriceData { price, timestamp })
        }
        pub fn decimals(_env: Env) -> u32 {
            14
        }
    }

    #[test]
    fn test_dual_oracle_median_and_circuit_breakers() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_767_000_000);

        let admin = Address::generate(&env);
        let o1_id = env.register(MockSep40Oracle, ());
        let o2_id = env.register(MockSep40Oracle, ());
        let o1 = MockSep40OracleClient::new(&env, &o1_id);
        let o2 = MockSep40OracleClient::new(&env, &o2_id);

        // NGN/USD ≈ 0.00064 USD (or USD/NGN = 1560 * 10^14)
        let scale = 10_i128.pow(14);
        o1.set_price(&(1560 * scale), &1_767_000_000);
        o2.set_price(&(1570 * scale), &1_766_999_940);

        let guard_id = env.register(NgpayOracleGuard, ());
        let guard = NgpayOracleGuardClient::new(&env, &guard_id);
        guard.initialize(&admin);

        let sym = symbol_short!("NGN");
        guard.configure_feed(
            &sym,
            &o1_id,
            &Some(o2_id.clone()),
            &Sep40Asset::Other(sym.clone()),
            &300, // 5 min max age
            &250, // 2.5% max spread
        );

        let safe = guard.get_safe_price(&sym);
        assert_eq!(safe.median_price, 1565 * scale);
        assert!(safe.spread_bps < 100);

        // Trigger ExcessiveDeviation circuit breaker (10% divergence)
        o2.set_price(&(1800 * scale), &1_767_000_000);
        let dev_err = guard.try_get_safe_price(&sym);
        assert_eq!(dev_err, Err(Ok(GuardError::ExcessiveDeviation)));

        // Trigger StalePrice circuit breaker
        o2.set_price(&(1565 * scale), &1_766_990_000);
        let stale_err = guard.try_get_safe_price(&sym);
        assert_eq!(stale_err, Err(Ok(GuardError::StalePrice)));
    }
}
