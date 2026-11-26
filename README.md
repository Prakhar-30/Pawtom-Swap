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
- **Priority** (up to 0.1%): a transaction that bids more than 0.1 gwei of priority fee to be first in the block pays in proportion to its bid. Retail wallets and routers on Unichain bid around 0.005 gwei and never pay it.

Both are donated to the LPs in range, in the same swap. A measurement counts for 60 seconds, so an idle pool always goes back to the LP fee alone: the hook never holds a stale price.

**At a glance**

- **Mechanism:** once per block, the hook measures the last active block's price move and updates its volatility estimate. A swap continuing that move pays `cap × K`, with K = 1 − exp(−x²/2w²) rising from a dead zone at the pace of measured volatility. See [How it works](#how-it-works) and [`MECHANISM.md`](MECHANISM.md).
- **Judged on real flow:** 30,562 real Unichain ETH/USDC swaps, each labelled by its profit against Binance's one-second price. Pawtom v7 charges informed flow **1.25×** what it charges uninformed flow per dollar (the previous design charged it 0.67×), recovers **13.2%** of informed profit for LPs, charges ordinary swaps about **1 bp**, and prices out 11.9% of arbitrage, against 81% for a flat 10 bps fee. See [Evidence](#evidence).
- **Live and verified:** deployed and verified on Unichain Sepolia, indexed, and wired into the app. The quote equals settlement, an uncharged swap costs 12.4k gas on top of a plain v4 swap, and 72 tests cover every branch a swap can reach.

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
- [History: v1 to v6](#history-v1-to-v6)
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
| **Priority** | A transaction bidding b = tx.gasprice − basefee above φ = 0.1 gwei pays `k_p · (b − φ)` wei of ETH, converted at the pool price, capped at 0.1%, once per pool and transaction. |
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
    Hook->>Hook: priority = min(k_p · (tip − φ) at the pool price, c_p · |unspecified|), once per tx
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
        Hook["PawtomHook v7<br/>afterInitialize · beforeSwap · afterSwap<br/>afterSwapReturnDelta"]
        Math["PawtomMath<br/>kernel · ethTo"]
        PM <--> Hook
        Hook --> Math
    end
    subgraph offchain["Evidence"]
        Flow["30,562 real Unichain swaps<br/>+ Binance 1 s prices"]
        Judge["model/flow_eval.py<br/>markout judge"]
        Model["model/pawtom_model.py<br/>PawtomV7 reference"]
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
| [`src/libraries/PawtomMath.sol`](src/libraries/PawtomMath.sol) | Pure 1e18 fixed-point maths: the kernel `1 − exp(−x²/2w²)` (solady `expWad`) and the ETH-to-token conversion. |

## Evidence

### How designs were judged

A charge is only useful if it lands on the right trades. [`model/flow_eval.py`](model/flow_eval.py) takes every swap of the live Uniswap v4 ETH/USDC pool on Unichain mainnet over three days (Nov 15–18, 2026: 30,562 swaps, $2.82M) with each transaction's priority fee ([`model/fetch_tx_meta.py`](model/fetch_tx_meta.py)), and labels each swap **informed** or **uninformed** by its markout: its profit against Binance's one-second ETH/USDC close 0, 10 or 60 seconds later. Then it re-prices the same flow under each mechanism and asks:

- **Informed ÷ uninformed**: charge per dollar on informed flow over the charge per dollar on uninformed flow. Above 1 means the charge falls on the right side.
- **Recovered**: the share of informed profit the charge moves to LPs.
- **Priced out**: the share of informed profit the charge would exceed, so that trade would not happen. Those are arbitrages that keep the price fresh, so a high number means a stale pool.

### Results

At a 10 s markout (the other horizons below):

| On real flow | Flat 10 bps | Pawtom v6 | v7 momentum only | **Pawtom v7** |
|---|---:|---:|---:|---:|
| Charge on informed flow, bps of its volume | 10.00 | 4.87 | 1.12 | **1.36** |
| Charge on uninformed flow | 10.00 | 7.28 | 0.95 | **1.09** |
| **Informed ÷ uninformed** | 1.00 | 0.67 | 1.18 | **1.25** |
| Informed profit recovered for LPs | 22.1% | 5.4% | 11.0% | **13.2%** |
| Arbitrage priced out (stale prices) | 81.3% | 21.7% | 11.2% | **11.9%** |
| Charge on swaps under $1,000 | 10.00 | 5.53 | 1.08 | **1.16** |

| Horizon | Informed ÷ uninformed (v6 → **v7**) | Recovered | Priced out |
|---|---:|---:|---:|
| 0 s | 0.75 → **1.31** | 3.8% → **17.1%** | 25.5% → **13.6%** |
| 10 s | 0.67 → **1.25** | 5.4% → **13.2%** | 21.7% → **11.9%** |
| 60 s | 0.69 → **1.20** | 8.1% → **8.9%** | 17.2% → **8.1%** |

The result holds in each half of the sample.

**Reading it.** The previous design (v6) charged moves away from a 60 s reference. On real flow that reference sits at fair value, because the live pool is arbitraged every second, so v6 charged the noise trades that push the price off it and let the arbitrage that brings it back go free: uninformed flow paid more per dollar than informed flow. v7 reverses the sign at every horizon, charges ordinary swaps about a fifth as much, and halves the arbitrage it prices out. The priority charge adds most of the gain in recovery: swaps bidding at least 0.1 gwei are about 1% of volume but carry 43% of informed profit.

**The ceiling, honestly.** From inside a pool, informed and uninformed flow look alike. The best combination of on-chain signals we found separates them with an out-of-sample AUC of 0.57 by dollar volume, against 0.5 for a coin toss. No oracle-free charge recovers most of LVR; Pawtom recovers what the evidence supports, keeps arbitrage flowing so the price stays fresh, and leaves retail almost untouched.

### Live on Unichain Sepolia

[`PawtomHook v7`](https://unichain-sepolia.blockscout.com/address/0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4), verified on Blockscout, on the platform's test USDC (6 decimals) and WETH (18 decimals), each with a daily faucet. Four live swaps check each path ([log](deployments/unichain-sepolia/logs/v7/live_checks.txt)):

| Swap | Result |
|---|---|
| A: the first swap, 3,000 USDC in | no charge: nothing measured yet |
| B: continues A's −20.8 bps block | momentum 3.317e13 WETH, exactly 2 bps (the cap) |
| C: against the next measured move | free |
| D: 2 gwei tip | priority 5.7e14 WETH, exactly k_p × (2 − 0.1) gwei |

The Supabase indexer reads the pool's `Measured` and `Charged` events, and the app quotes from the hook's `momentumRates()` view and bids a 0.001 gwei tip. Every deployment, v1 to v7, is listed in [deployments/unichain-sepolia](deployments/unichain-sepolia/README.md).

### On Unichain forks

| Fork | Check | Result |
|---|---|---|
| Unichain mainnet, ETH/USDC at the live 5 bps pool's price and in-range liquidity | a swap continuing a measured ~3 bps move | charged, at most 2 bps, and the charge is the only difference from a plain pool |
| | the same swap against the move | LP fee only |
| Unichain Sepolia, canonical v4 deployment | Quoter vs. settlement | equal |
| | gas overhead | as below |

### Gas

Overhead against a plain v4 swap, with cold storage as on a real chain (`isolate = true`); the same on a fork of the live deployment.

| Swap | Extra gas |
|---|---:|
| Uncharged (against the move, quiet block, or stale measurement): most retail flow | **12.4k** |
| Charged (momentum or priority, donated in the same swap) | **29.1k** |
| First swap of a block (measures, then swaps) | **43.7k** |

A charged swap's floor is the donation: `donate` costs about 9.8k in the PoolManager. The measurement is paid once per block, by whoever trades first.

### Test suite

| Suite | Tests | What it proves |
|---|---:|---|
| `PawtomHookTest` | 46 | Momentum exact against a plain pool (exact in and out); against the move and after a quiet block free; dead zone and kernel ramp; split-invariance within a block; walking a move across blocks pays every step; idle pool back to the LP fee; no measurement from an unbacked block; σ bounds and spike cap; priority below and above the floor, below the base fee, once per transaction, off without an ETH side, at its clamp; donation, held charges and burns in both currencies; JIT sniping; quote equals settlement; `momentumRates()` matches settlement; parameter validation and freezing; gas. |
| `PawtomMathTest` | 6 | Kernel known values; bounded, monotone and decreasing in width (fuzzed); the ETH conversion never overflows below its clamp. |
| `PawtomInvariantsTest` | 1 | Random sequences of swaps, blocks and gaps: the charge stays within its caps and valid swaps never revert. |
| `PawtomParityTest` | 1 | Swap-by-swap parity with the Python `PawtomV7` model (output ≤ 1e-8, charge ≤ 1e-6). |
| `PawtomConfigTest` | 4 | Every parameter set in `PawtomConfig` is accepted for its fee tier and swaps. |
| `PawtomTestTokenTest` | 6 | The platform's test tokens: owner minting and the daily faucet. |
| `PawtomFork…` | 2 | The live Sepolia deployment and a Unichain mainnet ETH/USDC fork (skipped without an RPC URL). |
| Template `EasyPosmTest` | 6 | Position-manager helpers. |
| **Total** | **72** | Fuzz tests run 1,000 cases each in CI. |

| Coverage (`src/`, `forge coverage --ir-minimum`) | Lines | Statements | Branches | Functions |
|---|---:|---:|---:|---:|
| `PawtomHook.sol` | 86.0% | 89.6% | 84.5% | 100% |
| `PawtomMath.sol` | 100% | 100% | 100% | 100% |

`--ir-minimum` maps some lines of the optimised build imprecisely, so line coverage reads lower than the branch coverage the tests reach.

## Prior art and what is new

Charging trades by direction is not new, and v7 sits in that family. Here is how it relates to the closest designs.

| Design | What it does | How Pawtom differs |
|---|---|---|
| [Directional fees](https://ethresear.ch/t/lvr-minimization-in-uniswap-v4/15900) (Nezlobin, 2023; Alexander & Fritz, 2024) | Raise the fee in the direction the price moved within the block, through a dynamic LP fee. | The closest idea. Pawtom measures the **last active block** once, at the next block's first swap, and charges its continuation through a **bounded kernel scaled by measured volatility**, with a dead zone, a 60 s expiry and a cap. It keeps a static LP fee and donates the charge in the same swap. It adds a second, independent signal: the priority fee. |
| [Uniswap Labs VolatilePair](https://blog.uniswap.org/volatilepair-hook-pricing-both-sides-of-the-trade) (live on Ethereum mainnet ETH/USDC since Oct 2026) | Separate buy and sell fees, recalculated from recent price moves: after the price rises, buying costs more and selling less. Its formula and parameters are not published. | The same family. Pawtom's rule is public, tested and judged on real flow: a once-per-block measurement from backed blocks, a volatility-scaled kernel with a dead zone, a 60 s expiry, a 2 bps cap, and the priority signal. |
| [Ekubo MEVCapture](https://docs.ekubo.org/concepts/extensions) | An extra fee growing linearly with how far a swap moves the tick from an anchor. | Pawtom does not charge by how far a swap moves the price: on real flow that charges the noise trades more than the arbitrage. |
| Priority-fee taxes ([Paradigm, 2024](https://www.paradigm.xyz/writing/priority-is-all-you-need)) | Tax a transaction in proportion to its priority fee, on chains whose builder orders by priority. | Pawtom applies the idea per pool and per transaction, with a floor above what retail bids, a cap, and conversion at the pool's own price. |
| [Arrakis Diamond](https://arrakis.finance/blog/diamond-a-uniswap-v4-hook-minimizing-lvr), Sorella Angstrom | Change who orders transactions: builder commitments or auctions. | Pawtom needs no builder, auction, sequencer, oracle or keeper. |

**What is new in Pawtom**, taken together. [`MECHANISM.md`](MECHANISM.md) gives the exact formulas and links each property to the test that checks it.

1. **Chosen on real flow, by markout.** Every candidate was judged on 30,562 real swaps against a one-second exchange price before it was built; the design that shipped is the one with the right sign at every horizon.
2. **Momentum through a volatility-scaled kernel with a dead zone and a cap**, measured once per block from backed blocks only, so a drained range or a dust swap cannot fake a move.
3. **Never stale.** A measurement expires after 60 s; an idle pool charges nothing.
4. **Two independent signals, one settlement**: momentum and priority, donated to in-range LPs in the same swap.
5. **Native v4 concentrated liquidity with a quote that equals settlement**, and a `momentumRates()` view for display.

For routers, indexers and LPs, [`INTEGRATING.md`](INTEGRATING.md) covers quoting, priority fees, events and the routing-allowlist checklist.

## Design decisions

| Decision | Problem found | Fix |
|---|---|---|
| **Charge the continuation of the last block, not the distance from a reference** | v6's 60 s reference charged uninformed flow 1.5× what it charged informed flow on real swaps, and priced out a fifth of arbitrage. | Measure the last active block's move and charge only swaps that continue it. Informed ÷ uninformed: 0.67 → 1.25. |
| **Measure once per block, at the next block's first swap** | Measuring at every swap lets a trader shape the measurement inside the block. | Every swap in a block faces one measurement, so splitting inside a block saves nothing (`test_sameBlockSwapsShareOneMeasurement_splitInvariant`). Walking a move across blocks pays at every step. |
| **Only backed blocks count** | After a range is drained, a dust swap can move the price to MIN or MAX tick. Review found the first version still measured a block that *began* unbacked. | A block counts only if it started with liquidity in range and still has it (`UNBACKED` flag). |
| **A 60 s expiry** | Any reference that outlives the market charges on stale information. | A measurement older than `gap` charges nothing. |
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
| `priorityK` | Wei of ETH per wei of tip above the floor, per gas unit | 300,000 |
| `priorityCapPips` | Priority cap | 1000 (0.1%) |
| `ethCurrency` | Which side is ETH or WETH (0, 1, or 2 for none: priority off) | 1 (WETH is currency1) |

`_validate` requires cap + priority cap + fee < 100% and 1 s ≤ gap ≤ 1 day. [`model/calibrate.py`](model/calibrate.py) derives σ parameters for any Binance pair; [`script/base/PawtomConfig.sol`](script/base/PawtomConfig.sol) has sets for ETH/USDC, BTC/USDC and UNI/USDC, and `PawtomConfigTest` checks the hook accepts each.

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

2. **Deploy the hook.** It is owned by the deployer unless `HOOK_OWNER` is set; the owner can only configure pools before they are initialised. `ETH_CURRENCY` sets which side of the default pools is ETH or WETH: 0, 1 (default) or 2 for none.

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
- **Priority fees and quotes.** An `eth_call` quote runs at gas price 0, so it never includes the priority charge. A transaction sent with a tip above 0.1 gwei, by an ERC-4337 bundler or a wallet with a high default, can pay up to 0.1% more than quoted (PWT-16). Routers should bid ≤ 0.1 gwei.
- **Across blocks.** A swap that lands in a later block than its quote faces that block's measurement: up to 2 bps more, or less. Quote with slippage, never `amountOutMin = quote`.
- **Owner.** The owner can set a pool's parameters only before the pool is initialised; it has no power over live pools or funds.
- **Rounding.** Charges round up, in favour of LPs; the kernel saturates exactly at 1 and never reverts, ETH amounts are clamped below 2^120, and Δ is clamped to int64.
- **Volatility manipulation.** One block's move counts at most 4σ and σ is clamped to `[sigmaMin, sigmaMax]`; pushing σ costs fees and charges.
- **Signal strength.** On-chain signals separate informed from uninformed flow only weakly (AUC 0.57). Pawtom recovers 9–17% of informed profit depending on the horizon, not most of LVR. The evaluation re-prices observed flow as given; a charged pool would see somewhat different flow.
- **Review.** An internal security review (Slither plus a manual checklist, findings PWT-00 to PWT-24) is in [`audit/2026-11-internal-review.md`](audit/2026-11-internal-review.md). It is **not a professional audit**. Testnet only.

## History: v1 to v6

Earlier versions charged a swap by how far it moved the price from a reference re-measured every 60 s, through an error-function integral averaged over the swap's path. That design was split-invariant, capped and gas-optimised, passed a six-year minute-data backtest (8–10% less LP loss than a standard 5 bps pool) and a 2,190-day replay on chain, matched to the model at 100.000000%. Judged on real Unichain flow by markout, it charged the wrong side, which is why v7 replaced it. Its code, tests, figures and replay scripts are in the git history before `pawtom-v7`; its deployments and logs remain in [deployments/unichain-sepolia](deployments/unichain-sepolia/README.md), and its review in the [internal review](audit/2026-11-internal-review.md).

## Repository layout

```
src/PawtomHook.sol                       the hook (v7)
src/libraries/PawtomMath.sol             kernel and ETH conversion (pure, 1e18 fixed point)
MECHANISM.md                             the formulas, and each property with the test that checks it
INTEGRATING.md                           for routers, indexers and LPs
test/                                    hook, math, invariants, parity, config, forks
script/00_DeployHook.s.sol               mine the hook address and deploy PawtomHook
script/01..03_*.s.sol                    create a pool, add liquidity, swap
script/base/PawtomConfig.sol             parameter sets per pair
script/testing/01_DeployTestTokens.s.sol mintable test tokens for testnets
deployments/unichain-sepolia/            live addresses, broadcasts and logs, v1 to v7
model/pawtom_model.py                    Python reference model (PawtomV7) and parity vectors
model/flow_eval.py                       judge charge mechanisms on real flow by markout
model/fetch_tx_meta.py                   priority fees of the real swaps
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
