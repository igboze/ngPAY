# Mainnet corridor plan — NGN in/out (one corridor, honestly)

> Status: **plan, not a partnership.** ngPAY Orbit is live on Stellar
> **Testnet**; mainnet anchors are adapter-stage and labelled as such
> in-product (BRAND.md §7). Nothing below claims a signed partner, a licence,
> or live NGN movement. Sources checked 2026-12-30; re-verify before acting —
> anchor status changes fast.

## What already exists in this repo: Paj Cash v2 rails

`src/lib/paj.ts` is a server-side client for the Paj Cash Public API v2
(`https://docs.paj.cash`): NGN on-ramp (bank transfer → tokens) and off-ramp
(tokens → Nigerian bank account), live NGN rates, bank list, signed webhooks.
Crucially, it is **gated**: live orders execute only when `PAJ_API_KEY` is
provisioned **and** Stellar is active on that key (`/pub/v2/chains` check,
`canExecuteLiveOrders`); otherwise it returns a clearly labelled
`preview_adapter` quote. That is the correct posture — keep it.

Paj's public docs describe NGN on/off-ramp orders with a business fee
(`businessUSDCFee`), rate endpoints (NGN per USD, business charge included,
updated hourly, quotes not rate-locked), bank-account verification before
off-ramp order creation, and optional KYC via `externalUserId` when KYC is
enabled for the business [1][2][3]. Public material indicates Paj's liquidity
has historically centred on Solana [4], so **whether Stellar is enabled on
our key is the single fact to verify first** — the code already checks it
dynamically rather than assuming.

Positioning: Paj is the **near-term corridor candidate** because the client
is built and the NGN bank rails are the product. It is not a Stellar anchor
(no SEP-24), so it does not make ngPAY Orbit interoperable with other Stellar
wallets — that is what a true anchor adds later.

## Public Stellar anchor options for NGN (research, no invented partnerships)

- **NGNC (Link.io)** — reported as the only live SEP-24 NGN anchor, but
  economically dormant / demo-grade rather than production volume [5].
  Treat as: technically interesting, verify live TOML + `/info` + liquidity
  before any reliance.
- **Cowrie Exchange (NGNT)** — SEP-6 only (no SEP-24), with on-chain activity
  reported as near-dormant [5]. A SEP-6-only integration is possible but
  buys little wallet interoperability.
- **Slimepay** — building a Stellar Anchor Platform (SEP-1/10/12/6/24) NGN
  on/off-ramp; public material describes testnet during its SCF tranches,
  mainnet outside that scope [6][7]. Candidate to watch / talk to; not a
  live mainnet anchor today per those sources.
- **RampHub** — Nigerian on/off-ramp aggregator proposing a SEP-24 naira
  anchor via Stellar Anchor Platform in its SCF roadmap [8]. Roadmap, not
  live anchor.
- **Trovotech** — SCF-funded Anchor Platform work for naira funding of asset
  purchases (internal settlement token, not a general NGN anchor) [9].
  Adjacent, not a corridor for freelancer payouts.
- **SDF test anchor** (`testanchor.stellar.org`) — full SEP stack on testnet
  [5]; use it to prove our SEP-24/SEP-45 client flows with zero legal
  exposure before any mainnet partner exists.

Conclusion: there is **no obviously production-grade, liquid, SEP-24 NGN
anchor to simply plug into today** based on public sources. Hence the phased
plan: Paj rails first (if Stellar activates on our key), anchor
interoperability second, own Anchor Platform only if volume justifies it.

## Licensing / KYC gates (get Nigerian counsel; this is not legal advice)

Public reporting describes a dual perimeter: SEC registration for
security-type virtual assets (entry via ARIP incubation) and, since
Nov 2026, CBN licensing for stablecoin and non-security virtual-asset
payment/conversion services, with substantial capital requirements [10][11].
Implications for ngPAY Orbit:

1. **Do not custody or convert mainnet funds ourselves** until counsel maps
   our exact activity (software + link routing vs. conversion/custody) to
   SEC/CBN categories. Routing through a licensed corridor partner (Paj or
   an anchor) keeps conversion on their licence — confirm in writing that
   our use is covered, including who is the regulated party to the user.
2. **KYC/AML**: corridor partners will require verified users for NGN
   payouts (Paj: `externalUserId` + payout account in the user's name [1]).
   Design onboarding for BVN/NIN-backed verification via the partner; never
   store raw BVN/NIN ourselves unless counsel + security review approve.
3. **Custody redesign is a pre-mainnet gate** (user-held keys, PQ guardian
   client-side) — already tracked; mainnet money must not touch the current
   demo-signer model.
4. **Disclosures**: quote vs. settled rate, fees, payout timing, and who
   holds funds at each step, in fiat-first plain language, Web = Telegram.

## Phased plan

- **Phase 0 — now (Testnet):** keep `preview_adapter` labelling; prove SEP-24
  client flow against the SDF test anchor; interview pilot users
  (`docs/traction-kit.md`); verify with Paj whether Stellar can be enabled
  on our key and under what KYC/limits. Exit: written Paj answer.
- **Phase 1 — corridor pilot (mainnet, capped):** custody redesign done;
  counsel sign-off; Paj live orders behind strict caps (per-user/day),
  allowlisted pilot cohort, manual review of first payouts, rate disclosure
  with expiry. One direction first: **off-ramp** (client payment → split →
  NGN bank) because that is the freelancer's moment of value. Exit: 3 real
  pilot payments settled end-to-end with reconciled fees.
- **Phase 2 — anchor interoperability:** integrate a live SEP-24 NGN anchor
  if/when one is production-grade (re-check NGNC/Slimepay/RampHub status),
  so any Stellar wallet can cash out through the same corridor. Exit:
  SEP-24 withdrawal completed from a third-party wallet.
- **Phase 3 — scale decision:** own Anchor Platform vs. partner rails,
  based on measured volume, licensing cost, and support load. No decision
  before Phase 1 numbers exist.

## Risks stated plainly

Rate movement between quote and settlement; partner downtime or Stellar
support withdrawal; bank payout delays; regulatory change; support burden
when real naira is late. Each needs a user-visible status and a human
escalation path before Phase 1, not after.

## Sources

1. Paj Cash docs — create off-ramp order: https://docs.paj.cash/api-reference/create-offramp-order
2. Paj Cash docs — rates: https://docs.paj.cash/concepts/rates
3. Paj Cash docs — on-ramp: https://docs.paj.cash/concepts/onramp
4. Corridor — Paj ramp partner notes: https://corridor.udokaam.dev/integrations/paj
5. Veil NGN rails research (anchor survey): https://github.com/miracle656/veil/blob/HEAD/docs/NGN_RAILS.md
6. Slimepay stellar-anchor repo: http://github.com:443/slimepay/stellar-anchor
7. Slimepay NGN anchor (Lumen Loop): https://lumenloop.com/funding/recTAiYvdVRMwFc7I
8. RampHub SCF submission: https://communityfund.stellar.org/submissions/recjyOKk9kBMfS1Z1
9. Trovotech SCF submission: https://communityfund.stellar.org/submissions/rectWrtd0OQudfuom
10. Nigeria licensing overview: https://web3compliance.ai/regulations/ng/ng-licensing/
11. Nigeria regulatory status: https://web3compliance.ai/regulations/ng/ng-status/
