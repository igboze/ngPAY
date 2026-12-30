#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN,
    Env, MuxedAddress, String, Vec,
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
    /// `sweep_settlement` called before any settler was configured.
    SettlerNotSet = 9,
    /// This `settlement_ref` was already swept; refusing to pay out twice.
    SettlementAlreadySwept = 10,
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
    /// The single address authorized to call `sweep_settlement`.
    Settler,
    /// Idempotency record: settlement_ref -> already swept.
    SweptSettlement(BytesN<32>),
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

/// Emitted when funds that had already settled INTO this contract (e.g. an
/// x402 exact-scheme transfer whose `payTo` is the router) are swept out to a
/// link's wallet / yield vault / spend sink by the authorized settler.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SettlementSwept {
    #[topic]
    pub link_id: u64,
    pub settler: Address,
    pub asset: Address,
    pub settlement_ref: BytesN<32>,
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

    /// Configure the settler: the only address authorized to call
    /// `sweep_settlement`.
    ///
    /// One-time initialization, then settler-only rotation:
    /// - If no settler is set yet, `caller` (who must authorize) becomes the
    ///   registrar and `settler` is stored. The deployer MUST call this
    ///   immediately after deploying, before announcing the contract id —
    ///   whoever calls first wins, by design (there is no constructor admin).
    /// - Once set, only the current settler may rotate to a new settler.
    pub fn set_settler(
        env: Env,
        caller: Address,
        settler: Address,
    ) -> Result<Address, RouterError> {
        caller.require_auth();
        if let Some(current) = env
            .storage()
            .instance()
            .get::<DataKey, Address>(&DataKey::Settler)
        {
            if current != caller {
                return Err(RouterError::Unauthorized);
            }
        }
        env.storage().instance().set(&DataKey::Settler, &settler);
        env.storage()
            .instance()
            .extend_ttl(DAY_IN_LEDGERS, INSTANCE_BUMP);
        Ok(settler)
    }

    /// The configured settler, if any.
    pub fn get_settler(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Settler)
    }

    /// Whether `settlement_ref` has already been swept (idempotency check).
    pub fn is_settlement_swept(env: Env, settlement_ref: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .get::<DataKey, bool>(&DataKey::SweptSettlement(settlement_ref))
            .unwrap_or(false)
    }

    /// Executed split for funds that already settled INTO this contract.
    ///
    /// Why this exists: the x402 exact scheme settles a plain SEP-41 transfer
    /// to the router `C...` address (settling to a link's CAP-84 `W...`
    /// muxed address fails facilitator event validation), while
    /// `route_deposit` pulls FROM the payer — so settled funds would sit in
    /// the router with the split as allocation only. `sweep_settlement`
    /// closes that gap: the authorized settler moves `amount` of the
    /// contract's own balance out to the link's owner wallet / yield vault /
    /// spend sink per the link's bps, with exact conservation (rounding
    /// remainder to the wallet, same rule as `route_deposit`).
    ///
    /// Idempotent: `settlement_ref` (server-derived, e.g. sha256 of the
    /// settlement tx hash) is recorded permanently; a replay returns
    /// `SettlementAlreadySwept` and moves nothing. The amount is naturally
    /// capped by the contract's token balance — the SAC transfer fails if
    /// `amount` exceeds it, reverting the whole call (including the
    /// idempotency record), so a failed sweep can be retried.
    ///
    /// Trust model, stated plainly: the contract cannot verify the off-chain
    /// facilitator settlement, so the settler is trusted to sweep only
    /// amounts that really settled, attributed to the right link. The blast
    /// radius is bounded: funds can only ever go to the link's configured
    /// destinations, never to the settler.
    pub fn sweep_settlement(
        env: Env,
        settler: Address,
        link_id: u64,
        asset: Address,
        amount: i128,
        settlement_ref: BytesN<32>,
    ) -> Result<SplitBreakdown, RouterError> {
        settler.require_auth();

        let configured: Address = env
            .storage()
            .instance()
            .get(&DataKey::Settler)
            .ok_or(RouterError::SettlerNotSet)?;
        if configured != settler {
            return Err(RouterError::Unauthorized);
        }
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }

        let swept_key = DataKey::SweptSettlement(settlement_ref.clone());
        if env
            .storage()
            .persistent()
            .get::<DataKey, bool>(&swept_key)
            .unwrap_or(false)
        {
            return Err(RouterError::SettlementAlreadySwept);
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

        // Exact conservation of funds: any integer rounding remainder goes
        // to the owner wallet (identical rule to route_deposit).
        let to_yield = (amount * (rule.split_yield_bps as i128)) / BPS_DENOMINATOR;
        let to_spend = (amount * (rule.split_spend_bps as i128)) / BPS_DENOMINATOR;
        let to_wallet = amount - to_yield - to_spend;

        // Record first: Soroban calls are atomic, so if any transfer below
        // fails (e.g. amount exceeds the contract balance) this record is
        // reverted too and the sweep stays retryable.
        env.storage().persistent().set(&swept_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&swept_key, DAY_IN_LEDGERS, PERSISTENT_BUMP);

        let contract_addr = env.current_contract_address();
        let sac = token::Client::new(&env, &asset);
        if to_wallet > 0 {
            sac.transfer(&contract_addr, &rule.owner, &to_wallet);
        }
        if to_yield > 0 {
            sac.transfer(&contract_addr, &rule.yield_vault, &to_yield);
        }
        if to_spend > 0 {
            sac.transfer(&contract_addr, &rule.spend_sink, &to_spend);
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

        SettlementSwept {
            link_id,
            settler,
            asset,
            settlement_ref,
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

    /// Router + SAC + one 60/25/15 link, with `settled` minted directly to
    /// the router contract (simulating an x402 exact settlement to `payTo`).
    #[allow(clippy::type_complexity)]
    fn sweep_fixture(
        settled: i128,
    ) -> (
        Env,
        Address, // router_id
        Address, // sac_addr
        Address, // owner
        Address, // yield_vault
        Address, // spend_sink
        Address, // settler
        u64,     // link_id
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let router_id = env.register(NgpayRouter, ());
        let client = NgpayRouterClient::new(&env, &router_id);
        let token_admin = Address::generate(&env);
        let sac_addr = env
            .register_stellar_asset_contract_v2(token_admin)
            .address();
        let sac_admin = StellarAssetClient::new(&env, &sac_addr);
        let owner = Address::generate(&env);
        let yield_vault = Address::generate(&env);
        let spend_sink = Address::generate(&env);
        let settler = Address::generate(&env);
        let link_id = client.register_link(
            &owner,
            &LinkMode::FreelancerInvoice,
            &String::from_str(&env, "Sweep Invoice"),
            &sac_addr,
            &500_000_000,
            &6_000,
            &2_500,
            &1_500,
            &yield_vault,
            &spend_sink,
        );
        if settled > 0 {
            sac_admin.mint(&router_id, &settled);
        }
        (
            env,
            router_id,
            sac_addr,
            owner,
            yield_vault,
            spend_sink,
            settler,
            link_id,
        )
    }

    #[test]
    fn test_sweep_settlement_splits_and_conserves() {
        let (env, router_id, sac_addr, owner, vault, sink, settler, link_id) =
            sweep_fixture(333_333_333);
        let client = NgpayRouterClient::new(&env, &router_id);
        let token = TokenClient::new(&env, &sac_addr);
        assert_eq!(token.balance(&router_id), 333_333_333);

        client.set_settler(&settler, &settler);
        assert_eq!(client.get_settler(), Some(settler.clone()));

        let settlement_ref = BytesN::from_array(&env, &[7u8; 32]);
        assert!(!client.is_settlement_swept(&settlement_ref));
        let split = client.sweep_settlement(
            &settler,
            &link_id,
            &sac_addr,
            &333_333_333,
            &settlement_ref,
        );
        // Exact conservation, remainder to wallet (same rule as route_deposit).
        assert_eq!(split.to_wallet + split.to_yield + split.to_spend, 333_333_333);
        assert_eq!(split.to_yield, 333_333_333 * 2_500 / 10_000);
        assert_eq!(split.to_spend, 333_333_333 * 1_500 / 10_000);
        assert_eq!(split.to_wallet, 333_333_333 - split.to_yield - split.to_spend);
        assert_eq!(token.balance(&owner), split.to_wallet);
        assert_eq!(token.balance(&vault), split.to_yield);
        assert_eq!(token.balance(&sink), split.to_spend);
        assert_eq!(token.balance(&router_id), 0);
        assert!(client.is_settlement_swept(&settlement_ref));

        let stored = client.get_link(&link_id);
        assert_eq!(stored.funded_amount, 333_333_333);
        assert_eq!(stored.contributions, 1);
        let stats = client.get_stats();
        assert_eq!(stats.total_deposits, 1);
        assert_eq!(stats.total_volume, 333_333_333);
    }

    #[test]
    fn test_sweep_replay_rejected_no_double_pay() {
        let (env, router_id, sac_addr, owner, _vault, _sink, settler, link_id) =
            sweep_fixture(2_000_000);
        let client = NgpayRouterClient::new(&env, &router_id);
        let token = TokenClient::new(&env, &sac_addr);
        client.set_settler(&settler, &settler);
        let settlement_ref = BytesN::from_array(&env, &[9u8; 32]);

        client.sweep_settlement(&settler, &link_id, &sac_addr, &1_000_000, &settlement_ref);
        let owner_after_first = token.balance(&owner);
        let router_after_first = token.balance(&router_id);

        let replay =
            client.try_sweep_settlement(&settler, &link_id, &sac_addr, &1_000_000, &settlement_ref);
        assert_eq!(replay, Err(Ok(RouterError::SettlementAlreadySwept)));
        assert_eq!(token.balance(&owner), owner_after_first);
        assert_eq!(token.balance(&router_id), router_after_first);
        assert_eq!(client.get_link(&link_id).contributions, 1);
    }

    #[test]
    fn test_sweep_unauthorized_and_unconfigured_settler_rejected() {
        let (env, _router_id, sac_addr, _owner, _vault, _sink, settler, link_id) =
            sweep_fixture(1_000_000);
        let client = NgpayRouterClient::new(&env, &_router_id);
        let settlement_ref = BytesN::from_array(&env, &[3u8; 32]);

        // No settler configured yet.
        let unconfigured =
            client.try_sweep_settlement(&settler, &link_id, &sac_addr, &100, &settlement_ref);
        assert_eq!(unconfigured, Err(Ok(RouterError::SettlerNotSet)));

        client.set_settler(&settler, &settler);
        // A different caller cannot sweep...
        let impostor = Address::generate(&env);
        let unauthorized =
            client.try_sweep_settlement(&impostor, &link_id, &sac_addr, &100, &settlement_ref);
        assert_eq!(unauthorized, Err(Ok(RouterError::Unauthorized)));
        // ...nor rotate the settler away.
        let hijack = client.try_set_settler(&impostor, &impostor);
        assert_eq!(hijack, Err(Ok(RouterError::Unauthorized)));
        assert_eq!(client.get_settler(), Some(settler.clone()));

        // The current settler can rotate; the old settler then loses access.
        let next_settler = Address::generate(&env);
        client.set_settler(&settler, &next_settler);
        let stale =
            client.try_sweep_settlement(&settler, &link_id, &sac_addr, &100, &settlement_ref);
        assert_eq!(stale, Err(Ok(RouterError::Unauthorized)));
        client.sweep_settlement(&next_settler, &link_id, &sac_addr, &100, &settlement_ref);
    }

    #[test]
    fn test_sweep_wrong_asset_inactive_and_over_balance_rejected() {
        let (env, _router_id, sac_addr, _owner, _vault, _sink, settler, link_id) =
            sweep_fixture(1_000_000);
        let client = NgpayRouterClient::new(&env, &_router_id);
        client.set_settler(&settler, &settler);
        let settlement_ref = BytesN::from_array(&env, &[5u8; 32]);

        let other_asset = Address::generate(&env);
        let wrong_asset =
            client.try_sweep_settlement(&settler, &link_id, &other_asset, &100, &settlement_ref);
        assert_eq!(wrong_asset, Err(Ok(RouterError::AssetMismatch)));

        let zero = client.try_sweep_settlement(&settler, &link_id, &sac_addr, &0, &settlement_ref);
        assert_eq!(zero, Err(Ok(RouterError::InvalidAmount)));

        // Amount above the contract balance: SAC transfer fails, whole call
        // reverts, and the settlement_ref is NOT burned (retryable).
        let over = client.try_sweep_settlement(
            &settler,
            &link_id,
            &sac_addr,
            &1_000_001,
            &settlement_ref,
        );
        assert!(over.is_err());
        assert!(!client.is_settlement_swept(&settlement_ref));

        let owner = client.get_link(&link_id).owner;
        client.set_link_active(&owner, &link_id, &false);
        let inactive =
            client.try_sweep_settlement(&settler, &link_id, &sac_addr, &100, &settlement_ref);
        assert_eq!(inactive, Err(Ok(RouterError::LinkInactive)));
        assert!(!client.is_settlement_swept(&settlement_ref));
    }
}
