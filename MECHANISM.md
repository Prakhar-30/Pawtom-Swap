# The Pawtom mechanism

This note states exactly what the hook computes and the properties that follow, each linked to the test that checks it on the deployed code. Notation follows [`src/PawtomHook.sol`](src/PawtomHook.sol) and [`src/libraries/PawtomMath.sol`](src/libraries/PawtomMath.sol); all quantities are 1e18 fixed point on chain.

## 1. Quantities

| Symbol | Meaning | In the hook |
|---|---|---|
| u | log-price, u = ln P = 2 ln(√P), P = token1 per token0 | `logPrice(sqrtPriceX96)` |
| μc | reference log-price: the price at the last collapse | `State.muC` |
| T | collapse window, seconds (fixed, or adaptive in [T_min, T_max]) | `State.interval` |
| σ | per-second volatility, an EWMA of observed window moves | `State.sigma` |
| f | the pool's static LP fee | `key.fee` |
| z = k_z · f | dead zone: moves within z of μc are never charged | `_deadZone` |
| w = k_w · σ · √T | packet width: the move that is "normal" within one window | `_widths` |
| c | cap on the charge, as a fraction of the swap's unspecified amount | `capPips` |

## 2. Collapse: re-measuring the reference

At the first swap of a new window, and only if the pool has liquidity in range, the hook collapses the measurement. With u the price before that swap, d = u − μc and dt the seconds since the last collapse (capped at 7 days):

```
sample = min(d² / dt, 16 σ²)          # one window's move counts at most 4σ (PWT-13)
keep   = (1 − α)^dt                   # α: EWMA weight per second
σ²     ← clamp(keep · σ² + (1 − keep) · sample, σ_min², σ_max²)
μc     ← u
T      ← T_min if T_min = T_max, else clamp((k_T · z / σ)², T_min, T_max)
```

Without liquidity in range, the price is not a reference (a dust swap can move it anywhere), so nothing changes until a swap starts with liquidity in range (PWT-11).

## 3. The charge

Let x = |u − μc| − z be the distance beyond the dead zone. The kernel is

```
K(x) = 1 − exp(−x² / 2w²)    for x > 0,     K = 0 otherwise.
```

K is 0 at the edge of the dead zone, about 0.39 one packet width beyond it, and tends to 1 far away. It reads as the evidence that a move is information rather than noise of width w.

A swap moves the price from u₀ to u₁. Only the part of that path moving **away** from μc, beyond the dead zone, counts. Its kernel integral has a closed form through the error function,

```
∫ₐᵇ K(x) dx = (b − a) − w·√(π/2) · (erf(b / (w√2)) − erf(a / (w√2))),
```

and the hook averages it over the whole path:

```
avgK   = ∫_away K dx / |u₁ − u₀|                    # 0 ≤ avgK ≤ 1
charge = ceil(c · avgK · |unspecified amount|)
```

The unspecified amount is the output of an exact-input swap and the input of an exact-output swap. The charge is taken in that currency through `afterSwapReturnDelta` and donated to in-range LPs in the same swap. Only if the swap left no liquidity in range is it held, and it is then donated at the next collapse.

**Worked example** (ETH/USDC defaults, f = 4.5 bps, z = 4.5 bps, w ≈ 7 bps, c = 40 bps): a swap from μc to +35.5 bps has avgK ≈ 0.63, so it pays about 25 bps on top of the 4.5 bps LP fee. A 1 bp retail trade stays inside the dead zone and pays only the LP fee.

## 4. Properties and the tests that check them

| # | Property | Why it holds | Checked by |
|---|---|---|---|
| 1 | **Bounded**: 0 ≤ charge ≤ c · \|unspecified\| (rounded up by at most 1 wei) | 0 ≤ K ≤ 1, so 0 ≤ avgK ≤ 1; the integral is clamped to [0, path length] | `testFuzz_boundsExactIn`, `testFuzz_boundsExactOut`, `test_chargeBoundedByCap`, `testFuzz_intK_nonNegativeAndBounded`, `testFuzz_awayInt_neverExceedsPath` |
| 2 | **Dead zone**: a swap that stays within z of μc pays only the LP fee | K = 0 for x ≤ 0 | `testFuzz_tinyTradesPayNoCharge`, `test_smallRetailTradePaysOnlyBaseFee`, `testFuzz_awayInt_insideDeadZoneIsZero` |
| 3 | **Toward μc is free**; a swap through μc pays only for the far side | only the away part of the path is integrated | `testFuzz_towardMuPaysBaseFee`, `test_tradeBackTowardMuPaysOnlyBaseFee`, `testFuzz_awayInt_towardMuIsZero`, `test_crossingMuChargesOnlyTheFarSide` |
| 4 | **Split-invariant within a window**: one swap or many swaps through the same prices pay the same total | the away integral is additive over consecutive path pieces, and μc and w are fixed within a window | `testFuzz_awayInt_additive`, `testFuzz_splitInvariance`, `testFuzz_splitInvarianceAcrossBlocksInWindow`, `testFuzz_splitInvarianceLargeMoves`; compared with an anchor surcharge in [`model/split_invariance.py`](model/split_invariance.py) |
| 5 | **Monotone and saturating**: further moves pay a larger share, up to exactly the cap | K is increasing in x and tends to 1 | `testFuzz_intK_monotoneInB`, `test_intK_farTailIsLinear`, `test_decimals_rampFromDeadZoneToCap` |
| 6 | **Symmetric**: up and down moves of the same size pay the same | K depends on \|u − μc\| | `testFuzz_awayInt_mirrorSymmetric`, `test_zeroForOneDirectionAlsoCharged` |
| 7 | **Charges reach LPs who bore the trade** | same-swap donation to in-range liquidity | `test_chargeDonatedToInRangeLPsImmediately`, `test_jitAfterChargeCannotSnipeIt`, `test_jitInRangeDuringTradeGetsOnlyProRataShare` |
| 8 | **Held only without liquidity in range**, never because `donate` failed for another reason | holds only on `NoLiquidityToReceiveFees` (PWT-14) | `test_chargeHeldOnlyWhenNoInRangeLiquidity`, `test_donateFailureOtherThanNoLiquidityRevertsTheSwap` |
| 9 | **σ bounded, and one window cannot spike it** | clamp to [σ_min, σ_max] and the 16σ² sample cap | `testFuzz_sigmaStaysWithinBoundsUnderWashTrading`, `test_sigmaUpdatesFromWindowMove`, `test_sigmaSpike_onePushCannotInflateSigma` |
| 10 | **No collapse at an unbacked price** | collapse requires in-range liquidity (PWT-11) | `test_noCollapseWithoutInRangeLiquidity_rescueSwapNotCharged` |
| 11 | **Quote equals settlement**, so routers can price the pool | the charge depends only on state the quoter simulates | `test_quoteEqualsSettlement_exactIn`, `test_quoteEqualsSettlement_exactOut` |
| 12 | **Never reverts** on valid swaps | bounded fixed-point ranges (\|u\| < 2^79, σ² ≤ 1e18, T ≤ 1 day) | `testFuzz_randomSequenceNeverReverts`, `test_extremeRange_toBothEndsAndBack` |
| 13 | **Matches the reference model** | the Python model implements the same formulas in floating point | `test_parityWithPythonModel_fixedWindow`, `test_parityWithPythonModel_adaptiveWindow` (≤ 1e-4), `test_replaySixYearsOfDailyEthUsdc` (≤ 1e-6 over 2,190 steps) |

## 5. Numerical method

erf uses Abramowitz & Stegun 7.1.26 (absolute error < 1.5e-7), is odd-symmetric with erf(0) = 0 exactly, and saturates at |x| ≥ 10 (`test_erf_knownValues`, `testFuzz_erf_oddSymmetry`, `testFuzz_erf_bounded`, `test_referenceVectors`). The approximation error can never make a charge negative or larger than the cap, because the integral is clamped to [0, b − a] (property 1).
