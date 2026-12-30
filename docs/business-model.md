# Business model — options and unit-economics skeleton

> Status: **pre-revenue, Testnet only.** Nothing here is a price, a forecast,
> or a claim. Every fee below is an **OWNER DECISION** for Igboze; every number
> in the skeleton is a **labelled assumption** to replace with measured pilot
> data (see `docs/traction-kit.md`). Do not quote this file publicly as pricing.

## Who pays, for what (hypothesis)

Hero user: African freelancer receiving cross-border income. The job worth
paying for is not "moving money" (commodity rails) but **allocation at
receipt**: income arrives already split wallet / savings / spend, with proof.
Secondary payers: SMEs/teams paying allowances (Orbit Vault), and AI agents
paying per request (x402) whose revenue routes through a link.

## Fee options — OWNER DECISION (pick, combine, or reject)

| # | Option | How it would work | Watch-outs |
| --- | --- | --- | --- |
| A | % of payment received | e.g. a small % taken at split time, shown to payer/recipient before confirm | Must beat the user's current all-in cost; never hide it in FX |
| B | Flat fee per payment | Fixed amount per settled link payment, free below a threshold | Punishes small payments; threshold design matters |
| C | FX / off-ramp margin | Transparent spread on NGN conversion via the corridor partner (see `docs/mainnet-corridor.md`) | Highest trust risk: quote vs. settled rate must match the disclosure; Paj already prices its business charge into rates |
| D | Subscription (Pro) | Monthly fee for multiple links, team vaults, invoicing, priority support | Freelancer income is lumpy; churn when work dries up |
| E | Agent/API fees | Per-call x402 pricing + MCP/API tiers for agent operators | Market unproven; keep guardrail caps regardless of price |
| F | Yield share (future only) | Performance fee on savings yield **if/when** a disclosed yield source ships (see `docs/savings-yield.md`) | Never charge on principal; never advertise yield before it exists |

Recommendation to decide against, not a decision: A or B for the hero flow
(simple, visible at checkout), C only with rate-lock disclosure, D later for
teams, E as-is for agents, F only post-yield-launch.

## Unit-economics skeleton (assumptions labelled, replace with pilot data)

Per active freelancer per month:

```
Revenue      = payments_per_month × avg_payment × take_rate          [A/B]
             + offramp_volume × fx_margin                            [C]
             + subscription                                          [D]
Direct costs = corridor/anchor fees + network fees (sponsored?)
             + KYC/verification cost amortised + support minutes × cost
             + fraud/chargeback losses (assume > 0 until proven otherwise)
Gross margin = Revenue − Direct costs
CAC payback  = acquisition cost per activated user ÷ monthly gross margin
```

Illustrative only — **assumptions, not data**: 2 payments/month × $500 avg ×
1% take = $10 revenue; if corridor + support direct costs were $4, gross
margin $6/month, so CAC must stay under ~$36 for 6-month payback. Change any
assumption and the conclusion moves; the pilot's job is to measure
payments/month, avg payment, corridor cost, and support load for real.

Break-even questions the pilot must answer:
1. What do freelancers pay today, all-in (fees + FX spread + days of delay)?
2. Which fee shape (A–D) did interviewees accept in Q10 of the script?
3. What does the NGN corridor actually cost per payout at pilot volume?
4. How many support minutes does one activated user consume in month 1?

## Guardrails

- Fees shown before confirm, in fiat first, on Web and Telegram identically.
- No fee on the savings leg's principal; no yield language pre-launch.
- Agent caps/allowlist guardrails are safety invariants, never upsell gates.
- Pricing changes never apply retroactively to a link a client already holds
  without the owner's explicit consent.
