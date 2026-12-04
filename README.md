<div align="center">

# Pawtom Swap

**A Uniswap v4 hook that charges the trades that chase the market, and pays it to LPs.**

[![CI](https://github.com/Prakhar-30/Pawtom-Swap/actions/workflows/test.yml/badge.svg)](https://github.com/Prakhar-30/Pawtom-Swap/actions/workflows/test.yml)
![Solidity](https://img.shields.io/badge/Solidity-0.8.30-363636?logo=solidity)
![Foundry](https://img.shields.io/badge/Foundry-1.9.0-orange)
![Uniswap v4](https://img.shields.io/badge/Uniswap-v4%20hook-ff007a)
![Tests](https://img.shields.io/badge/tests-72-brightgreen)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

</div>

Every swap pays the pool's normal LP fee. On top of it, Pawtom takes two small, capped charges, both computed from what the pool itself can see, with no oracle:

- **Momentum** (up to 2 bps): a swap that keeps pushing the price the way the last block moved it pays more, rising with the size of that move measured against the pool's own volatility. A swap against the move, or after a quiet block, pays only the LP fee.
- **Priority** (up to 0.1%): a transaction that bids more than 0.1 gwei of priority fee to be first in the block pays 10 bps of each swap per gwei above that. Retail wallets and routers on Unichain bid around 0.005 gwei and never pay it. It needs no ETH side, so it works on every pool.

Both are donated to the LPs in range, in the same swap. A measurement counts for 60 seconds, so an idle pool always goes back to the LP fee alone: the hook never holds a stale price.

**At a glance**

- **Mechanism:** once per block, the hook measures the last active block's price move and updates its volatility estimate. A swap continuing that move pays `cap × K`, with K = 1 − exp(−x²/2w²) rising from a dead zone at the pace of measured volatility. See [How it works](#how-it-works) and [`MECHANISM.md`](MECHANISM.md).
- **Validated out of sample:** chosen on 4 days of real Unichain ETH/USDC flow, then tested, with the pass criteria written down and committed first ([`model/PREREGISTRATION.md`](model/PREREGISTRATION.md)), on three unseen weeks ($28M) and three other pools. On the unseen ETH/USDC weeks, v8 charges informed flow **1.45×** per dollar what it charges uninformed flow (90% interval 1.36–1.56), recovers **13.3%** of informed profit for LPs, charges swaps under $1k about **1 bp**, and prices out 9% of arbitrage, where a flat 10 bps fee would price out 72% (Nov 19–25). It fails on one pool (ETH/WBTC) and says so. See [Evidence](#evidence).
- **Honest about value:** when a plain pool competes for routed flow, the priority charge never cost LPs money in a replay of real orders, while the momentum charge's effect swung from +$184 to −$646 a week. A pool can turn momentum off. See [Routing competition](#routing-competition).
- **Live and verified:** v8 is deployed and verified on Unichain Sepolia, indexed, and wired into the app; four live swaps match the model to the wei. A quote simulated at the sender's gas price equals settlement, an uncharged swap costs 12.2k gas on top of a plain v4 swap, and 72 tests cover every branch a swap can reach.

## Contents

- [Why](#why)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Evidence](#evidence)
- [Prior art and what is new](#prior-art-and-what-is-new)
- [Design decisions](#design-decisions)
- [Parameters](#parameters)
- [Getting started](#getting-started)
- [Developer tools](#developer-tools)
- [Deploying to Unichain Sepolia](#deploying-to-unichain-sepolia)
- [Security and limitations](#security-and-limitations)
- [History: v1 to v6](#history-v1-to-v7)
- [Repository layout](#repository-layout)
- [References](#references)

## Why

Liquidity providers lose money to arbitrageurs every time the pool's price lags the market: *loss-versus-rebalancing* (LVR). A flat fee cannot tell an arbitrageur from a retail trader, so raising it drives retail away and leaves the price stale, which costs LPs in another way. An oracle can tell them apart, but adds a dependency, a trust assumption and a latency of its own.

Pawtom asks what a pool can learn about a trade **from inside the chain alone**, and charges only where that evidence is real. Two signals survived testing on real flow: a swap that continues the last block's move is more likely to be informed, and a transaction that pays to be first in the block reveals that being first is worth money to it. Everything else (how far a swap moves the price, how large it is, how volatile the market is) charged retail more than arbitrage.

## How it works

All prices are log-prices, `u = ln P`.

| Step | What the hook does |
|---|---|
| **Measure, once per block** | At a block's first swap, before it runs: Δ = u − u_b, the last active block's net move. σ ← EWMA of Δ²/dt, one block counting at most 4σ. A block counts only if it began and ended with liquidity in range. |
| **Momentum** | A swap continuing Δ (price up after an up-move, down after a down-move) pays `c · K(|Δ| − z)` of its unspecified amount, with K(x) = 1 − exp(−x²/2w²), w = k_w·σ, z = k_z·fee, c = 2 bps. Only while the measurement is under 60 s old. |
| **Priority** | A transaction bidding b = tx.gasprice − basefee above φ = 0.1 gwei pays `r_p · (b − φ)` of each swap's unspecified amount (r_p = 10 bps per gwei), capped at 0.1%, on every swap. |
| **Settle** | Both charges go out through `afterSwapReturnDelta` and are donated to in-range LPs in the same swap, with one `Charged` event. Only if the swap left no liquidity in range is the charge held, as ERC-6909 claims, until the next measurement. |

**Worked example** (ETH/USDC defaults, σ ≈ 0.9 bps/s, so w ≈ 1 bp): after a block that moved the price +1.5 bps, a swap pushing it further up pays 0.8 bps on top of the 4.5 bps LP fee; after a +20 bps block it pays the full 2 bps. A swap selling into either move pays 4.5 bps, and so does every swap once the pool has been quiet for a minute.

### Lifecycle of a swap

```mermaid
sequenceDiagram
    autonumber
    actor Trader
    participant Router as Router / Quoter
    participant PM as PoolManager
    participant Hook as PawtomHook
    participant LPs as In-range LPs

    Trader->>Router: swap(exact in or out)
    Router->>PM: unlock → swap(key, params)
    PM->>Hook: beforeSwap
    alt first swap of the block
        Hook->>Hook: Δ ← u − u_b if the last block was backed, σ ← EWMA, u_b ← u
        Hook->>Hook: donate any held charges
    end
    Hook-->>PM: no delta, no fee override
    PM->>PM: swap along the curve (LP fee)
    PM->>Hook: afterSwap(delta)
    Hook->>Hook: momentum = c · K(|Δ| − z) · |unspecified| if it continues Δ and Δ is fresh
    Hook->>Hook: priority = min(r_p · (tip − φ), c_p) · |unspecified|, on every swap
    alt in-range liquidity after the swap
        Hook->>PM: donate(momentum + priority)
        PM-->>LPs: fee growth += charge
    else no in-range liquidity
        Hook->>PM: mint ERC-6909 claims (held until the next measurement)
    end
    Hook-->>PM: afterSwapReturnDelta = +charge
    PM-->>Router: trader delta, net of the charge
```

### The momentum charge

```mermaid
flowchart LR
    A["Δ (this block's measurement),<br/>swap direction"] --> F{"measured<br/>under 60 s ago?"}
    F -- no --> Z["charge = 0<br/>LP fee only"]
    F -- yes --> B{"swap continues Δ?"}
    B -- "no (against it)" --> Z
    B -- yes --> C{"|Δ| > dead zone z?"}
    C -- no --> Z
    C -- yes --> D["K = 1 − exp(−(|Δ| − z)² / 2w²)"]
    D --> E["charge = c · K · |amount|"]
```

## Architecture

```mermaid
flowchart TB
    subgraph onchain["On-chain (Unichain Sepolia)"]
        PM["Uniswap v4 PoolManager"]
        Hook["PawtomHook v8<br/>afterInitialize · beforeSwap · afterSwap<br/>afterSwapReturnDelta"]
        Math["PawtomMath<br/>kernel"]
        PM <--> Hook
        Hook --> Math
    end
    subgraph offchain["Evidence"]
        Flow["30,562 real Unichain swaps<br/>+ Binance 1 s prices"]
        Judge["model/flow_eval.py<br/>markout judge"]
        Model["model/pawtom_model.py<br/>PawtomV7 / V8_DEFAULTS"]
        Flow --> Judge
        Model --> Judge
    end
    subgraph serve["Index and app"]
        Idx["Supabase indexer<br/>Measured · Charged · Swap"]
        App["frontend/ (Vite + React)<br/>quotes from momentumRates()"]
    end
    Model --> Parity["Foundry parity test"]
    Parity --> Hook
    Hook --> Idx
    Idx --> App
    Hook --> App
```

| Contract | Role |
|---|---|
| [`src/PawtomHook.sol`](src/PawtomHook.sol) | The hook: per-pool parameters and state, the once-per-block measurement, both charges, donation. |
| [`src/libraries/PawtomMath.sol`](src/libraries/PawtomMath.sol) | Pure 1e18 fixed-point maths: the kernel `1 − exp(−x²/2w²)` (solady `expWad`). |

## Evidence

### How designs were judged

A charge is only useful if it lands on the right trades. [`model/flow_eval.py`](model/flow_eval.py) takes every swap of a live Uniswap v4 pool on Unichain mainnet over a span of days ([`model/flow_data.py`](model/flow_data.py) fetches any pool and span) with each transaction's priority fee, and labels each swap **informed** or **uninformed** by its markout: its profit against Binance's one-second close 0, 10 or 60 seconds later. Then it re-prices the same flow under each mechanism and asks, with 90% intervals from resampling whole hours:

- **Informed ÷ uninformed**: charge per dollar on informed flow over the charge per dollar on uninformed flow. Above 1 means the charge falls on the right side.
- **Recovered**: the share of informed profit the charge moves to LPs.
- **Priced out**: the share of informed profit the charge would exceed, so that trade would not happen. Those are arbitrages that keep the price fresh, so a high number means a stale pool.

### On the span it was designed on

v7's momentum charge and its parameters were chosen on Nov 15–18 (the dev span). At a 10 s markout:

| Dev span, Nov 15–18 | Flat 10 bps | Pawtom v6 | v7 momentum only | Pawtom v7 | **Pawtom v8** |
|---|---:|---:|---:|---:|---:|
| Charge on informed flow, bps of its volume | 10.00 | 4.87 | 1.12 | 1.36 | **1.68** |
| Charge on uninformed flow | 10.00 | 7.28 | 0.95 | 1.09 | **1.17** |
| **Informed ÷ uninformed** | 1.00 | 0.67 | 1.18 | 1.25 | **1.43** |
| Informed profit recovered for LPs | 22.1% | 5.4% | 11.0% | 13.2% | **16.0%** |
| Arbitrage priced out (stale prices) | 81.3% | 21.7% | 11.2% | 11.9% | **12.7%** |
| Charge on swaps under $1,000 | 10.00 | 5.53 | 1.08 | 1.16 | **1.17** |

**Why v6 failed.** v6 charged moves away from a 60 s reference. On real flow that reference sits at fair value, because the live pool is arbitraged every second, so v6 charged the noise trades that push the price off it and let the arbitrage that brings it back go free.

### Out of sample, criteria fixed first

Before any new swap was fetched, the data, the frozen mechanism and the pass criteria were written down and committed ([`model/PREREGISTRATION.md`](model/PREREGISTRATION.md)): informed ÷ uninformed above 1 at 0, 10 and 60 s; the pooled 10 s interval above 1; swaps under $1k at most 1.5 bps; at most 15% of arbitrage priced out; at least 8% recovered. Every result is reported there, failures included.

| Unseen data, 10 s markout | Volume | v7: ratio (90% interval) | v7 recovered | **v8: ratio** | **v8 recovered** | Verdict |
|---|---:|---:|---:|---:|---:|---|
| ETH/USDC Nov 1–7 | $7.2M | 1.21 [1.11, 1.34] | 11.4% | **1.31** | **12.8%** | pass |
| ETH/USDC Nov 8–14 | $8.1M | 1.33 [1.25, 1.41] | 11.6% | **1.45** | **13.3%** | pass |
| ETH/USDC Nov 19–25 | $12.7M | 1.19 [1.12, 1.28] | 9.6% | **1.52** | **13.6%** | pass |
| **Pooled, three weeks** | **$28.0M** | **1.24 [1.19, 1.29]** | **10.6%** | **1.45 [1.36, 1.56]** | **13.3%** | **pass** |
| ETH/USDT0 Nov 19–25 | $1.7M | 1.10 [1.01, 1.18] | 8.7% | 1.15 | 9.7% | pass |
| HYPE/USDC Nov 19–25 (no ETH side) | $8.8M | 1.10 [1.00, 1.21] (momentum only) | 2.8% | **1.61** | 4.4% | pass |
| ETH/WBTC Nov 19–25 | $9.7M | 1.03, **0.94 at 60 s** | 9.1% | **0.93** | 11.8% | **fail** |

- **v8 replaced v7 by a pre-registered rule.** It passes everything v7 passes on every eligible pool and recovers more. Its priority charge, a rate rather than an amount of ETH, also works on pools with no ETH side: on HYPE/USDC it lifts the ratio from 1.10 to 1.61.
- **Where it fails.** On ETH/WBTC, swaps tipping above 0.5 gwei are *uninformed*, the opposite of ETH/USDC. On a cross pair, a high-tip transaction is often one leg of a multi-pool arbitrage, and this pool's leg is the one that pays. The priority signal depends on the pool, so `priorityRate` is set per pool, 0 to turn it off.
- **Against Uniswap's VolatilePair, on its own Ethereum pool (one day).** VolatilePair's fee discriminates better than Pawtom on that flow: 10 s ratio 1.31 against 1.09 for Pawtom's momentum charge (intervals overlap) and 0.46 for full v8. The priority signal fails on Ethereum, where blocks are not ordered by priority fee, so Pawtom's priority rate is for priority-ordered chains such as Unichain.
- **Two pools could not test anything.** SOL/USDC and WBTC/USDT0 turned out to be one bot's dust flow ($79k and $51k a week, every swap under $100). They are reported as ineligible, and an eligibility rule ($1M a week) was added before the replacement pools were fetched.
- **Walk-forward.** Tuning on one week and testing on the next beats the frozen defaults by 2.7–3.7 points of recovery in two of three steps. Every step chose the strongest priority charge in its grid, which is what v8 adopted. The momentum parameters it chose did not settle, so v8 keeps the momentum defaults.

### Routing competition

The judge holds flow fixed. In a market, a router sends each order to the pool that quotes better, so a charge can also *drive flow away*. [`model/competition_sim.py`](model/competition_sim.py) routes every real order of each unseen week between a plain 5 bps pool and a pool under test, both at 5 bps with half the real liquidity each. Each order is scored against the exchange price 10 s later, over 8 routing seeds:

| Pool under test minus plain pool, LPs' gain a week | Nov 1–7 | Nov 8–14 | Nov 19–25 |
|---|---:|---:|---:|
| Plain 5 bps (noise) | −$31 ± 127 | +$14 ± 57 | −$93 ± 386 |
| **Priority only** | +$72 | **+$196** | **+$203** |
| Momentum only | +$184 | −$42 | **−$646** |
| Pawtom v8 (both) | +$250 | +$130 | −$335 |

**The priority charge never cost LPs money**: retail never tips above the floor, so it never drives retail away. **The momentum charge's effect swings by week**, because it also lands on uninformed orders that happen to continue a move, and a router sends those to the rival. A pool that competes with a cheaper plain pool for routed flow can run priority only (`PawtomConfig.priorityOnly`, momentum cap 0). One with no close rival keeps both.

### Arbitrageurs who adapt

[`model/strategic_arb.py`](model/strategic_arb.py) simulates arbitrage second by second on the real Nov 19–25 price path, with the real pool's depth. The arbitrageurs know Pawtom's rules and try to avoid them.

| Strategy | Effect |
|---|---|
| **Wait out the measurement or skip charged blocks** | A monopolist halves the momentum charges it pays ($223 → $115 a week). With competition the charges return, because rivals take the trades it skips. Staleness barely changes (3.21 → 3.25 bps). |
| **Tip just under the 0.1 gwei floor** | Works only by collusion. Competing arbitrageurs bid until the cost matches the runner-up's value, and at 152k gas a tip of 0.1 gwei costs about $0.03, so any contested opportunity is bid above the floor. Today informed swaps that tip pay a median 6% of (profit + tip) in tips; the priority rate turns most of that from sequencer revenue into LP revenue. |

At the same 5 bps fee, Pawtom v8 earns LPs 3% more than a plain pool in this simulation ($6,822 against $6,624 a week), at 0.09 bps more for retail.

**The ceiling, honestly.** From inside a pool, informed and uninformed flow look alike: v8's AUC is 0.57 by dollar volume, against 0.5 for a coin toss. No oracle-free charge recovers most of LVR. Pawtom recovers what the evidence supports, keeps arbitrage flowing so the price stays fresh, and leaves retail almost untouched.

### Live on Unichain Sepolia

[`PawtomHook v8`](https://unichain-sepolia.blockscout.com/address/0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4), verified on Blockscout, on the platform's test USDC (6 decimals) and WETH (18 decimals), each with a daily faucet. Four live swaps, each exact to the wei ([log](deployments/unichain-sepolia/logs/v8/live_checks.txt)):

| Swap | Result |
|---|---|
| A: the first swap, 3,000 USDC in | no charge: nothing measured yet |
| B: 500 USDC in, continuing A's −20.8 bps block | momentum 3.3055e13 WETH = ⌈2 bps × output⌉, the cap |
| C: 0.1 WETH in, against the next measured move | free |
| D: 2,000 USDC in, against the move, **0.7 gwei tip** | priority 3.9640e14 WETH = ⌈6 bps × output⌉ (10 bps × 0.6 gwei); no momentum |

The Supabase indexer reads the same four swaps with the same charges, directions and tips. The app quotes from the hook's `momentumRates()` view and bids a 0.001 gwei tip. Every deployment, v1 to v8, is listed in [deployments/unichain-sepolia](deployments/unichain-sepolia/README.md).

### On Unichain forks

| Fork | Check | Result |
|---|---|---|
| Unichain mainnet, ETH/USDC at the live 5 bps pool's price and in-range liquidity | a swap continuing a measured ~3 bps move | charged, at most 2 bps, and the charge is the only difference from a plain pool |
| | the same swap against the move | LP fee only |
| Unichain Sepolia, canonical v4 deployment | Quoter vs. settlement | equal |
| | gas overhead | as below |

### Gas

Overhead against a plain v4 swap (106.7k), with cold storage as on a real chain (`isolate = true`).

| Swap | Extra gas |
|---|---:|
| Uncharged (against the move, quiet block, stale measurement, tip at or below the floor): most retail flow | **12.2k** |
| Charged (momentum or priority, donated in the same swap) | **28.9k** |
| First swap of a block (measures, then swaps and charges) | **44.9k** |

A charged swap's floor is the donation: `donate` costs about 9.8k in the PoolManager. The measurement is paid once per block, by whoever trades first.

### Test suite

| Suite | Tests | What it proves |
|---|---:|---|
| `PawtomHookTest` | 49 | Momentum exact against a plain pool (exact in and out); against the move and after a quiet block free; dead zone and kernel ramp; split-invariance within a block; walking a move across blocks pays every step; idle pool back to the LP fee; no measurement from an unbacked block; σ bounds and spike cap; the priority rate below, at and above the floor, in both directions, on exact output, capped, below the base fee, on every swap of a transaction, off at rate 0, without overflow at the largest rate; momentum off on a priority-only pool; a quote at the sender's gas price equals settlement, priority included; `priorityRateFor()` and `momentumRates()` match settlement; donation, held charges and burns in both currencies; JIT sniping; parameter validation and freezing; gas. |
| `PawtomMathTest` | 3 | Kernel known values; bounded, monotone and decreasing in width (fuzzed). |
| `PawtomInvariantsTest` | 1 | Random sequences of swaps, blocks, gaps and tips: each charge is exact and within its cap, and valid swaps never revert. |
| `PawtomParityTest` | 1 | Swap-by-swap parity with the Python model under `V8_DEFAULTS`, both charges (output ≤ 1e-8, charges ≤ 1e-6). |
| `PawtomConfigTest` | 4 | Every parameter set in `PawtomConfig`, priority-only included, is accepted for its fee tier and swaps. |
| `PawtomTestTokenTest` | 6 | The platform's test tokens: owner minting and the daily faucet. |
| `PawtomFork…` | 2 suites | The live Sepolia deployment and a Unichain mainnet ETH/USDC fork, 4 tests (skipped without an RPC URL). |
| Template `EasyPosmTest` | 6 | Position-manager helpers. |
| **Total** | **72** | Fuzz tests run 1,000 cases each in CI. |

| Coverage (`src/`, `forge coverage --ir-minimum`) | Lines | Statements | Branches | Functions |
|---|---:|---:|---:|---:|
| `PawtomHook.sol` | 88.3% | 90.9% | 87.5% | 100% |
| `PawtomMath.sol` | 100% | 100% | 100% | 100% |

`--ir-minimum` maps some lines of the optimised build imprecisely, so line coverage reads lower than the branch coverage the tests reach.

## Prior art and what is new

Charging trades by direction is not new, and Pawtom's momentum charge sits in that family. Here is how it relates to the closest designs.

| Design | What it does | How Pawtom differs |
|---|---|---|
| [Directional fees](https://ethresear.ch/t/lvr-minimization-in-uniswap-v4/15900) (Nezlobin, 2023; Alexander & Fritz, 2024) | Raise the fee in the direction the price moved within the block, through a dynamic LP fee. | The closest idea. Pawtom measures the **last active block** once, at the next block's first swap, and charges its continuation through a **bounded kernel scaled by measured volatility**, with a dead zone, a 60 s expiry and a cap. It keeps a static LP fee and donates the charge in the same swap. It adds a second, independent signal: the priority fee. |
| [Uniswap Labs VolatilePair](https://blog.uniswap.org/volatilepair-hook-pricing-both-sides-of-the-trade) (live on Ethereum mainnet ETH/USDC since Oct 2026) | Separate buy and sell fees, recalculated from recent price moves: after the price rises, buying costs more and selling less. Its formula and parameters are not published. | The same family. Pawtom's rule is public, tested and judged on real flow: a once-per-block measurement from backed blocks, a volatility-scaled kernel with a dead zone, a 60 s expiry and a 2 bps cap. **Judged on VolatilePair's own pool** (one day, 1,657 swaps; [PREREGISTRATION.md](model/PREREGISTRATION.md)), VolatilePair's fee discriminates better (10 s ratio 1.31 [1.07, 1.60]) than Pawtom's momentum charge (1.09 [0.94, 1.27]) and far better than full v8 (0.46), whose priority signal fails on Ethereum because blocks there are not ordered by priority fee. VolatilePair's fee is also much larger: it prices out 45% of arbitrage and charges small swaps 5.3 bps. |
| [Ekubo MEVCapture](https://docs.ekubo.org/concepts/extensions) | An extra fee growing linearly with how far a swap moves the tick from an anchor. | Pawtom does not charge by how far a swap moves the price: on real flow that charges the noise trades more than the arbitrage. |
| Priority-fee taxes ([Paradigm, 2024](https://www.paradigm.xyz/writing/priority-is-all-you-need)); Sorella's Angstrom L2 and other priority-tax hooks on Unichain and Base | Tax a transaction in proportion to its priority fee, on chains whose builder orders by priority. Angstrom L2 already runs this inside a v4 hook, with a floor, and splits it among creator, protocol and LPs. | Pawtom applies it per pool, as a rate of each swap (10 bps per gwei above a floor that retail never reaches, capped at 0.1%), so it needs no ETH price and works on any pool. Shown out of sample to land on informed flow on ETH/USDC, ETH/USDT0 and HYPE/USDC, and not on ETH/WBTC. |
| [Arrakis Diamond](https://arrakis.finance/blog/diamond-a-uniswap-v4-hook-minimizing-lvr), Sorella Angstrom | Change who orders transactions: builder commitments or auctions. | Pawtom needs no builder, auction, sequencer, oracle or keeper. |

**What is new in Pawtom**, taken together. [`MECHANISM.md`](MECHANISM.md) gives the exact formulas and links each property to the test that checks it.

1. **Chosen on real flow, then validated out of sample.** Every candidate was judged against a one-second exchange price before it was built, and the shipped design was tested on unseen weeks and pools against criteria fixed in advance, with its one failure reported.
2. **Momentum through a volatility-scaled kernel with a dead zone and a cap**, measured once per block from backed blocks only, so a drained range or a dust swap cannot fake a move.
3. **Never stale.** A measurement expires after 60 s; an idle pool charges nothing.
4. **Two independent signals, one settlement**: momentum and a priority rate (the priority idea is not new; its combination with momentum, per-pool switches and an evidence trail is), donated to in-range LPs in the same swap, each switchable per pool. The judge ([`model/flow_eval.py`](model/flow_eval.py)) is open, so any pool can be calibrated on its own history before deployment.
5. **Native v4 concentrated liquidity with a quote that equals settlement**, and a `momentumRates()` view for display.

For routers, indexers and LPs, [`INTEGRATING.md`](INTEGRATING.md) covers quoting, priority fees, events and the routing-allowlist checklist.

## Design decisions

| Decision | Problem found | Fix |
|---|---|---|
| **Charge the continuation of the last block, not the distance from a reference** | v6's 60 s reference charged uninformed flow 1.5× what it charged informed flow on real swaps, and priced out a fifth of arbitrage. | Measure the last active block's move and charge only swaps that continue it. Informed ÷ uninformed: 0.67 → 1.25. |
| **Measure once per block, at the next block's first swap** | Measuring at every swap lets a trader shape the measurement inside the block. | Every swap in a block faces one measurement, so splitting inside a block saves nothing (`test_sameBlockSwapsShareOneMeasurement_splitInvariant`). Walking a move across blocks pays at every step. |
| **Only backed blocks count** | After a range is drained, a dust swap can move the price to MIN or MAX tick. Review found the first version still measured a block that *began* unbacked. | A block counts only if it started with liquidity in range and still has it (`UNBACKED` flag). |
| **A 60 s expiry** | Any reference that outlives the market charges on stale information. | A measurement older than `gap` charges nothing. |
| **Priority as a rate, on every swap (v8)** | v7 priced the priority charge as an amount of ETH, once per transaction: it needed an ETH side, and its fixed amount fell on small and large arbitrage alike. | A rate of each swap per gwei above the floor: no ETH side, proportional to size, and on every swap, since a once-per-transaction rate would let a dust swap absorb it. Pre-registered; pooled out-of-sample ratio 1.24 → 1.45. |
| **Momentum can be turned off per pool (v8)** | Routed between a plain pool and a Pawtom pool, real orders showed the momentum charge's effect on LPs swinging from +$184 to −$646 a week, while the priority charge never lost. | `capPips = 0` runs a pool on the priority rate alone (`PawtomConfig.priorityOnly`). |
| **Priority cap 0.1%, not 1%** | Audit finding PWT-16: a wallet or bundler with a high default tip could cost a retail user up to 1%. | Cut to 0.1%; the recovery on real flow did not change. INTEGRATING.md tells routers to bid ≤ 0.1 gwei, and the app bids 0.001 gwei. |
| **Same-swap donation** | Held charges let a JIT position collect 99% of them in one transaction (PWT-00). | Donate in the swap; a sniper collects 0% (`test_jitAfterChargeCannotSnipeIt`). |

## Parameters

Per pool, set by the hook owner before the pool is initialised (`setPoolParams`), otherwise the hook's defaults. Values are 1e18 fixed point except pips, seconds and wei.

| Parameter | Meaning | ETH/USDC 5 bps (default) |
|---|---|---|
| Pool LP fee | Static fee of the pool | 450 pips (4.5 bps) |
| `capPips` | Momentum cap | 200 (2 bps) |
| `kW` | Kernel width w = kW · σ | 1.1 |
| `kZ` | Dead zone z = kZ · fee | 0.111 (0.5 bps) |
| `gap` | How long a measurement counts, seconds | 60 |
| `alpha`, `sigma0`, `sigmaMin`, `sigmaMax` | σ EWMA weight per second, start value and clamp | ETH/USDC calibration |
| `priorityFloor` | Tips at or below this pay nothing | 0.1 gwei |
| `priorityRate` | Share of each swap charged per wei of tip above the floor (1e18 = 100%); 0 = off | 1e6 = 10 bps per gwei |
| `priorityCapPips` | Priority cap | 1000 (0.1%) |

`capPips` may be 0 (momentum off). `_validate` requires cap + priority cap + fee < 100%, `kW` > 0 and 1 s ≤ gap ≤ 1 day. [`model/calibrate.py`](model/calibrate.py) derives σ parameters for any Binance pair; [`script/base/PawtomConfig.sol`](script/base/PawtomConfig.sol) has sets for ETH/USDC, BTC/USDC and UNI/USDC, and `PawtomConfigTest` checks the hook accepts each.

## Getting started

Requires [Foundry](https://getfoundry.sh) (CI uses v1.9.0) and Python 3.

```bash
git clone --recurse-submodules https://github.com/Prakhar-30/Pawtom-Swap.git
cd Pawtom-Swap
forge build
forge test                        # unit, integration, invariant and parity tests
python3 model/pawtom_model.py     # reference vectors and parity sequences
```

| Task | Command |
|---|---|
| Fork tests | `UNICHAIN_SEPOLIA_RPC_URL=https://sepolia.unichain.org UNICHAIN_RPC_URL=https://mainnet.unichain.org forge test --match-path test/PawtomFork.t.sol -vv` |
| Coverage | `forge coverage --ir-minimum --report summary --no-match-test test_gas_overheadVsPlainPool` |
| Judge mechanisms on real flow | `python3 model/flow_eval.py --horizon 10` (also 0 and 60) |
| A trading strategy against the live pool (dry run) | `cd examples/strategies && npm install && REFERENCE_PRICE=3010.5 node restoring-flow.ts` |
| Run the app | `cd frontend && npm install && npm run dev` |

CI ([`.github/workflows/test.yml`](.github/workflows/test.yml)) runs on every push and pull request: `forge fmt --check`, `forge build --sizes`, `forge test` with 1,000 fuzz runs, and the model's reference vectors.

## Developer tools

| Tool | What it is |
|---|---|
| [`@pawtom/sdk`](packages/sdk) | TypeScript SDK over viem. It provides pool state; exact quotes simulated at the sender's priority fee, with an LP fee / momentum / priority breakdown; explanations of past swaps; and **unsigned** swap and liquidity transactions |
| [`@pawtom/mcp`](packages/mcp) | MCP server for Claude and other agents: ten tools (state, quote, explain, build, benchmark) and four resources. It never signs or sends |
| [`skills/pawtom`](skills/pawtom) | A Claude skill: which tool for which task, five rules (quote at the sender's priority fee, never send the bare quote, never handle keys, say where the priority charge means nothing, report evidence with intervals and failures), and references |
| [Read API](supabase/functions/pawtom-api) | Read-only REST API (Supabase Edge Function, publishable key) over the SDK and the indexer, described in OpenAPI: `/v1/pools/:pool/quote`, `/v1/tx/:hash`, `/v1/benchmark` and more |
| [`pawtom-judge`](packages/judge) | The benchmark as a pip package. It scores any fee mechanism on real swap flow for any v4 pool defined in JSON, including live dynamic-fee hooks by the fee each swap actually paid |

```bash
npm install @pawtom/sdk viem                  # the SDK
claude mcp add pawtom -- npx -y @pawtom/mcp   # the MCP server, in Claude Code
```

Both are on npm: [`@pawtom/sdk`](https://www.npmjs.com/package/@pawtom/sdk) and [`@pawtom/mcp`](https://www.npmjs.com/package/@pawtom/mcp). Step-by-step setup for every tool, with a live quote, is on the [Developer tools](https://pawtom-swap.vercel.app/docs/developer-tools) docs page; runnable SDK scripts are in [`examples/sdk`](examples/sdk).

## Deploying to Unichain Sepolia

The scripts use the canonical Uniswap v4 contracts on the target chain and the standard CREATE2 deployer.

1. **A funded wallet.** Get Unichain Sepolia ETH from a faucet and import the key into an encrypted Foundry keystore, rather than passing it on the command line:

   ```bash
   cast wallet import pawtom-deployer --interactive
   export RPC=https://sepolia.unichain.org SENDER=<your address>
   deploy() { forge script "$@" --rpc-url "$RPC" --account pawtom-deployer --sender "$SENDER" --broadcast; }
   ```

   > [!WARNING]
   > Never use Anvil's well-known test keys on a live network. On Unichain Sepolia the first Anvil account is delegated (EIP-7702) to a sweeper contract that takes any ETH sent to it.

2. **Deploy the hook.** It is owned by the deployer unless `HOOK_OWNER` is set; the owner can only configure pools before they are initialised.

   ```bash
   deploy script/00_DeployHook.s.sol
   export HOOK=<printed PawtomHook address>
   ```

3. **Create a pool, add liquidity and swap.** Use real tokens, `0x0000000000000000000000000000000000000000` for native ETH, or test tokens:

   ```bash
   deploy script/testing/01_DeployTestTokens.s.sol          # prints TOKEN0 / TOKEN1
   export TOKEN0=<…> TOKEN1=<…>
   deploy script/01_CreatePoolAndAddLiquidity.s.sol        # SQRT_PRICE_X96, AMOUNT0/1, RANGE_SPACINGS optional
   AMOUNT0=10e18 AMOUNT1=10e18 deploy script/02_AddLiquidity.s.sol
   AMOUNT_IN=1e18 deploy script/03_Swap.s.sol
   ```

To rehearse first, fork Unichain Sepolia locally (`anvil --fork-url https://sepolia.unichain.org --block-time 1`), point `RPC` at it, and fund a fresh account with `cast rpc anvil_setBalance`.

## Security and limitations

- **Routing.** Hooks that return a swap delta need the Uniswap routing allowlist to receive routed flow. The hook is non-upgradeable, needs no hookData, and the Quoter equals settlement in the same block.
- **Priority fees and quotes.** The priority charge depends only on the gas price the sender chooses, so a quote simulated at that gas price includes it exactly (`test_priority_quoteAtTheSendersGasPriceEqualsSettlement`, and checked against the live pool). A quote at gas price 0, the usual default, leaves it out. A transaction sent with a tip above 0.1 gwei, by an ERC-4337 bundler or a wallet with a high default, can pay up to 0.1% more than quoted (PWT-16). Routers should bid ≤ 0.1 gwei.
- **Across blocks.** A swap that lands in a later block than its quote faces that block's measurement: up to 2 bps more, or less. Quote with slippage, never `amountOutMin = quote`.
- **Owner.** The owner can set a pool's parameters only before the pool is initialised; it has no power over live pools or funds.
- **Rounding.** Charges round up, in favour of LPs; the kernel saturates exactly at 1 and never reverts, the priority rate is compared with its cap before multiplying so no tip can overflow it, and Δ is clamped to int64.
- **Volatility manipulation.** One block's move counts at most 4σ and σ is clamped to `[sigmaMin, sigmaMax]`; pushing σ costs fees and charges.
- **Signal strength.** On-chain signals separate informed from uninformed flow only weakly (AUC 0.57). Pawtom recovers 9–17% of informed profit depending on the horizon, not most of LVR. The evaluation re-prices observed flow as given; a charged pool would see somewhat different flow.
- **Review.** An internal security review (Slither plus a manual checklist, findings PWT-00 to PWT-26) is in [`audit/2026-11-internal-review.md`](audit/2026-11-internal-review.md). It is **not a professional audit**. Testnet only.

## History: v1 to v7

Earlier versions charged a swap by how far it moved the price from a reference re-measured every 60 s, through an error-function integral averaged over the swap's path. That design was split-invariant, capped and gas-optimised, passed a six-year minute-data backtest (8–10% less LP loss than a standard 5 bps pool) and a 2,190-day replay on chain, matched to the model at 100.000000%. Judged on real Unichain flow by markout, it charged the wrong side, which is why v7 replaced it. Its code, tests, figures and replay scripts are in the git history before `pawtom-v7`; its deployments and logs remain in [deployments/unichain-sepolia](deployments/unichain-sepolia/README.md), and its review in the [internal review](audit/2026-11-internal-review.md).

v7 ([`0x0517AF83…D0c4`](https://unichain-sepolia.blockscout.com/address/0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4)) introduced the measured-momentum charge v8 keeps, with a priority charge priced as an amount of ETH once per transaction, which v8 replaced with a rate. Its pool, indexer stream and live checks stay in [deployments/unichain-sepolia](deployments/unichain-sepolia/README.md).

## Repository layout

```
src/PawtomHook.sol                       the hook (v8)
src/libraries/PawtomMath.sol             kernel and ETH conversion (pure, 1e18 fixed point)
MECHANISM.md                             the formulas, and each property with the test that checks it
INTEGRATING.md                           for routers, indexers and LPs
test/                                    hook, math, invariants, parity, config, forks
script/00_DeployHook.s.sol               mine the hook address and deploy PawtomHook
script/01..03_*.s.sol                    create a pool, add liquidity, swap
script/base/PawtomConfig.sol             parameter sets per pair
script/testing/01_DeployTestTokens.s.sol mintable test tokens for testnets
deployments/unichain-sepolia/            live addresses, broadcasts and logs, v1 to v8
model/pawtom_model.py                    Python reference model (PawtomV7, V8_DEFAULTS) and parity vectors
model/PREREGISTRATION.md                 the out-of-sample test: criteria fixed first, then every result
model/flow_data.py                       fetch any v4 pool's swaps, priority fees and reference prices
model/pooled.py                          pooled out-of-sample result with intervals
model/walk_forward.py                    tune on one week, test on the next
model/competition_sim.py                 routing competition: a Pawtom pool against a plain pool
model/strategic_arb.py                   arbitrageurs who know the rules
model/export_benchmark.py                the judge's results as one scoreboard (results/benchmark.json)
packages/sdk/                            @pawtom/sdk: TypeScript SDK
packages/mcp/                            @pawtom/mcp: MCP server
packages/judge/                          pawtom-judge: the benchmark as a pip package
skills/pawtom/                           the Claude skill
supabase/functions/pawtom-api/           the read-only REST API
model/flow_eval.py                       judge charge mechanisms on real flow by markout
model/fetch_tx_meta.py                   priority fees of the dev span's swaps
model/real_swaps.py                      v6's re-pricing of the real swaps (historical)
model/calibrate.py                       calibrate σ parameters for any pair
supabase/                                indexer (Edge Function) and schema migrations
frontend/                                the app: swap, pools, portfolio, analytics, docs
examples/strategies/                     a trading strategy against the live pool
script/live/                             v6 live harness and demo (they target the v6 deployment)
audit/2026-11-internal-review.md         internal security review
```

## References

- Milionis, Moallemi & Roughgarden, [*Automated Market Making and Arbitrage Profits in the Presence of Fees*](https://arxiv.org/abs/2305.14604)
- Milionis, Moallemi, Roughgarden & Zhang, *Automated Market Making and Loss-Versus-Rebalancing* (LVR)
- Nezlobin, [LVR-minimization in Uniswap v4](https://ethresear.ch/t/lvr-minimization-in-uniswap-v4/15900); Alexander & Fritz (2024), directional fees; Campbell, Bergault, Milionis & Nutz (2025), optimal AMM fees with routed flow
- Paradigm, [*Priority Is All You Need*](https://www.paradigm.xyz/writing/priority-is-all-you-need) (2024): MEV taxes on priority-ordered chains
- Ekubo [MEVCapture extension](https://docs.ekubo.org/concepts/extensions); Uniswap Labs [VolatilePair](https://blog.uniswap.org/volatilepair-hook-pricing-both-sides-of-the-trade); Arrakis [Diamond](https://arrakis.finance/blog/diamond-a-uniswap-v4-hook-minimizing-lvr)
- [Uniswap v4 hook template](https://github.com/uniswapfoundation/v4-template) · [Uniswap v4 docs](https://docs.uniswap.org/contracts/v4/overview)

## License

[MIT](LICENSE) © 2026 Prakhar Srivastava
