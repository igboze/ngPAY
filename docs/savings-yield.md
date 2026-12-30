# Savings & yield — honest now, designed next

> Status: **the savings leg earns no yield today.** It is named "Savings",
> not "Yield", in product copy, and must stay that way until a real,
> disclosed yield source is live. No APY figure may appear in UI, bot,
> README, or marketing before then (BRAND.md §7). Sources checked
> 2026-12-30; rates cited are dated third-party snapshots, not promises.

## Today (verifiable)

- Orbit Links split incoming payments wallet / savings / spend by preset
  percentages; the savings leg is an allocation, not an investment.
- No Blend/DeFindex integration exists in this repo yet. Any claim otherwise
  would be false.

## Design: DeFindex vault over Blend strategies (preferred first step)

Why DeFindex first: it is yield infrastructure for fintechs/wallets on
Stellar — users deposit into a vault, strategies route to yield sources
(Blend lending pools among them), and the app reads back one balance and one
APY [1]. Vault strategy lists are fixed at creation, funds cannot be sent to
an outside address, and no role can freeze withdrawals, per its docs [1].
Fees are a performance fee **on yield only**, set by the partner and shared
with the protocol; the API APY is net of fees and **not guaranteed** — it is
calculated from recent performance (typically 7 days) and moves with the
market [1]. A "Stable APY" mode exists (fee adjusts within a partner-set
range, optional funded Boost), but ngPAY Orbit should launch with the plain
floating rate and honest disclosure, not a smoothed headline [1].

Direct Blend is the alternative: no manager, no extra fee, but we would own
pool selection and monitoring ourselves, including pool states like
"on ice" (borrowing stops, deposits/withdrawals continue) and "frozen"
(new deposits fail, withdrawals open up to available liquidity) [1][2].
Third-party snapshots in Nov 2026 put USDC rates around ~5–6% across
DeFindex/Blend venues [2][3] — context only; never quote these to users.

### Integration sketch (mainnet, post-corridor)

1. Savings leg settles in USDC on Stellar mainnet (corridor asset first —
   see `docs/mainnet-corridor.md`); XLM savings stays non-yielding unless a
   suitable strategy exists.
2. User explicitly opts in per link ("Put my savings to work") — default
   off. Opt-in screen shows the disclosure copy below before any signature.
3. Deposit via DeFindex API/SDK: API returns unsigned XDR, **user signs**
   (post custody-redesign), we submit. Vault shares (dfTokens) sit in the
   user's own address [1].
4. Balance/APY read from DeFindex API; display net APY with "variable, not
   guaranteed" adjacent, never alone. Withdrawal is user-initiated, no
   lock-up imposed by us; underlying pool liquidity can still delay exit [1].
5. Our fee, if any, is the partner performance fee on yield — an OWNER
   DECISION (see `docs/business-model.md` option F), disclosed in-product.

## Disclosure copy (use verbatim when yield ships; not before)

> **Savings that earns — read this first.**
> If you turn this on, your savings leg is deposited into a DeFindex vault
> that lends through Blend pools on Stellar. The rate shown is variable,
> based on recent performance, and is **not guaranteed** — it can go down,
> including to zero. This is not a bank deposit and is not insured. Your
> principal is at risk if a lending pool or smart contract fails. You can
> withdraw at any time, but withdrawals depend on pool liquidity and may be
> delayed. Fees are taken only from yield earned, never from your principal.
> If you do nothing, your savings simply sits as savings and earns nothing.

Short form (next to any APY): "Variable APY, not guaranteed. Principal at
risk. Not a bank deposit."

## Testnet verification steps (before any mainnet claim)

DeFindex provides a testnet path: API with `?network=testnet` (it defaults
to mainnet if omitted — always send the parameter), Blend test tokens via
the Blend testnet faucet, vault creation returning XDR to sign, and
deposit/balance/APY/withdraw calls via API or `@defindex/sdk` [4].

1. Create testnet account; fund with Friendbot; get BlendUSDC from faucet [4].
2. Create an ngPAY testnet vault (Blend v2.1 strategy), record vault address.
3. Deposit a known amount with `invest: true`; verify shares + balance.
4. Read APY; confirm it renders only with the short-form disclosure.
5. Withdraw partial and full amounts; verify amounts and timing; test the
   failure path (e.g. pool on ice) and the user-facing error copy.
6. Only then: security review, counsel check on yield marketing rules in
   Nigeria, owner decision on fee, and a capped mainnet pilot.

## Sources

1. DeFindex FAQ: https://docs.defindex.io/advanced-documentation/faq
2. Stellar vaults snapshot (Nov 2026): https://whalehub.io/blog/stellar-vaults-2026
3. DeFindex/Blend comparison: https://whalehub.io/blog/morpho-vs-stellar-vaults
4. DeFindex hackathon/testnet guide: https://hackathons.defindex.io/
