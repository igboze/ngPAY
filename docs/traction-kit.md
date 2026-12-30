# Traction kit — freelancer pilot (no invented numbers)

> Status: **pre-pilot.** ngPAY Orbit is live on Stellar **Testnet** only. This
> kit exists to earn the first real numbers honestly. Every figure below is a
> **target** or a **definition** — never report a target as a result. Do not
> claim users, volume, or revenue until they are measured as defined here.

Hero user: an African freelancer paid cross-border who today receives a lump
sum and allocates it by hand. Hero promise: one payment link that splits
income at receipt (wallet / savings / spend).

## 1. Pilot interview script (10 questions, ~20 minutes)

Run before showing the product. Record answers verbatim; ask "show me" where
possible. Do not pitch during Q1–Q7.

1. Walk me through the last time a foreign client paid you — from invoice to
   money you could spend. What did each step cost, in fees and in days?
2. When that money lands, what do you do in the first 24 hours? What gets
   moved where, by hand?
3. How do you decide how much to save from each payment? When did that plan
   last break, and what happened?
4. What do you use today to receive, hold, convert, and spend — and which of
   those do you distrust or dislike most? Why?
5. Have you ever been paid late, short, or at a worse exchange rate than
   quoted? What did you do about it?
6. If 25% of every payment moved to savings automatically, what would worry
   you? When would you want to override it?
7. Who else touches your income — family allowances, a team, tools you pay
   for? How do those payments happen today?
8. *(Show the link + 60/25/15 split.)* In your own words, what just happened
   to this payment? What would you check before trusting it?
9. What would have to be true for you to give this link to your next client
   instead of your current details? What would stop you?
10. If this worked, what would you pay for it — per payment, per month, or
    not at all? What are you paying today for the same job?

Close: ask for one introduction to another freelancer paid from abroad, and
permission to follow up when the pilot opens. Log: date, segment, current
rails, pain severity (their words), split they chose, blocker, intro given.

## 2. Outreach messages (copy, adapt the bracketed parts only)

Honesty rules: say Testnet / pilot, say no real funds yet, never imply
mainnet, yield, or existing users. One ask per message: a 20-minute call.

### X (DM or post)
> Freelancers in Nigeria getting paid from abroad: I'm building ngPAY Orbit —
> one payment link that splits your income automatically when it lands
> (e.g. 60% wallet / 25% savings / 15% spend) instead of one lump sum you
> budget by hand. It's on Stellar Testnet, no real funds yet. I'm interviewing
> 10 freelancers before the pilot — 20 minutes, I'll show you the demo and
> mostly listen. Reply or DM if that's you.

### Telegram (community / DM)
> Hello [name/group] — I'm Igboze, building ngPAY Orbit: a payment link for
> freelancers that auto-splits cross-border income into wallet / savings /
> spend the moment it arrives (Web + Telegram, built on Stellar, currently
> Testnet — no real money moves yet). Before opening a pilot I'm doing
> 20-minute interviews with freelancers paid from abroad about how they
> receive and allocate income today. Happy to share the demo either way.
> Can I ask you a few questions this week?

### WhatsApp (warm contact)
> Hi [name], quick one — I'm building a payment link for freelancers that
> splits income automatically when a client pays (wallet/savings/spend),
> instead of one lump sum. Still testnet, no real funds. I'm interviewing a
> few people who get paid from abroad before the pilot — 20 minutes on a
> call, mostly me listening about how you handle payments now. Would you be
> open to it? And is there one other freelancer I should talk to?

Follow-up (once, after 3–4 days): "No pressure at all — if now is bad, can I
send the 80-second demo and check back when the pilot opens?"

## 3. Metrics — definitions first, targets labelled

Count only what the definition says. Testnet activity is **demo activity**,
never "users" or "volume" in public claims.

| Metric | Definition (exactly this) | Target (labelled target, not a result) |
| --- | --- | --- |
| Interviews completed | 20-min script above, notes logged | Target: 10 before pilot opens |
| Pilot signups | Named freelancer consents to pilot + gives a payout destination | Target: 10 |
| Activated links | Pilot user creates a link and shares it with a real client | Target: 5 of 10 signups |
| First real payment | A client payment settles to a pilot link on mainnet (post-corridor only) | Target: 3 in pilot month 1 |
| Split kept | % of payments where user did not override the preset split within 7 days | Target: ≥70% (hypothesis to test) |
| Repeat use | Pilot user receives a 2nd payment via the same link within 60 days | Target: ≥50% of activated |
| Time-to-allocate saved | Self-reported minutes/month spent moving money by hand, before vs. during pilot | Measure; no target until baseline exists |
| Agent payments | x402 settlements by external agents (not our own tests), replay-rejected excluded | Measure separately; never merge with human volume |

Reporting template (weekly, internal): interviews done / target, signups,
activated, payments settled (network labelled), split-kept %, top 3 blockers
in users' words, one change shipped because of feedback. If a number is zero,
write zero.

## 4. What we will not do

- No bought followers, fake testimonials, or "waitlist" counts from bots.
- No mainnet/yield/earnings language until those are live and disclosed
  (see `docs/savings-yield.md`, `docs/mainnet-corridor.md`).
- No interviewing under false pretences: it is a product interview, say so.
