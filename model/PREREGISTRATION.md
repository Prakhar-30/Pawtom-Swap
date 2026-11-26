# Out-of-sample test of Pawtom v7: criteria fixed before the data

Written on 2026-11-26, before any of the out-of-sample swaps below were fetched or looked at. v7's design and every
parameter were chosen on one span only: Unichain ETH/USDC, Nov 15–18 2026 (the **dev** span). This file fixes, in
advance, what the frozen v7 must show on data it has never seen, so the result cannot be tuned after the fact.

## Data

| Dataset | Pool | Span | Role |
|---|---|---|---|
| `unichain-ethusdc-nov15` | ETH/USDC 5 bps, Unichain | Nov 15–18 | dev (design and parameters chosen here) |
| `unichain-ethusdc-nov01` | same | Nov 1–7 | out of sample, before |
| `unichain-ethusdc-nov08` | same | Nov 8–14 | out of sample, before |
| `unichain-ethusdc-nov19` | same | Nov 19–25 | out of sample, after |
| `unichain-solusdc-nov19` | SOL/USDC 3 bps, Unichain | Nov 19–25 | second asset and fee tier |
| `unichain-wbtcusdt0-nov19` | WBTC/USDT0 5 bps, Unichain | Nov 19–25 | third asset, other stablecoin |

Pools and datasets are defined in [`flow_data.py`](flow_data.py).

## What is frozen

- The mechanism: `PawtomV7` in [`pawtom_model.py`](pawtom_model.py), exactly as deployed.
- The parameters: `V7_DEFAULTS` (cap 2 bps, k_w 1.1, k_z 0.111, gap 60 s, α, priority floor 0.1 gwei, k_p 300,000,
  priority cap 0.1%). The dead zone's fee is 0.9 × the pool's LP fee (Pawtom's convention of undercutting the pool it
  replaces; 4.5 bps on the 5 bps ETH/USDC pool, as on the dev span).
- σ0 is 7 bps/minute for ETH/USDC, as on dev. For SOL and WBTC, σ0 is set by a fixed rule from the **seven days of
  Binance prices before** each span (1.4826 × the median absolute one-minute log return), never from the span itself.
- The judge: [`flow_eval.py`](flow_eval.py)'s labels (markout against Binance's one-second close, shifted by the
  trailing one-hour median basis), metrics and horizons, unchanged from dev.
- Pools without an ETH side get no priority charge, as in the hook (`ethCurrency = 2`).

## Pass criteria

On each out-of-sample ETH/USDC week:

1. **Right side.** Charge per dollar on informed (toxic) flow exceeds the charge on uninformed (benign) flow, at
   0 s, 10 s and 60 s markouts: ratio > 1.
2. **Significant.** Pooling the three out-of-sample weeks, the 90% hour-block bootstrap interval of the 10 s ratio
   lies above 1.
3. **Retail spared.** Swaps under $1,000 pay at most 1.5 bps on average.
4. **Prices stay fresh.** The charge prices out at most 15% of informed volume at 10 s.
5. **Worth having.** It recovers at least 8% of informed profit at 10 s.

On SOL/USDC and WBTC/USDT0 (momentum only): criteria 1 at 10 s, 3 and 4.

## Reporting

Every number is reported whether it passes or not, with its interval. If a criterion fails, the README says so. A
failure is fixed only by a change justified on the dev span or on mechanism grounds, then re-tested on a span neither
change has seen.

## Amendment 1 (2026-11-26, before fetching the pools it adds)

**What happened.** The SOL/USDC and WBTC/USDT0 weeks were fetched and judged as above. Both turned out not to be
markets: over the week, SOL/USDC traded $79k and WBTC/USDT0 $51k, every swap was under $100, and one address sent 88%
and 83% of their swaps. Frozen v7 passed on SOL/USDC (10 s ratio 1.23, 90% interval [1.20, 1.26]) and failed on
WBTC/USDT0 (1.01, [0.96, 1.05]). Neither result says anything about arbitrage against retail flow, and both are
reported as uninformative, not as evidence. This rule should have been written first:

**Eligibility.** A pool tests the mechanism only if it trades at least **$1M a week** in the span. A day's scan of
every active Unichain v4 pool (Nov 25–26) finds three besides ETH/USDC: HYPE/USDC 5 bps ($1.6M a day), ETH/WBTC
5 bps ($1.1M a day) and ETH/USDT0 5 bps ($0.2M a day). They are added, for Nov 19–25, before any of their swaps are
fetched:

| Dataset | Pool | Reference (fair value) | Priority charge |
|---|---|---|---|
| `unichain-usdchype-nov19` | HYPE/USDC 5 bps | Binance HYPEUSDC | off (no ETH side) |
| `unichain-ethwbtc-nov19` | ETH/WBTC 5 bps | Binance ETHBTC; WBTC valued at BTCUSDT | on (ETH side) |
| `unichain-ethusdt0-nov19` | ETH/USDT0 5 bps | Binance ETHUSDT | on (ETH side) |

σ0 for each comes from the fixed rule on the seven days before the span. The criteria are the ones above: for the
two pools with an ETH side, criteria 1, 3, 4 and 5 on their week; for HYPE/USDC, criteria 1 (at 10 s), 3 and 4. If a
pool falls below $1M in the span itself, it is reported and marked ineligible.

## Amendment 2 (2026-11-26, before running it): walk-forward

[`walk_forward.py`](walk_forward.py) tunes v7 on each ETH/USDC span and tests the chosen set on the next one
(Nov 1–7 → Nov 8–14 → Nov 15–18 → Nov 19–25), next to the frozen defaults. The grid and the selection rule are fixed
in the script: among sets with ratio ≥ 1 at 0, 10 and 60 s, small swaps ≤ 1.5 bps and ≤ 15% priced out at 10 s, take
the one that recovers the most at 10 s. **Reading:** if the tuned sets beat the defaults on the following week by more
than 2 points of recovery while still passing, per-pool tuning belongs in the product; otherwise the defaults stay.

## Amendment 3 (2026-11-26, before judging any out-of-sample ETH week): the v8 candidate

On the dev span only, a priority charge set as a **rate of the output per gwei of tip above the floor** beat the
deployed ETH-priced charge on every metric (10 s ratio 1.43 vs 1.25, recovered 16.0% vs 13.2%, priced out 12.7% vs
11.9%, small swaps 1.17 vs 1.16 bps), and it needs no ETH side, so it works on every pool. It applies to every swap
(no once-per-transaction flag, which a rate would turn into a loophole: a dust swap first, then the real one).

**v8 candidate, frozen now:** v7's momentum charge unchanged; priority rate = min(0.1%, 10 bps × (tip − 0.1 gwei) /
1 gwei) of the output, on every swap. It is judged with the same criteria, next to frozen v7, on: the three
out-of-sample ETH/USDC weeks, ETH/WBTC and ETH/USDT0 (Nov 19–25), and HYPE/USDC (Nov 19–25, whose transaction
metadata is fetched for this). It replaces v7 in the hook only if it passes every criterion v7 passes and beats v7's
pooled 10 s recovery on the out-of-sample ETH/USDC weeks.
