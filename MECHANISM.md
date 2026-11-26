# The Pawtom mechanism (v7: measured momentum)

This note states exactly what the hook computes and the properties that follow, each linked to the test that checks it. Notation follows [`src/PawtomHook.sol`](src/PawtomHook.sol) and [`src/libraries/PawtomMath.sol`](src/libraries/PawtomMath.sol); all quantities are 1e18 fixed point on chain. The design was chosen on real flow ([Why this design](#5-why-this-design)); the previous design (v6, a fixed 60 s reference) is described in the git history and the [internal review](audit/2026-11-internal-review.md).

## 1. Quantities

| Symbol | Meaning | In the hook |
|---|---|---|
| u | log-price, u = ln P = 2 ln(√P), P = token1 per token0 | `logPrice(sqrtPriceX96)` |
| u_b | log-price at the start of the current block | `State.uStart` |
| Δ | the measured move: the last active block's net log-price move | `State.delta` |
| t_Δ | start time of the block Δ was measured over | `State.prevTime` |
| g | how long a measurement counts, seconds | `gap` (60) |
| σ | per-second volatility, an EWMA of measured block moves | `sigma[id]` |
| f | the pool's static LP fee | `key.fee` |
| z = k_z · f | dead zone: smaller moves are not a measurement worth charging | `kZ` (0.111, so 0.5 bps at f = 4.5 bps) |
| w = k_w · σ | kernel width: the move that is "normal" in about a second | `kW` (1.1) |
| c | momentum cap, as a fraction of the swap's unspecified amount | `capPips` (2 bps) |
| φ, k_p, c_p | priority floor (wei per gas), priority price, priority cap | `priorityFloor` (0.1 gwei), `priorityK` (300,000), `priorityCapPips` (0.1%) |

## 2. Measurement: once per block

At the first swap of each block, before the swap runs, the hook takes the current price u. Prices move only through swaps, so u is where the last active block ended, and

```
Δ      = u − u_b                              # the last active block's net move
dt     = now − (that block's start time)      # at least 1 s, at most 7 days
sample = min(Δ² / dt, 16 σ²)                  # one block's move counts at most 4σ
keep   = (1 − α)^dt
σ²     ← clamp(keep · σ² + (1 − keep) · sample, σ_min², σ_max²)
u_b    ← u,   t_Δ ← that block's start time
```

A block counts as a measurement only if it **started with liquidity in range and the pool still has liquidity** when the next block begins. Otherwise Δ = 0 and σ is not updated: without liquidity, a dust swap can move the price anywhere (to MIN/MAX_TICK after a drain), and that move is not information (PWT-11, PWT-19). Every swap in a block faces the same measurement.

## 3. The momentum charge

A swap continues the measured move when it pushes the price the same way, `oneForZero` (price up) for Δ > 0 and `zeroForOne` (price down) for Δ < 0. It pays

```
x        = |Δ| − z
K(x)     = 1 − exp(−x² / 2w²)     for x > 0,   0 otherwise
momentum = ceil(c · K(x) · |unspecified amount|)
```

provided the measurement is fresh: `now ≤ t_Δ + g`. A swap against the move, a swap after a block whose move stayed inside the dead zone, and every swap once the measurement is more than g seconds old pay only the LP fee. The unspecified amount is the output of an exact-input swap and the input of an exact-output swap.

K is 0 at the edge of the dead zone, about 0.39 one width beyond it, and exactly 1 beyond about 9.2 widths. The kernel reads as the evidence that the last block's move was a trend rather than noise of width w.

**Worked example** (ETH/USDC defaults, σ ≈ 0.9 bps/s, so w ≈ 1 bp): after a block moved the price +1.5 bps, a swap that keeps pushing it up has x = 1.0 bp, K ≈ 0.39, and pays 0.8 bps on top of the 4.5 bps LP fee. After a +20 bps block it pays the full 2 bps. A swap selling into either move pays 4.5 bps.

## 4. The priority charge

Unichain's builder orders a block by priority fee, so a transaction that bids to be first reveals that being first is worth money to it. With b = tx.gasprice − block.basefee (0 if the gas price is at or below the base fee, as for L1 deposits):

```
eth      = k_p · max(0, b − φ)                                  # wei of ETH, clamped below 2^120
priority = min(eth in the unspecified currency at the pool price, c_p · |unspecified amount|)
```

It is charged once per pool and transaction (a transient flag), and only on pools with an ETH or WETH side (`ethCurrency` 0 or 1). Retail wallets and routers on Unichain bid around 0.005 gwei, well below φ; the Pawtom app bids 0.001 gwei.

Both charges are taken through `afterSwapReturnDelta` and donated to in-range LPs in the same swap, with one `Charged(id, inCurrency0, momentum, priority)` event. Only if the swap left no liquidity in range is the total held as ERC-6909 claims, and then donated at the next measurement with liquidity.

## 5. Why this design

The previous design charged moves away from the price at the first swap of a 60 s window. Judged on 30,562 real Unichain ETH/USDC swaps, each labelled by its profit against Binance's one-second ETH/USDC price ([`model/flow_eval.py`](model/flow_eval.py)), it charged uninformed flow more per dollar than informed flow, and it priced out about a fifth of arbitrage (leaving prices stale). Every oracle-free family that was tried was measured the same way; only charging the continuation of the last block's move had the right sign at every horizon. The priority signal finds 43% of informed profit in 1% of volume.

| On real flow (10 s markout) | v6 | **v7** |
|---|---:|---:|
| Charge on informed flow, bps of its volume | 4.87 | **1.36** |
| Charge on uninformed flow | 7.28 | **1.09** |
| Informed ÷ uninformed | 0.67 | **1.25** |
| Informed profit recovered for LPs | 5.4% | **13.2%** |
| Arbitrage priced out (stale prices) | 21.7% | **11.9%** |

The same holds at 0 s and 60 s horizons and in each half of the sample. The ceiling is low: from inside a pool, informed and uninformed flow look alike (the best combination of on-chain signals separates them with an out-of-sample AUC of 0.57 by dollar volume).

## 6. Properties and the tests that check them

| # | Property | Why it holds | Checked by |
|---|---|---|---|
| 1 | **Bounded**: momentum ≤ c · \|unspecified\| (rounded up by at most 1 wei), priority ≤ c_p · \|unspecified\| | 0 ≤ K ≤ 1; the priority charge is capped; `_validate` keeps c + c_p + f < 100% | `test_chargeBoundedByCap`, `test_priority_capped`, `testFuzz_randomSequence` |
| 2 | **Exact**: a continuing swap pays ceil(c · K · \|unspecified\|), and nothing else differs from a plain pool | the charge is the only delta the hook returns | `test_continuationIsCharged_exactly`, `test_exactOut_chargeIncreasesInput`, `testFuzz_randomSequence` |
| 3 | **Against the move is free**, and so is the first move after a quiet block | only the direction of Δ is charged | `test_swapAgainstTheMoveIsFree`, `test_firstMoveIsNotCharged`, `testFuzz_randomSequence` |
| 4 | **Dead zone and kernel**: no charge for \|Δ\| ≤ z, then rising with \|Δ\| to the cap | K is 0 at x ≤ 0, increasing, saturating | `test_kernelRampFromDeadZone`, `test_kernel_knownValues`, `testFuzz_kernel_boundedAndMonotone`, `testFuzz_kernel_decreasingInWidth` |
| 5 | **Split-invariant within a block**: one swap or many swaps in a block pay the same rate | every swap in a block faces one measurement | `test_sameBlockSwapsShareOneMeasurement_splitInvariant` |
| 6 | **Walking a move across blocks pays at every step** | each block's move is the next block's measurement | `test_walkingAMoveAcrossBlocksIsChargedEachStep` |
| 7 | **Never stale**: an idle pool goes back to the LP fee alone | a measurement counts for g seconds | `test_idlePoolGoesBackToTheBaseFee`, `test_momentumRatesViewMatchesSettlement` |
| 8 | **No measurement from an unbacked price** | a block counts only if it started and ended with liquidity in range | `test_rescueAfterDrainIsNotCharged`, `test_chargeHeldOnlyWhenNoInRangeLiquidity_thenDonated` |
| 9 | **σ bounded, and one block cannot spike it** | clamp to [σ_min, σ_max] and the 16σ² sample cap | `test_sigmaSpike_onePushIsBounded`, `testFuzz_sigmaStaysWithinBounds` |
| 10 | **Priority charge**: zero at or below the floor or the base fee, exact above it, once per pool and transaction, off without an ETH side | k_p · (b − φ), transient flag | `test_priority_belowFloorIsFree`, `test_priority_chargedAboveFloor_ethOutput`, `test_priority_chargedAboveFloor_convertedAtPoolPrice`, `test_priority_gasPriceBelowBaseFeeIsNotABid`, `test_priority_oncePerTransaction`, `test_priority_offWithoutAnEthSide` |
| 11 | **Charges reach LPs who bore the trade** | same-swap donation to in-range liquidity | `test_chargeDonatedToInRangeLPsImmediately`, `test_jitAfterChargeCannotSnipeIt`, `test_donateFailureOtherThanNoLiquidityRevertsTheSwap` |
| 12 | **Quote equals settlement** in the same block, for transactions at or below the priority floor; `momentumRates()` previews the rate | the charge depends only on state the quoter simulates | `test_quoteEqualsSettlement`, `test_momentumRatesViewMatchesSettlement`, `test_fork_continuationChargedQuotedAndAgainstFree` |
| 13 | **Matches the reference model** | `model/pawtom_model.py` (`PawtomV7`) implements the same state machine in floating point | `test_parityWithPythonModel_v7` (output ≤ 1e-8, charge ≤ 1e-6) |
| 14 | **Never reverts** on valid swaps | the kernel never reverts; ETH amounts are clamped; Δ is clamped to int64 | `testFuzz_randomSequence`, `testFuzz_ethTo_neverOverflowsBelowClamp`, `testFuzz_kernel_boundedAndMonotone` |

## 7. Numerical method

K uses solady's `expWad`. To stay exact and overflow-free for any input, `kernel` saturates at x ≥ 10w, then computes r = x/w (< 10, 1e18) and e = r²/2 (< 50e18), and returns 1 − e^(−e), exactly 1 once e ≥ 42. The ETH-to-token conversion uses the post-swap √P in two `mulDiv` steps, rounding in the trader's favour, on an ETH amount clamped below 2^120 so no product can overflow at any valid price.
