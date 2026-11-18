<div align="center">

# Pawtom Swap

**A Uniswap v4 hook that prices the information a trade takes.**

[![CI](https://github.com/Prakhar-30/Pawtom-Swap/actions/workflows/test.yml/badge.svg)](https://github.com/Prakhar-30/Pawtom-Swap/actions/workflows/test.yml)
![Solidity](https://img.shields.io/badge/Solidity-0.8.30-363636?logo=solidity)
![Foundry](https://img.shields.io/badge/Foundry-1.9.0-orange)
![Uniswap v4](https://img.shields.io/badge/Uniswap-v4%20hook-ff007a)
![Tests](https://img.shields.io/badge/tests-89%20passing-brightgreen)
![Coverage](https://img.shields.io/badge/line%20coverage-100%25-brightgreen)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/img/collapse-dark.gif">
  <img alt="Animation: an arbitrage drags the price away from the measured state and pays for the lost overlap, then the next window collapses onto the new price and the rate returns to the base fee" src="assets/img/collapse-light.gif" width="820">
</picture>

</div>

Every swap pays the pool's normal LP fee, **plus a charge for how far it moves the price away from where the pool last measured it**. Trades near the last measured price pay only the LP fee. Trades that drag the price far from it, typically arbitrage after the market moves, pay a growing share of their output, never more than a cap. The charge goes to the LPs who were in range for that trade, in the same swap. The picture behind it is quantum measurement: each window "collapses" the price, and a trade pays for the overlap it destroys.

**At a glance**

- **Mechanism:** a capped, volatility-scaled charge on the part of a swap that moves away from a reference re-measured every 60 s, averaged over the swap's price path so splitting a trade does not lower it. It runs on ordinary v4 concentrated liquidity, with no oracle, keeper or auction. See [How it works](#how-it-works) and [`MECHANISM.md`](MECHANISM.md).
- **Six-year backtest:** 8–10% less LP loss than a standard 5 bps pool, while the market's retail traders pay 5.5–10.6% less. Against other mechanisms it sits between an uncapped linear surcharge (more LP protection, less for retail) and a directional fee (the reverse). See [Evidence](#evidence).
- **Real flow, honestly:** re-priced on three days of real Unichain ETH/USDC swaps, the charge would fall about twice as heavily, per dollar, on swaps moving the pool away from the exchange price as on swaps moving it toward it. On a pool arbitraged every second, displacing trades pay and restoring arbitrage is free. See [Real Unichain flow](#real-unichain-flow-who-would-pay).
- **Live and verified:** deployed and verified on Unichain Sepolia. Every swap costs under 30k gas on top of a plain v4 swap, the quote equals settlement, and 89 tests pass, including a 2,190-step history replay checked against an independent model.

## Contents

- [Why](#why)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Evidence](#evidence)
- [Prior art and what is new](#prior-art-and-what-is-new)
- [Design decisions](#design-decisions)
- [Parameters](#parameters)
- [Getting started](#getting-started)
- [Deploying to Unichain Sepolia](#deploying-to-unichain-sepolia)
- [Security and limitations](#security-and-limitations)
- [Repository layout](#repository-layout)
- [References](#references)

## Why

Liquidity providers lose money to arbitrageurs every time the pool's price lags the market: *loss-versus-rebalancing* (LVR). A flat fee can't tell an arbitrageur from a retail trader, so raising it to cover LVR drives retail flow away. Pawtom charges by **how far a trade moves the price from where it was last measured**. Small, uninformed trades barely move it and pay the base fee; arbitrage moves it a lot and pays for it.

## How it works

All prices are log-prices, `u = ln P`. The physics maps onto the pool like this:

| Physics | Pool |
|---|---|
| **Measurement / collapse** | The first swap after the collapse window `T` has elapsed sets the reference `μc` to the current price. Every swap in that window, across any number of blocks, is measured against it. |
| **Schrödinger free spreading** | Between measurements the price state is a Gaussian packet of width `w = k_w · σ · √T`, where `σ` is an EWMA of per-second log-price volatility. |
| **Heisenberg floor** | The base fee already prices ±`f₀` of uncertainty, so moves within the dead zone `z = k_z · f₀` of `μc` are never charged. |
| **Born fidelity** | A displacement `d` beyond the dead zone keeps overlap `F = exp(−d²/2w²)` with the collapsed state; the decoherence kernel is `K = 1 − F`. |
| **Path integral** | A trade pays `c · avg(K) · |amount|`, with `K` averaged over the part of its own price path that moves away from `μc`. The integral is additive, so splitting a trade inside a window doesn't reduce the charge. |

The integral has a closed form, `∫ₐᵇ K dx = (b − a) − w·√(π/2)·[erf(b/w√2) − erf(a/w√2)]`, evaluated on-chain in 1e18 fixed point with the Abramowitz–Stegun 7.1.26 `erf`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/img/rate-vs-move-dark.png">
  <img alt="Line chart: total rate paid against the price move away from the collapse point. Flat at the 4.5 bps base fee inside the dead zone, rising to 29.5 bps at a 35.5 bps arbitrage move and approaching the 44.5 bps cap" src="assets/img/rate-vs-move-light.png" width="760">
</picture>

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
    alt window T has elapsed since the last collapse
        Hook->>Hook: donate any held charges
        Hook->>Hook: collapse: μc ← u, update σ, next T
    end
    Hook->>Hook: remember u_start (transient storage)
    Hook-->>PM: no delta, no fee override
    PM->>PM: swap along the curve (LP fee f₀)
    PM->>Hook: afterSwap(delta)
    Hook->>Hook: avg K over u_start → u_end beyond the dead zone
    Hook->>Hook: charge = c · avg K · |unspecified amount| (rounded up)
    alt in-range liquidity after the swap
        Hook->>PM: donate(charge)
        PM-->>LPs: fee growth += charge
    else no in-range liquidity
        Hook->>PM: mint ERC-6909 claims (held until the next collapse)
    end
    Hook-->>PM: afterSwapReturnDelta = +charge
    PM-->>Router: trader delta, net of the charge
    Router-->>Trader: output (exact in) is reduced / input (exact out) is increased
```

### How the charge is computed

```mermaid
flowchart LR
    A["u_start, u_end, μc"] --> B{"moving away from μc?"}
    B -- "no (toward μc)" --> Z["charge = 0<br/>base fee only"]
    B -- yes --> C{"beyond the dead zone<br/>|u − μc| > z?"}
    C -- no --> Z
    C -- yes --> D["A = ∫ K(u − μc) du<br/>over the away part"]
    D --> E["avg K = A / |u_end − u_start|"]
    E --> F["charge = c · avg K · |amount|"]
```

### Collapse windows

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Measured: pool initialised (μc = price, σ = σ₀)
    Measured --> Measured: swap within T: charged against the same μc
    Measured --> Collapse: first swap after T
    Collapse --> Measured: μc ← price, σ ← EWMA(move²/Δt), T ← fixed or clamp((k_T·z/σ)²)
```

## Architecture

```mermaid
flowchart TB
    subgraph onchain["On-chain"]
        PM["Uniswap v4 PoolManager"]
        Hook["PawtomHook<br/>afterInitialize · beforeSwap · afterSwap<br/>afterSwapReturnDelta"]
        Math["PawtomMath<br/>erf · intK · awayInt"]
        PM <--> Hook
        Hook --> Math
    end
    subgraph offchain["Off-chain validation"]
        Data["Binance ETH/USDT<br/>1-minute data, 6 years"]
        Model["Python reference model<br/>model/pawtom_model.py"]
        BT["Competition backtest<br/>model/backtest.py"]
        Hist["Daily replay vectors<br/>model/history.py"]
        Data --> BT
        Data --> Hist
        Model --> BT
        Model --> Hist
    end
    subgraph tests["Foundry test suite"]
        Unit["Math · hook · invariants"]
        Parity["Parity with the model"]
        HistT["6-year replay through the real hook"]
        Fork["Unichain Sepolia / mainnet forks"]
    end
    Hist --> HistT
    Model --> Parity
    Unit --> Hook
    Parity --> Hook
    HistT --> Hook
    Fork --> PM
```

| Contract | Role |
|---|---|
| [`src/PawtomHook.sol`](src/PawtomHook.sol) | The hook: per-pool parameters and state, collapse windows, the charge, donation. |
| [`src/libraries/PawtomMath.sol`](src/libraries/PawtomMath.sol) | Pure 1e18 fixed-point maths: `erf`, the closed-form integral `intK`, and `awayInt`. |

## Evidence

What the mechanism does to LPs and traders, how it compares, where it falls short, and what has been verified on chain.

### Competition backtest (six years of minute data)

[`model/backtest.py`](model/backtest.py) re-implements the product overview's method over 3,153,616 minutes. Each market has two pools of equal capital that compete for routed retail flow, and each pool faces one profit-maximising CEX-DEX arbitrage per minute. One pool is always a standard 5 bps v4 pool; the other is

- **Pawtom** (4.5 bps + collapse charge),
- the **status quo**: another standard 5 bps pool, or
- a **plain 4.5 bps** pool, to separate what the charge adds from simply undercutting the fee.

Retail volume is the key unknown, so it is swept from 1 to 16 orders a minute; three seeds per point agree within 0.03 pp.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/img/progression-dark.gif">
  <img alt="Animation over six years, month by month: cumulative LP loss indexed to the status quo settles near 90 for Pawtom against 100 for a standard 5 bps pool and 99.8 for a plain 4.5 bps pool; the average retail price across the market stays near 4.63 bps with Pawtom, 5.05 bps in the status quo and 4.60 bps with a plain 4.5 bps pool" src="assets/img/progression-light.gif" width="760">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/img/backtest-dark.png">
  <img alt="Bar chart: with Pawtom instead of a standard 5 bps pool, LP loss is 10.1, 10.0, 9.8, 9.3 and 8.1 percent smaller and the market's retail price 10.6, 9.6, 8.3, 6.8 and 5.5 percent lower at 1, 2, 4, 8 and 16 retail orders per minute" src="assets/img/backtest-light.png" width="760">
</picture>

| Retail orders / min | LP loss vs. status quo | Price paid by Pawtom's traders | Market-wide retail price | LP loss vs. plain 4.5 bps |
|---:|---:|---:|---:|---:|
| 1 | **10.1% smaller** | 4.27 vs. 5.06 bps (**15.5% less**) | **10.6% lower** | 12.0% smaller |
| 2 | **10.0% smaller** | 4.34 vs. 5.05 bps (**14.1% less**) | **9.6% lower** | 11.3% smaller |
| 4 | **9.8% smaller** | 4.43 vs. 5.05 bps (**12.4% less**) | **8.3% lower** | 9.7% smaller |
| 8 | **9.3% smaller** | 4.50 vs. 5.05 bps (**10.9% less**) | **6.8% lower** | 5.8% smaller |
| 16 | **8.1% smaller** | 4.55 vs. 5.05 bps (**10.0% less**) | **5.5% lower** | 4.4% larger |

**Reading it.** Compared with the status quo, Pawtom cuts LPs' cumulative six-year loss by 8–10% *and* lowers what retail traders pay. The collapse charge recovers about half of LP capital per year from arbitrageurs, who are the ones paying more. A plain 4.5 bps pool would lower the market's retail price slightly more (about 9%), but it only beats the status quo for LPs when retail flow is heavy. **Absolute P&L is negative for every pool** in this model, because a fixed 40× concentrated position through 2021's volatility has very large LVR, so only the differences between markets are meaningful.

### Head-to-head with other mechanisms

The same backtest (six years of minute data, the same 5 bps rival, the same retail routing, 3 seeds) run on the mechanisms in [Prior art](#prior-art-and-what-is-new), each with Pawtom's 4.5 bps base fee and one-minute window. These are our own models of each idea (see [`model/backtest.py`](model/backtest.py)), not those protocols' code. The linear anchor surcharge is the base fee × ticks moved from the window-start anchor ÷ tick spacing, uncapped. It is run twice: against an arbitrageur who makes one swap a minute, and against one who splits each move into 10 swaps, which lowers that surcharge but not Pawtom's (see [split-invariance](#split-invariance)). The directional fee adds the previous window's move to the base fee in that direction and takes it off the other way.

| Retail / min | Mechanism | LP loss vs. status quo | Price its traders pay | Market-wide retail price |
|---:|---|---:|---:|---:|
| 1 | **Pawtom** | **10.1% smaller** | 4.27 bps | **10.6% lower** |
| 1 | Linear anchor surcharge, arbitrage splits ×10 | 16.0% smaller | 2.05 bps | 7.9% lower |
| 1 | Linear anchor surcharge, one swap | 21.6% smaller | −1.87 bps | 43.4% lower |
| 1 | Directional fee | 3.0% smaller | 4.48 bps | 13.5% lower |
| 4 | **Pawtom** | **9.8% smaller** | 4.43 bps | **8.3% lower** |
| 4 | Linear anchor surcharge, arbitrage splits ×10 | 15.2% smaller | 3.06 bps | 4.7% lower |
| 4 | Directional fee | 2.3% smaller | 4.51 bps | 12.0% lower |
| 16 | **Pawtom** | **8.1% smaller** | 4.55 bps | **5.5% lower** |
| 16 | Linear anchor surcharge, arbitrage splits ×10 | 9.5% smaller | 3.97 bps | 2.1% lower |
| 16 | Directional fee | 1.9% larger | 4.46 bps | 9.8% lower |

**Reading it.** No mechanism wins on every axis.

- **The uncapped linear surcharge cuts LP loss the most.** It charges large moves without limit: 135 bps at a 300 bps move, where Pawtom stops at 40. Against a one-swap arbitrageur it looks best of all, but its price then goes stale and routed retail orders trade *below* the exchange price (−1.87 bps). That gain to retail is the LPs' loss in another form. Once arbitrage splits its moves, its LP advantage shrinks to 1–6 points, and it gives retail the smallest improvement.
- **The directional fee** is the gentlest on retail but barely protects LPs, and with heavy retail flow it does worse than the status quo.
- **Pawtom** sits between them by design. It cuts LP loss less than the linear surcharge and more than the directional fee, and it lowers the market's retail price more than the linear surcharge with split arbitrage and less than the directional fee. It is also capped, so routers and retail see bounded prices, and split-invariant.

[Real Unichain flow](#real-unichain-flow-who-would-pay) is the necessary counterweight to all of these numbers: the backtest's stylised flow favours charging the moves away from a window's reference more than real flow does.

### Real Unichain flow: who would pay

The backtest assumes one arbitrage per minute and random retail orders in between. [`model/real_swaps.py`](model/real_swaps.py) tests that assumption against reality. It takes every swap of the live Uniswap v4 ETH/USDC pool on Unichain mainnet over three days (Nov 15–18, 2026: 30,620 swaps, $2.82M), walks the real price path with Pawtom's own window, volatility and charge logic, and computes what each swap would have paid. Each swap is labelled **informed** if it moved the pool toward Binance's price at the close of its minute, less the trailing USDT/USDC basis (a median of −6.7 bps over these days), and **uninformed** otherwise.

| Default settings (60 s window, dead zone = fee) | Swaps | Volume | Charge | bps of volume |
|---|---:|---:|---:|---:|
| All swaps | 30,620 | $2.82M | $1,693 | 6.00 |
| Informed (toward the exchange price) | 15,689 | $1.60M | $754 | **4.72** |
| Uninformed (away from it) | 8,113 | $0.59M | $599 | **10.23** |

*Swaps after the last published Binance day are not labelled.*

**This result goes against the design's intent.** On real flow, per dollar traded, uninformed swaps would pay about twice what informed swaps pay. The live pool is arbitraged in small swaps every second, so its price stays close to the exchange price and the window's reference is effectively fair value. A noise trade that pushes the pool off fair value moves away from the reference and is charged; the arbitrage that pushes it back moves toward the reference and is free. Arbitrage is charged heavily only when the exchange price moves past the dead zone within a window. No setting reverses this: windows of 120–300 s narrow the gap (ratio 0.53), and a wider dead zone lowers both groups' charges without changing the order.

| Window | 6 s | 12 s | 30 s | 60 s | 120 s | 300 s |
|---|---:|---:|---:|---:|---:|---:|
| Informed / uninformed charge per $, dead zone = fee | 0.30 | 0.36 | 0.45 | 0.46 | 0.53 | 0.53 |
| Same, dead zone = 2 × fee | 0.19 | 0.23 | 0.33 | 0.36 | 0.44 | 0.47 |

**Caveats.** This is a static re-pricing: it takes the observed flow as given, while a charged pool would see different flow. Informedness is judged from minute closes, which is coarse against a pool that moves every second. The pool holds about $1M a day of volume, mostly in swaps under $1,000. The six-year backtest's results (8–10% less LP loss) rest on its stylised flow, which this data does not match. The open question for the mechanism is a reference that tracks fair value inside the window without an oracle.

### Split-invariance

Pawtom charges `cap × avgK × output`, where avgK is averaged over the swap's whole price path. A move made in one swap and the same move split into many swaps within a window therefore pay the same total. `testFuzz_splitInvariance`, `testFuzz_splitInvarianceAcrossBlocksInWindow` and `testFuzz_splitInvarianceLargeMoves` check this on the hook, to within 0.1% (0.5% for large moves).

A surcharge measured from a fixed anchor charges each swap by its own end point instead, so early pieces of a split pay less. [`model/split_invariance.py`](model/split_invariance.py) splits one +40 bps move into 1 to 20 swaps. Pawtom stays within 0.03% of the one-swap charge. A linear anchor surcharge in the style of Ekubo's MEVCapture falls to 75% with two swaps and to 52% with twenty.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/img/split-dark.png">
  <img alt="Line chart: total charge as a percentage of the one-swap charge when a +40 bps move is split into 1 to 20 swaps. Pawtom stays at 100%; a linear anchor surcharge falls to 75% at two swaps and 52% at twenty" src="assets/img/split-light.png" width="760">
</picture>

### Fixed or adaptive window

The hook can size its window to volatility: T = clamp((k_T · z / σ)², T_min, T_max), shorter when the market moves fast and longer when it is quiet. Measured against the fixed 60 s window:

| Retail / min | LP loss vs. status quo: fixed 60 s | Adaptive (1–5 min) | Market-wide retail price: fixed | Adaptive |
|---:|---:|---:|---:|---:|
| 1 | 10.1% smaller | **12.2% smaller** | **10.6% lower** | 9.5% lower |
| 4 | 9.8% smaller | **11.7% smaller** | **8.3% lower** | 7.4% lower |
| 16 | 8.1% smaller | **8.5% smaller** | **5.5% lower** | 4.8% lower |

Minute data cannot resolve windows under a minute, so the backtest runs 1–5 minutes. At one-second resolution on [real Unichain flow](#real-unichain-flow-who-would-pay), the adaptive window (12–300 s) settles near 56 s and changes nothing: the informed-to-uninformed ratio stays at 0.46.

**Decision: the fixed 60 s window stays the default.** The adaptive window gives LPs 0.4–2.1 points more at a cost of 0.7–1.1 points to the market's retail price, and real flow shows no difference. The fixed window is also the configuration the model, the six-year replay and every published number are verified against. The adaptive version is available as `PawtomConfig.ethUsdc5bpsAdaptive()`.

### Six years of real ETH/USDC through the hook

[`model/history.py`](model/history.py) turns Binance's minute data (Nov 2020 – Oct 2026) into 2,191 daily closes. [`test/PawtomHistoryTest`](test/PawtomHistory.t.sol) moves a Pawtom pool to each day's close, one 1 s window per day, and checks every output and charge against the model. All 2,190 steps match. 2,141 of the 2,190 days are charged, 9.54 bps of arbitrage output on average.

The same replay has also run **on chain**, through hook v6 on Unichain Sepolia: 2,190 swaps, each in a later block than the one before, and all 2,190 charges match the model, re-run with the real block timestamps. The total charge equals the model to 100.000000% ([record](deployments/unichain-sepolia/README.md#v6-six-years-of-ethusdc-replayed-on-chain)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/img/history-dark.png">
  <img alt="Two stacked charts: ETH price from about 400 to 4,800 and back to 2,256 USD over 2020 to 2026, and the collapse charge per day in basis points, mostly under 10 bps with spikes up to about 30 bps on large daily moves" src="assets/img/history-light.png" width="760">
</picture>

```mermaid
flowchart LR
    B["Binance 1-minute<br/>ETH/USDT, 6 years"] --> H["model/history.py<br/>daily closes + expected<br/>output & charge per step"]
    H --> T["Foundry: replay through<br/>the real hook (CI)"]
    H --> S["script/04_ReplayHistory.s.sol<br/>replay on Unichain Sepolia"]
    S --> V["model/verify_replay.py<br/>re-run the model with the<br/>real block timestamps"]
    T --> OK1["2,190 / 2,190 match"]
    V --> OK2["Unichain Sepolia, v6:<br/>2,190 / 2,190 match, 100.000000%"]
```

### Live on Unichain Sepolia

The latest hook code is **v6**, which is gas-optimised: every swap costs under 30k gas on top of a plain v4 swap. On v3's scenarios, with the same liquidity, each charged swap uses 9.7k less gas by actual `gasUsed`. The platform deployment is **v3**: [`PawtomHook`](https://unichain-sepolia.blockscout.com/address/0x876d1D611c905ADE7Ce7DC3d2f65d72de71FD0c4) on the platform's own test [USDC](https://unichain-sepolia.blockscout.com/address/0x577CC3ab9650832658029E3C9dd051A035f8eD23) (6 decimals) and [WETH](https://unichain-sepolia.blockscout.com/address/0x6e28800a4f656E30C03B3d26cF097C624a3932B1), each with a daily faucet. It has three pools: a deep main pool, a narrow pool and a full-range pool. All contracts are verified.

30 live swap transactions passed 120 of 120 checks, alongside 13 guard simulations:
- dust swaps;
- the dead zone's edge and the ramp to exactly the 40 bps cap;
- a buy-and-sell round trip in one transaction;
- splitting a move across windows;
- swaps of about 1e33 raw units across the whole tick range;
- draining a range and rescuing it;
- idle drift.

v4 adds the PWT-13 volatility cap and a native ETH/USDC pool, where charges on ETH are donated in ETH; 18 of 18 checks pass there. Earlier, v1 surfaced PWT-11 and v2 proved its fix. The details are in [deployments/unichain-sepolia](deployments/unichain-sepolia/README.md).

### On Unichain forks

| Fork | Check | Result |
|---|---|---|
| Unichain mainnet, ETH/USDC at the live 5 bps pool's price and liquidity | 35.5 bps arbitrage | **25.05 bps** on top of the base fee (overview: ~25) |
| | 1 bp retail buy | base fee only |
| Unichain Sepolia, canonical v4 deployment | Quoter vs. settlement | equal |
| | Deploy → pool → liquidity → swaps (scripts, ERC-20 and native ETH) | all succeed |

### Gas

Overhead against a plain v4 pool, measured with cold storage as on a real chain (`isolate = true`). The same numbers reproduce on a fork of the real Unichain Sepolia deployment, where a plain swap costs 106.6k gas.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/img/gas-dark.png">
  <img alt="Bar chart: extra gas per swap. Original design 96.7k first swap and 49.1k later swap; before optimisation 39.8k and 39.3k; optimised 24.1k and 29.6k, both under the 30k target" src="assets/img/gas-light.png" width="760">
</picture>

| Swap | Original design | Before optimisation | Optimised |
|---|---:|---:|---:|
| First swap in a window (collapse + charge) | 96.7k | 39.8k | **24.1k** |
| Later swap in a window (charge) | 49.1k | 39.3k | **29.6k** |
| Swap inside the dead zone (no charge) | | 18.1k | **15.4k** |

A charged swap's floor is the donation to LPs. `donate` costs ~9.8k in the PoolManager, mostly the first write to the output token's fee-growth slot and the Donate event. On top of that come the first call to the hook's address (2.6k) and one read of the pool's state slot (2.1k). The optimisations that brought every swap under 30k, with no change to the charge:

| Optimisation | Saving |
|---|---|
| Default parameters are immutables; a pool's own parameters stay in storage, flagged in its state slot | up to 3 cold storage reads |
| A flag marks held charges, so a collapse reads them only when there are some | 1 cold read per collapse |
| The state slot stores σ rather than σ²; default fixed windows use an immutable √T | 2 square roots per swap |
| Pool id hashed, and price and liquidity read, with direct `extsload` calls; `donate` encoded by hand | ~3k |
| `donate` is tried, and the charge is held only if it reverts with `NoLiquidityToReceiveFees`, instead of reading liquidity first. Any other failure, out-of-gas included, reverts the swap. | ~1.1k |
| No per-swap charge event: the PoolManager's Donate (sender = hook) already carries it, and avgK = charge / (cap × \|unspecified\|) from its Swap event. `ChargeHeld` is emitted only when a charge is held | ~2.6k |

### Test suite

| Suite | Tests | What it proves |
|---|---:|---|
| `PawtomMathTest` | 13 | The overview's reference vectors; `erf` symmetry and bounds; integral non-negativity, monotonicity and additivity. |
| `PawtomHookTest` | 34 | Charge vs. a plain pool (exact in and exact out); windows across blocks; σ updates and bounds under wash trading; adaptive window, including at the σ floor; parameter validation; Quoter equals settlement; donation to LPs; JIT sniping regression; gas. |
| `PawtomInvariantsTest` | 9 | Split-invariance (one block, across blocks in a window, large moves); 0 ≤ charge ≤ cap; never reverts; toward-μc trades pay the base fee. |
| `PawtomParityTest` | 2 | Swap-by-swap parity with the Python model, fixed and adaptive windows (≤ 1e-4). |
| `PawtomHistoryTest` | 1 | **2,190 days of real ETH/USDC** replayed through the hook; every output and charge matches the model (≤ 1e-6). |
| `PawtomLiveCasesTest` | 5 | The cases first proven live, with USDC at 6 decimals against WETH at 18: dust swaps in every direction and mode; the dead zone's edge and the ramp to exactly the cap; a round trip in one transaction (only the away leg is charged); splitting a move across windows (at least 20× cheaper); swaps across the whole tick range, where avgK equals the share of the path beyond μc. |
| `PawtomNativeEthTest` | 3 | A native-ETH pool, as on Unichain's real ETH/USDC: small trades uncharged; charges in ETH and in USDC donated in the same swap; the hook never holds ETH. |
| `PawtomSigmaSpikeTest` | 1 | PWT-13: a 3% push across a window boundary raises σ from 7.00 to 7.23 bps/min, and the attack costs over 20× what all arbitrageurs together save in the next 140 windows. |
| `PawtomConfigTest` | 5 | Every parameter set in `PawtomConfig` (defaults, adaptive, and the calibrated ETH, BTC and UNI sets) is accepted for its fee tier and swaps. |
| `PawtomTestTokenTest` | 6 | The platform's test tokens: owner minting and the daily faucet cooldown. |
| `PawtomFork…` | 4 | Real deployments on Unichain Sepolia and Unichain mainnet (skipped without an RPC URL). |
| Template `EasyPosmTest` | 6 | Position-manager helpers. |
| **Total** | **89** | 18 fuzz tests run 1,000 cases each in CI. |

| Coverage (`src/`) | Lines | Statements | Branches | Functions |
|---|---:|---:|---:|---:|
| `PawtomHook.sol` | 100% | 96.3% | 80.6% | 100% |
| `PawtomMath.sol` | 100% | 96.2% | 91.3% | 100% |
| **Total** | **100%** | **96.2%** | **84.8%** | **100%** |

## Prior art and what is new

Charging the trades that move a pool's price away from a recent reference, and paying that to LPs, is not a new idea. Here is how Pawtom relates to the designs closest to it.

| Design | What it does | How Pawtom differs |
|---|---|---|
| [Ekubo MEVCapture](https://docs.ekubo.org/concepts/extensions) (Ekubo, live) | An extra fee that grows **linearly** with how far a swap moves the tick from an anchor: the start of the block in v1, and a decaying per-pool anchor in v2.1. The fee is held in the pool and credited to LPs at the first interaction in a later block. | Pawtom's charge is **bounded and smooth**: zero inside a dead zone, then K = 1 − e^(−d²/2w²) with the width w set by measured volatility, and never above the cap. It is averaged over the swap's price path, so **splitting a move within a window does not change it** ([see the chart](#split-invariance)). It is donated to in-range LPs **in the same swap**: holding charges until later let a JIT position collect 99% of them in our tests (PWT-00). |
| [Uniswap StablePair](https://developers.uniswap.org/docs/protocols/uniswap-labs-hooks/stable-pair/concepts/block-price-caching) (Uniswap Labs, 2026) | For stablecoin pools: a fee on trades that **correct** the price toward a **fixed, configured** reference, decaying block by block like a Dutch auction. The pool price is cached once per block. | The reference is re-measured every window, so Pawtom works for **volatile pairs** such as ETH/USDC, where no fixed reference exists. It charges the trades that move the price **away**, not the ones that correct it. |
| [Directional fees](https://ethresear.ch/t/lvr-minimization-in-uniswap-v4/15900) (Nezlobin, 2023; Alexander & Fritz, 2024) | Raise the fee in the direction the price has moved within a block, through a dynamic LP fee. | Pawtom keeps a static LP fee and charges in `afterSwap`, from the swap's actual price path. The charge follows measured volatility and is capped, and it uses **time windows instead of blocks**: on 1–2 s L2 blocks a per-block reference lets an arbitrageur walk a large move over a few blocks (see [Design decisions](#design-decisions)). |
| [Arrakis Diamond](https://arrakis.finance/blog/diamond-a-uniswap-v4-hook-minimizing-lvr), Sorella Angstrom | Reduce LVR by changing who orders transactions and how: block builders commit to a price, or swaps settle in an auction. | Pawtom needs no builder, auction, sequencer, oracle or keeper. It is an ordinary v4 hook on ordinary concentrated liquidity. |
| [Volatility and oracle fee hooks](https://docs.uniswap.org/contracts/v4/guides/hooks/Volatility-fee-hook) | Raise every swap's fee when an oracle or a volatility estimate says the market is volatile. | Pawtom charges **only the part of a swap that moves the price away** from the last measurement, so small retail trades in a volatile market still pay just the base fee. |

For routers, indexers and LPs, [`INTEGRATING.md`](INTEGRATING.md) covers quoting, events and the routing-allowlist checklist.

**What is new in Pawtom**, taken together. [`MECHANISM.md`](MECHANISM.md) gives the exact formulas and links each property to the test that checks it.

1. **A bounded, volatility-scaled charge curve with a dead zone.** Small trades pay nothing extra by construction, and no trade pays more than the cap.
2. **A charge averaged over the swap's price path, so it is split-invariant within a window.** One swap or many smaller swaps through the same prices pay the same total.
3. **Time windows instead of blocks**, optionally adapted to volatility, so the reference cannot be walked block by block on fast L2s.
4. **Same-swap donation to in-range LPs.** No held charges for a JIT position to collect.
5. **Native v4 concentrated liquidity with a quote that equals settlement.** LPs use ordinary positions, and routers can price the pool with the standard quoter.

## Design decisions

The [product overview](https://claude.ai/artifact/JYpkXjFWkLcv5sHmU9KHsh) collapsed the state at the first swap of every block and held charges for donation at the next block. Testing changed both.

```mermaid
flowchart TB
    subgraph per_block["Per-block collapse (1–2 s L2 blocks)"]
        direction LR
        a1["block 1: +3.5 bps"] --> a2["block 2: +3.5 bps"] --> a3["… 10 blocks: +35 bps"]
        a3 --> a4["each step inside the<br/>4.5 bps dead zone:<br/><b>charge 0</b>"]
    end
    subgraph window["60 s collapse window"]
        direction LR
        b1["block 1: +3.5 bps"] --> b2["block 2: +3.5 bps"] --> b3["… 10 blocks: +35 bps"]
        b3 --> b4["all measured from one μc:<br/><b>full charge</b>"]
    end
    per_block ~~~ window
```

| Decision | Problem found | Fix |
|---|---|---|
| **No per-swap charge event** | A charge event repeated what the PoolManager already logs: its `Donate` (sender = hook) carries every donated charge, and its `Swap` event gives the amount the charge was taken from. It cost ~2.6k gas per charged swap. | Dropped it. Indexers read `Donate`, derive avgK = charge / (cap × \|unspecified\|), and use the hook's `ChargeHeld` for the rare charge it holds and `Collapse` once per window. |
| **Time window instead of every block** | On Base and Unichain (1–2 s blocks) an arbitrageur walks a 35 bps move in ~3.5 bps steps, one per block, each inside the dead zone, and pays nothing. | Collapse once per `T` seconds, shared across blocks. With `T` = 60 s the hook reproduces the backtest's one-minute measurement (parity ~1e-8). |
| **Immediate donation instead of holding charges** | With held charges, a JIT position of 99× the pool added after a charged trade, plus a dust swap to trigger the donation, collected **98.99%** of them in one risk-free transaction. | Donate each charge in the same swap to the LPs in range for it. A JIT LP must be in range during the charged trade and bear its price move; a regression test shows a sniper now collects **0%**. It also cut the gas overhead below 40k. |

## Parameters

Per pool, set by the hook owner before the pool is initialised (`setPoolParams`), otherwise the hook's defaults. All values except pips and seconds are 1e18 fixed point.

| Parameter | Meaning | ETH/USDC 5 bps class (default) |
|---|---|---|
| Pool LP fee `f₀` | Static fee of the pool itself | 450 pips (4.5 bps) |
| `capPips` (`c`) | Maximum collapse charge | 4000 (40 bps) |
| `kW` | Packet width multiplier | 1.0 |
| `kZ` | Dead zone = `kZ · f₀` | 1.0 |
| `sigma0` | Initial volatility per second | 0.0007/√60 (7 bps per minute) |
| `sigmaMin`, `sigmaMax` | Volatility clamp | `sigma0/3` … `3·sigma0` |
| `alpha` | EWMA weight per second | 0.005 per minute |
| `intervalMin`, `intervalMax` | Collapse window `T`, seconds | 60, 60 (fixed) |
| `kT` | Adaptive window `T = clamp((kT·z/σ)², min, max)` | 1.5 (unused while fixed) |

Other classes from the overview: USDC/USDT 1 bp (`f₀` = 0.9 bps, `c` = 3 bps, `kZ` = 0.5) is a small gain; the ETH/USDC 30 bps class is not recommended. Recalibrate `sigma0` for the pair you deploy.

**Choosing `T`.** A typical move within one window should exceed the dead zone, or an arbitrageur can follow the CEX price in steps that each stay inside it and pay nothing; for ETH that happens below about 25 s. In Milionis, Moallemi and Roughgarden's fee model the chance of an arbitrage trade reaches 50% at `T ≈ 2(γ/σ)²`, about 50 s for ETH, and the backtest measures every 60 s, so 30–120 s is the sensible range. The adaptive window keeps the move per window constant as volatility changes, but it hasn't been backtested, so the fixed 60 s window is the default.

### Calibrating other pairs

[`model/calibrate.py`](model/calibrate.py) derives a pool's parameters from any Binance pair's minute prices. It measures robust volatility (1.4826 × the median absolute minute return, so crash minutes do not set the everyday level), sets the dead zone from the fee tier, and prints a `PawtomHook.Params` literal. Calibrated sets for three pairs are in [`script/base/PawtomConfig.sol`](script/base/PawtomConfig.sol), and `PawtomConfigTest` checks the hook accepts each one:

| Pair (Nov 2025 – Oct 2026) | LP fee | Minute volatility | Minutes inside the dead zone | Days inside the σ band |
|---|---:|---:|---:|---:|
| ETH/USDC (`ethUsdc5bpsCalibrated`) | 4.5 bps | 4.74 bps | 62% | 96% |
| BTC/USDC (`btcUsdc5bps`) | 4.5 bps | 3.57 bps | 72% | 96% |
| UNI/USDC (`uniUsdc30bps`, cap 60 bps) | 27 bps | 8.49 bps | 95% | 97% |

The ETH/USDC defaults (`ethUsdc5bps`, σ0 = 7 bps a minute) come from the backtest's six years; the last twelve months were calmer. On a wide fee tier the dead zone covers almost every minute's move, so the charge falls only on large moves.

## Getting started

**Try it in one command.** Read-only, with no key and no gas:

```bash
python3 script/live/demo.py
```

It reads the live v6 pool on Unichain Sepolia (price, reference, volatility, dead zone and packet width) and quotes what WETH purchases of +1 to +100 bps would pay. `--live` also sends a short tour of real swaps (inside the dead zone, a charged move, and back toward the reference) and prints each with its checks and explorer link. That needs `DEPLOYER_PRIVATE_KEY` and test tokens, which anyone can claim with the tokens' `faucet()`. It needs Foundry's `cast` on the PATH.

Requires [Foundry](https://getfoundry.sh) (CI uses v1.9.0) and Python 3.

```bash
git clone --recurse-submodules https://github.com/Prakhar-30/Pawtom-Swap.git
cd Pawtom-Swap
forge build
forge test                       # unit, integration, invariant, parity and 6-year history tests
python3 model/pawtom_model.py    # reference vectors and parity sequences
```

| Task | Command |
|---|---|
| Fork tests | `UNICHAIN_SEPOLIA_RPC_URL=https://sepolia.unichain.org UNICHAIN_RPC_URL=https://mainnet.unichain.org forge test --match-path test/PawtomFork.t.sol -vv` |
| Coverage | `forge coverage --report summary --no-match-coverage "(test\|script)/"` |
| Download the 6-year data (~120 MB) | `python3 model/fetch_binance.py` |
| Rebuild the daily replay vectors | `python3 model/history.py` |
| Run the competition backtest | `python3 model/backtest.py --seeds 3 --retail 1 2 4 8 16` (standard library only, ~20 min on 4 cores) |
| Regenerate the figures | `pip install matplotlib numpy pillow && python3 model/figures.py` |

CI ([`.github/workflows/test.yml`](.github/workflows/test.yml)) runs on every push and pull request: `forge fmt --check`, `forge build --sizes`, `forge test` with 1,000 fuzz runs, and the model's reference vectors.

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
   AMOUNT_IN=1e18 deploy script/03_Swap.s.sol              # prints the output and any collapse charge
   ```

4. **Replay six years of ETH/USDC on chain and verify it.** About 2,190 transactions (~40 min at 1 s blocks, ~0.001 ETH of gas). The broadcaster must own the hook.

   ```bash
   deploy script/04_ReplayHistory.s.sol --slow
   python3 model/verify_replay.py --rpc "$RPC" broadcast/04_ReplayHistory.s.sol/1301/run-latest.json
   ```

   Use `REPLAY_FROM` / `REPLAY_TO` (with `REPLAY_TOKEN0`, `REPLAY_TOKEN1`, `SWAP_TEST` from the first run) to split it into chunks, then pass every run file to the verifier.

To rehearse first, fork Unichain Sepolia locally (`anvil --fork-url https://sepolia.unichain.org --block-time 1`), point `RPC` at it, and fund a fresh account with `cast rpc anvil_setBalance`.

## Security and limitations

- **Routing.** Hooks that return a swap delta need the Uniswap routing allowlist to receive routed flow. The hook is non-upgradeable, needs no hookData, and the Quoter equals settlement, as the allowlist requires.
- **Quotes on an idle pool.** The quoter equals settlement in the same block. Across blocks, a charged quote on a pool whose window has long closed drifts down by about 2e-6 of the output per minute, because the pending collapse folds the idle time into σ. Integrators should quote with a small slippage tolerance, never `amountOutMin = quote` (PWT-12).
- **Owner.** The owner can set a pool's parameters only before the pool is initialised; it has no power over live pools or funds.
- **Rounding.** Charges round up, in favour of LPs; the math library clamps the integral to `[0, path length]`, so approximation error can never make a charge negative or exceed the cap.
- **Cross-window splitting.** An arbitrageur can still spread a move over several windows; each window's dead zone is free. The window length bounds this.
- **Volatility manipulation.** A window's move counts at most 4σ, so one large push across a window boundary can raise σ² by at most about 7.5% (PWT-13). Wash trading to move σ pays fees and charges, and σ is clamped to `[sigmaMin, sigmaMax]`.
- **Real flow.** On three days of real Unichain ETH/USDC swaps, the default charge would fall about twice as heavily, per dollar, on swaps moving the pool away from the exchange price as on swaps moving it toward it (see [Real Unichain flow](#real-unichain-flow-who-would-pay)). The backtest's stylised flow does not show this.
- **Model results.** The backtest has no gas, idealised arbitrage, non-strategic pools, fixed 40× concentration and an assumed retail intensity. The next validation step is replaying real Uniswap ETH/USDC swaps with real ordering.
- **Review.** An internal security review (Slither plus a manual vulnerability checklist) is in [`audit/2026-11-internal-review.md`](audit/2026-11-internal-review.md): eight findings fixed, the rest acknowledged as by-design or bounded. It is **not a professional audit**.

## Repository layout

```
src/PawtomHook.sol                       the hook
src/libraries/PawtomMath.sol             erf, intK, awayInt (pure, 1e18 fixed point)
MECHANISM.md                             the formulas, and each property with the test that checks it
INTEGRATING.md                           for routers, indexers and LPs: quoting, events, allowlist checklist
test/                                    math, hook, invariants, parity, 6-year history, forks
script/00_DeployHook.s.sol               mine the hook address and deploy PawtomHook
script/01..03_*.s.sol                    create a pool, add liquidity, swap
script/04_ReplayHistory.s.sol            replay six years of daily ETH/USDC on a live pool
script/testing/01_DeployTestTokens.s.sol mintable test tokens for testnets
script/live/                             live swap harness, edge-case scenarios and the one-command demo
deployments/unichain-sepolia/            live addresses, swap results and logs
model/pawtom_model.py                    Python reference model and parity vectors
model/fetch_binance.py                   download six years of ETH/USDT minute data
model/history.py                         daily replay vectors with expected on-chain results
model/verify_replay.py                   check an on-chain replay against the model
model/backtest.py                        six-year competition backtest
model/real_swaps.py                      real Unichain swaps re-priced with Pawtom: who would pay
model/calibrate.py                       calibrate parameters for any pair from minute prices
model/figures.py                         README figures
assets/img/                              figures and animation (light and dark)
audit/2026-11-internal-review.md         internal security review
```

## References

- Milionis, Moallemi & Roughgarden, [*Automated Market Making and Arbitrage Profits in the Presence of Fees*](https://arxiv.org/abs/2305.14604)
- Milionis, Moallemi, Roughgarden & Zhang, *Automated Market Making and Loss-Versus-Rebalancing* (LVR)
- Campbell, Bergault, Milionis & Nutz (2025), optimal AMM fees with routed flow; Alexander & Fritz (2024), directional fees
- Baaquie, *Quantum Finance*; Zhang & Huang; Pedram; Orrell, *Quantum Economics and Finance*; Ahn et al. (2017); Gao & Chen (2017); Piotrowski & Sładkowski; Sarkissian (quantum price operator)
- Ekubo [MEVCapture extension](https://docs.ekubo.org/concepts/extensions); Uniswap Labs [StablePair hook](https://developers.uniswap.org/docs/protocols/uniswap-labs-hooks/stable-pair/concepts/block-price-caching); Arrakis [Diamond](https://arrakis.finance/blog/diamond-a-uniswap-v4-hook-minimizing-lvr); [LVR-minimization in Uniswap v4](https://ethresear.ch/t/lvr-minimization-in-uniswap-v4/15900)
- [Uniswap v4 hook template](https://github.com/uniswapfoundation/v4-template) · [Uniswap v4 docs](https://docs.uniswap.org/contracts/v4/overview)

## License

[MIT](LICENSE) © 2026 Prakhar Srivastava
