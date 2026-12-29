#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
    MuxedAddress, String, Vec,
};

const BPS_DENOMINATOR: i128 = 10_000;
const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;
const PERSISTENT_BUMP: u32 = 90 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum RouterError {
    InvalidSplitBps = 1,
    InvalidAmount = 2,
    LinkNotFound = 3,
    LinkInactive = 4,
    Unauthorized = 5,
    MissingMuxedId = 6,
    WrongMuxedContract = 7,
    AssetMismatch = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum LinkMode {
    PayForMe = 0,
    FreelancerInvoice = 1,
    GroupPool = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentLinkRule {
    pub id: u64,
    pub owner: Address,
    pub mode: LinkMode,
    pub title: String,
    pub asset: Address,
    pub target_amount: i128,
    pub funded_amount: i128,
    pub contributions: u32,
    pub split_wallet_bps: u32,
    pub split_yield_bps: u32,
    pub split_spend_bps: u32,
    pub yield_vault: Address,
    pub spend_sink: Address,
    pub active: bool,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitBreakdown {
    pub link_id: u64,
    pub total_amount: i128,
    pub to_wallet: i128,
    pub to_yield: i128,
    pub to_spend: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RouterStats {
    pub total_links: u64,
    pub total_deposits: u64,
    pub total_volume: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    NextId,
    Stats,
    Link(u64),
    OwnerLinks(Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LinkRegistered {
    #[topic]
    pub link_id: u64,
    #[topic]
    pub owner: Address,
    pub target_amount: i128,
    pub split_wallet_bps: u32,
    pub split_yield_bps: u32,
    pub split_spend_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DepositRouted {
    #[topic]
    pub link_id: u64,
    #[topic]
    pub payer: Address,
    pub asset: Address,
    pub total_amount: i128,
    pub to_wallet: i128,
    pub to_yield: i128,
    pub to_spend: i128,
    pub timestamp: u64,
}

#[contract]
pub struct NgpayRouter;

#[contractimpl]
impl NgpayRouter {
    /// Register a new programmable payment link that receives funds on a
    /// deterministic Protocol 30 CAP-84 `W...` Muxed Contract Address.
    #[allow(clippy::too_many_arguments)]
    pub fn register_link(
        env: Env,
        owner: Address,
        mode: LinkMode,
        title: String,
        asset: Address,
        target_amount: i128,
        split_wallet_bps: u32,
        split_yield_bps: u32,
        split_spend_bps: u32,
        yield_vault: Address,
        spend_sink: Address,
    ) -> Result<u64, RouterError> {
        owner.require_auth();

        if target_amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        let sum_bps = (split_wallet_bps as u64)
            + (split_yield_bps as u64)
            + (split_spend_bps as u64);
        if sum_bps != 10_000 {
            return Err(RouterError::InvalidSplitBps);
        }

        let next_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .unwrap_or(1_000u64);
        let link_id = next_id + 1;
        env.storage().instance().set(&DataKey::NextId, &link_id);

        let rule = PaymentLinkRule {
            id: link_id,
            owner: owner.clone(),
            mode,
            title,
            asset,
            target_amount,
            funded_amount: 0,
            contributions: 0,
            split_wallet_bps,
            split_yield_bps,
            split_spend_bps,
            yield_vault,
            spend_sink,
            active: true,
            created_at: env.ledger().timestamp(),
        };

        env.storage()
            .persistent()
            .set(&DataKey::Link(link_id), &rule);
        env.storage().persistent().extend_ttl(
            &DataKey::Link(link_id),
            DAY_IN_LEDGERS,
            PERSISTENT_BUMP,
        );

        let mut owner_links: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::OwnerLinks(owner.clone()))
            .unwrap_or_else(|| Vec::new(&env));
        owner_links.push_back(link_id);
        env.storage()
            .persistent()
            .set(&DataKey::OwnerLinks(owner.clone()), &owner_links);
        env.storage().persistent().extend_ttl(
            &DataKey::OwnerLinks(owner.clone()),
            DAY_IN_LEDGERS,
            PERSISTENT_BUMP,
        );

        let mut stats: RouterStats = env
            .storage()
            .instance()
            .get(&DataKey::Stats)
            .unwrap_or(RouterStats {
                total_links: 0,
                total_deposits: 0,
                total_volume: 0,
            });
        stats.total_links += 1;
        env.storage().instance().set(&DataKey::Stats, &stats);
        env.storage()
            .instance()
            .extend_ttl(DAY_IN_LEDGERS, INSTANCE_BUMP);

        LinkRegistered {
            link_id,
            owner,
            target_amount,
            split_wallet_bps,
            split_yield_bps,
            split_spend_bps,
        }
        .publish(&env);

        Ok(link_id)
    }

    /// Route a payment using a Protocol 30 CAP-84 `W...` Muxed Contract Address.
    /// Extracts the embedded 64-bit `link_id` from `muxed_dest` and executes
    /// the atomic multi-way split across Owner Wallet, Yield Vault, and Spend Sink.
    pub fn deposit_muxed(
        env: Env,
        payer: Address,
        muxed_dest: MuxedAddress,
        asset: Address,
        amount: i128,
    ) -> Result<SplitBreakdown, RouterError> {
        let base_addr = muxed_dest.address();
        if base_addr != env.current_contract_address() {
            return Err(RouterError::WrongMuxedContract);
        }
        let link_id = muxed_dest.id().ok_or(RouterError::MissingMuxedId)?;
        Self::route_deposit(env, payer, link_id, asset, amount)
    }

    /// Convenience entrypoint when calling by explicit `link_id`.
    pub fn deposit_by_id(
        env: Env,
        payer: Address,
        link_id: u64,
        asset: Address,
        amount: i128,
    ) -> Result<SplitBreakdown, RouterError> {
        Self::route_deposit(env, payer, link_id, asset, amount)
    }

    fn route_deposit(
        env: Env,
        payer: Address,
        link_id: u64,
        asset: Address,
        amount: i128,
    ) -> Result<SplitBreakdown, RouterError> {
        payer.require_auth();

        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        let mut rule: PaymentLinkRule = env
            .storage()
            .persistent()
            .get(&DataKey::Link(link_id))
            .ok_or(RouterError::LinkNotFound)?;

        if !rule.active {
            return Err(RouterError::LinkInactive);
        }
        if rule.asset != asset {
            return Err(RouterError::AssetMismatch);
        }

        // Exact conservation of funds: any integer rounding remainder goes to owner wallet
        let to_yield = (amount * (rule.split_yield_bps as i128)) / BPS_DENOMINATOR;
        let to_spend = (amount * (rule.split_spend_bps as i128)) / BPS_DENOMINATOR;
        let to_wallet = amount - to_yield - to_spend;

        let sac = token::Client::new(&env, &asset);
        if to_wallet > 0 {
            sac.transfer(&payer, &rule.owner, &to_wallet);
        }
        if to_yield > 0 {
            sac.transfer(&payer, &rule.yield_vault, &to_yield);
        }
        if to_spend > 0 {
            sac.transfer(&payer, &rule.spend_sink, &to_spend);
        }

        rule.funded_amount += amount;
        rule.contributions += 1;
        env.storage()
            .persistent()
            .set(&DataKey::Link(link_id), &rule);
        env.storage().persistent().extend_ttl(
            &DataKey::Link(link_id),
            DAY_IN_LEDGERS,
            PERSISTENT_BUMP,
        );

        let mut stats: RouterStats = env
            .storage()
            .instance()
            .get(&DataKey::Stats)
            .unwrap_or(RouterStats {
                total_links: 0,
                total_deposits: 0,
                total_volume: 0,
            });
        stats.total_deposits += 1;
        stats.total_volume += amount;
        env.storage().instance().set(&DataKey::Stats, &stats);
        env.storage()
            .instance()
            .extend_ttl(DAY_IN_LEDGERS, INSTANCE_BUMP);

        DepositRouted {
            link_id,
            payer,
            asset,
            total_amount: amount,
            to_wallet,
            to_yield,
            to_spend,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(SplitBreakdown {
            link_id,
            total_amount: amount,
            to_wallet,
            to_yield,
            to_spend,
        })
    }

    pub fn set_link_active(
        env: Env,
        owner: Address,
        link_id: u64,
        active: bool,
    ) -> Result<PaymentLinkRule, RouterError> {
        owner.require_auth();
        let mut rule: PaymentLinkRule = env
            .storage()
            .persistent()
            .get(&DataKey::Link(link_id))
            .ok_or(RouterError::LinkNotFound)?;
        if rule.owner != owner {
            return Err(RouterError::Unauthorized);
        }
        rule.active = active;
        env.storage()
            .persistent()
            .set(&DataKey::Link(link_id), &rule);
        Ok(rule)
    }

    pub fn get_link(env: Env, link_id: u64) -> Result<PaymentLinkRule, RouterError> {
        env.storage()
            .persistent()
            .get(&DataKey::Link(link_id))
            .ok_or(RouterError::LinkNotFound)
    }

    pub fn get_owner_links(env: Env, owner: Address) -> Vec<u64> {
        env.storage()
            .persistent()
            .get(&DataKey::OwnerLinks(owner))
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn get_stats(env: Env) -> RouterStats {
        env.storage()
            .instance()
            .get(&DataKey::Stats)
            .unwrap_or(RouterStats {
                total_links: 0,
                total_deposits: 0,
                total_volume: 0,
            })
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, MuxedAddress as _};
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};

    #[test]
    fn test_register_and_atomic_split_conserves_funds() {
        let env = Env::default();
        env.mock_all_auths();

        let router_id = env.register(NgpayRouter, ());
        let client = NgpayRouterClient::new(&env, &router_id);

        let token_admin = Address::generate(&env);
        let sac_addr = env.register_stellar_asset_contract_v2(token_admin.clone()).address();
        let sac_admin = StellarAssetClient::new(&env, &sac_addr);
        let token = TokenClient::new(&env, &sac_addr);

        let owner = Address::generate(&env);
        let yield_vault = Address::generate(&env);
        let spend_sink = Address::generate(&env);
        let payer = Address::generate(&env);

        sac_admin.mint(&payer, &1_000_000_000); // 100 USDC (7 decimals)

        let link_id = client.register_link(
            &owner,
            &LinkMode::FreelancerInvoice,
            &String::from_str(&env, "Lagos Dev Sprint Invoice"),
            &sac_addr,
            &500_000_000,
            &3_000, // 30% wallet
            &4_000, // 40% yield vault
            &3_000, // 30% spend / virtual card sink
            &yield_vault,
            &spend_sink,
        );
        assert_eq!(link_id, 1001);

        // Build a CAP-84 MuxedAddress pointing to this contract + link_id
        let muxed = MuxedAddress::new(router_id.clone(), link_id);
        assert_eq!(muxed.id(), Some(link_id));

        let split = client.deposit_muxed(&payer, &muxed, &sac_addr, &333_333_333);
        assert_eq!(split.to_wallet + split.to_yield + split.to_spend, 333_333_333);
        assert_eq!(token.balance(&yield_vault), split.to_yield);
        assert_eq!(token.balance(&spend_sink), split.to_spend);
        assert_eq!(token.balance(&owner), split.to_wallet);

        let stored = client.get_link(&link_id);
        assert_eq!(stored.funded_amount, 333_333_333);
        assert_eq!(stored.contributions, 1);

        let stats = client.get_stats();
        assert_eq!(stats.total_links, 1);
        assert_eq!(stats.total_deposits, 1);
        assert_eq!(stats.total_volume, 333_333_333);
    }

    #[test]
    fn test_rejects_invalid_bps_and_inactive_link() {
        let env = Env::default();
        env.mock_all_auths();

        let router_id = env.register(NgpayRouter, ());
        let client = NgpayRouterClient::new(&env, &router_id);

        let owner = Address::generate(&env);
        let asset = Address::generate(&env);
        let vault = Address::generate(&env);
        let sink = Address::generate(&env);

        let res = client.try_register_link(
            &owner,
            &LinkMode::PayForMe,
            &String::from_str(&env, "Bad BPS"),
            &asset,
            &100,
            &5_000,
            &2_000,
            &2_000, // sums to 9_000 != 10_000
            &vault,
            &sink,
        );
        assert_eq!(res, Err(Ok(RouterError::InvalidSplitBps)));

        let id = client.register_link(
            &owner,
            &LinkMode::GroupPool,
            &String::from_str(&env, "Team Offsite"),
            &asset,
            &100,
            &10_000,
            &0,
            &0,
            &vault,
            &sink,
        );
        client.set_link_active(&owner, &id, &false);
        let payer = Address::generate(&env);
        let dep = client.try_deposit_by_id(&payer, &id, &asset, &50);
        assert_eq!(dep, Err(Ok(RouterError::LinkInactive)));
    }
}
