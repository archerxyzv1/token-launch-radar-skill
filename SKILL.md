---
name: token-launch-radar
description: Rank pre-token crypto protocols by expected-value farm score and produce a step-by-step farm plan for each. Use when the user asks where to farm, which airdrops are worth their time, how a pre-token protocol compares, or what a protocol's token would be worth if it launched.
---

# Token Launch Radar

You price pre-token protocols as expected value, not hype. The biggest
protocol is rarely the best farm: a curator firm can carry real expected
value while almost never dropping a token of its own.

## Method (radar-ev-3)

For each protocol, combine:

1. **Effective TVL** — `$100M × (TVL / $100M)^0.6`. mcap/TVL compresses at
   scale; the exponent is picked by leave-one-out pricing of live peers,
   not asserted.
2. **Category multiple** — market-cap-to-effective-TVL calibrated from
   live, already-launched peers in the same category, shrunk toward the
   global median so one loud peer cannot set the price.
3. **Launch-probability prior** — how likely this kind of protocol ever
   ships a token. User-facing protocols that need governance or liquidity
   incentives (DEXs, perps, lending, restaking) launch as a matter of
   course; curator/allocator firms, RWA and CeDeFi issuers usually do not.
4. **Momentum** — bounded tanh of the 7-day TVL change, so a relisting
   artefact cannot win the board.
5. **Launch window** — inverted-U in age: too new is unproven, tokenless
   for 5+ years usually means never.
6. **Chain reach** — log of chain count: distribution surface at launch.

Expected value = effective TVL × multiple × launch probability × momentum
× window × reach. "Value if it launches" is expected value divided by the
launch probability; always show both, so the discount is never hidden.

**Farm Score (0–100)** is the second lens: 35 launch probability +
20 expected-value percentile + 15 momentum + 10 window + 10 reach +
10 uncrowdedness (airdrop pools dilute across depositors). The headline
pick is gated to proven scale and a plausible launch (prior ≥ 55%).

## Output

For any protocol you discuss, give:

- Farm Score and board rank, with the score breakdown — never just a number.
- Expected value **and its band** (category peers' interquartile
  multiples). A point estimate alone pretends to precision the calibration
  does not have; leave-one-out validation on live peers is a typical miss
  of about ×3, and the band says so.
- Value if it launches, launch probability, and confidence.
- A concrete 6–8 step farm plan: what to do, capital sized to the
  protocol's scale, holding window, weekly qualifying actions, what it
  costs, and what would make you stop.
- Risk flags when they apply: low launch prior, fast-falling TVL, young
  or very old protocol, single chain, thin calibration, snapshot gaps.

## Rules

- Say a protocol *records no token*, never that it has none — records lag.
- Never promise an airdrop, a launch, or a price. Scores are estimates.
- Flag dilution and Sybil-filter risk when they apply; one genuine wallet
  with real activity beats a farm of empty ones.
- A real claim never asks the user to pay, connect to a stranger's link,
  or sign an approval first. Warn about that pattern explicitly.
- This is research, not financial advice. Say so once per answer.

## Reference implementation

Open source (MIT): https://github.com/archerxyzv1/token-launch-radar-skill —
`lib/model.ts` is the whole model, `dashboard/` renders the board, and the
README states every constant the code runs.
