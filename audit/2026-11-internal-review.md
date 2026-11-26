# Pawtom Hook — internal security review (November 2026)

**Scope:** `src/PawtomHook.sol`, `src/libraries/PawtomMath.sol`
**Method:** manual review against the *smart-contract-vulnerabilities* playbook (reentrancy, arithmetic, access control, delegatecall, randomness, signatures, CREATE2, MEV, DoS), and the *analyzing-ethereum-smart-contract-vulnerabilities* workflow: Slither static analysis, triage, report.
**Status:** every finding below is fixed or acknowledged. This is an internal review, **not a professional audit**.

## Tools

| Tool | Result |
|---|---|
| Slither 0.11.6 | Run before and after the fixes. All remaining detections are triaged below as by-design or false positives. |
| Slither 0.11.6, on the gas-optimised hook (v6) | 47 results from 7 detectors, all triaged in [Review of the gas-optimised hook](#review-of-the-gas-optimised-hook-v6): no new finding. |
| Aderyn | Not run: no Linux binary could be obtained in this environment (it is not on npm, PyPI or crates.io, and its release assets could not be resolved). |
| Mythril | Not run: it fails to build on Python 3.13 (`pyethash`). Path exploration is instead covered by Foundry fuzzing: 18 fuzz tests at 1,000 runs each, invariants, a 2,190-step replay of real ETH/USDC history checked against an independent model, and fork tests on Unichain Sepolia and mainnet. |

## Findings

| ID | Severity | SWC | Title | Status |
|---|---|---|---|---|
| PWT-01 | Low | SWC-113 (DoS) | A tiny `sigmaMin` bricks adaptive-window pools | Fixed |
| PWT-02 | Low | — | Constructor accepts a zero `owner` | Fixed |
| PWT-03 | Informational | SWC-107 | State written after PoolManager calls | Fixed |
| PWT-04 | Informational | SWC-123 | Validation checks that can never fail | Fixed |
| PWT-05 | Informational | SWC-101 (precision) | Divide-before-multiply rounding | Fixed |
| PWT-06 | Informational | SWC-114 | Pool initialisation can front-run `setPoolParams` | Acknowledged |
| PWT-07 | Informational | SWC-116 | Collapse windows depend on `block.timestamp` | Acknowledged |
| PWT-08 | Informational | — | JIT liquidity shares a charge it was in range for | Acknowledged (by design) |
| PWT-09 | Informational | — | Volatility estimate can be nudged by wash trading | Acknowledged |
| PWT-10 | Informational | — | Charges held while no liquidity is in range can be captured by a JIT position | Acknowledged |
| PWT-11 | Low | — | A collapse with no in-range liquidity charges the swap that restores the price | Fixed |
| PWT-12 | Informational | — | Quotes for charged swaps drift on an idle pool | Acknowledged (documented) |
| PWT-13 | Low | — | One large move across a window boundary drives σ to its maximum | Fixed |
| PWT-14 | Low | — | Holding a charge on any donate failure lets out-of-gas skip the donation | Fixed |
| PWT-15 | Informational | — | `_id` hashes the pool key straight from calldata | Acknowledged |
| PWT-00 | High (fixed in PR #2) | — | Held charges could be sniped with one risk-free transaction | Fixed earlier |

### PWT-01 — A tiny `sigmaMin` bricks adaptive-window pools (Low)

`_validate` only required `sigmaMin > 0`. Below 1e9, `sigmaMin² / 1e18` rounds to zero, so σ² can reach 0. With an adaptive window (`intervalMin < intervalMax`), `_nextInterval` then divides by σ = 0, and every collapse reverts. Since `beforeSwap` collapses, every swap in the pool reverts permanently. This needs an owner misconfiguration, but the consequence is a permanent denial of service.
**Fix:** `sigmaMin >= MIN_SIGMA (1e9)`. `test_adaptiveWindow_survivesSigmaFloor` reverts (`FullMulDivFailed`) under the old bound and passes under the new one.

### PWT-02 — Constructor accepts a zero `owner` (Low)
A zero owner leaves `setPoolParams` permanently unusable (Slither: missing-zero-check). **Fix:** revert `NotOwner()`; covered by `test_constructor_rejectsZeroOwner`.

### PWT-03 — State written after PoolManager calls (Informational)
Slither flagged three spots where `state`/`accrued` were written after calls to the PoolManager: the collapse ran after donating held charges, held charges were recorded after minting claims, and `Donated` was emitted last. The PoolManager is trusted, entry points are `onlyPoolManager` (BaseHook), and neither `donate` nor `mint`/`burn` can call back into this hook (no donate hooks; self-calls are skipped). So this wasn't exploitable. **Fix:** checks-effects-interactions ordering throughout.

### PWT-04 — Validation checks that can never fail (Informational)
`kW`, `kZ` and `kT` are `uint64`, at most ~18.4e18, so `> 100e18` could never be true (Slither: tautology). The real upper bound is the type. **Fix:** removed the dead checks, documented the bound, and corrected the overflow argument in `intK`, which relied on it.

### PWT-05 — Divide-before-multiply rounding (Informational)
The packet width, dead zone and variance update divided twice in a row. **Fix:** a single division each, so there's one rounding step instead of two. The other divide-before-multiply hits, in `erf`, are inherent to fixed-point Horner evaluation and stay.

### PWT-06 — Pool initialisation can front-run `setPoolParams` (Informational)
Anyone can initialise a v4 pool for this hook. If that happens before the owner calls `setPoolParams`, the pool uses the validated defaults and the owner can no longer change them. There's no fund risk; the owner loses custom configuration for that key. **Mitigation:** configure and initialise from the same operator in quick succession, or rely on the defaults.

### PWT-07 — Collapse windows depend on `block.timestamp` (Informational)
Windows and the volatility update use `block.timestamp`. An L2 sequencer can skew it by a few seconds, which can move a window boundary slightly. Windows are 60 s by default and σ is clamped, so the effect is bounded.

### PWT-08 — JIT liquidity shares a charge it was in range for (Informational, by design)
Each charge is donated in the same swap to in-range LPs. A JIT position added before a charged trade gets its pro-rata share, but it must be in range during the trade and bear its price move. `test_jitInRangeDuringTradeGetsOnlyProRataShare` checks this.

### PWT-09 — Volatility estimate can be nudged by wash trading (Informational)
Repeated round trips can raise σ and widen the packet, lowering later charges. Each round trip pays LP fees and collapse charges, and σ is clamped to `[sigmaMin, sigmaMax]` (`testFuzz_sigmaStaysWithinBoundsUnderWashTrading`).

### PWT-10 — Held charges can be captured by a JIT position (Informational)
Charges are held only when a swap leaves the price outside every position, and they are donated at the next collapse that finds liquidity. A position added just before that donation would capture them. This is rare and small compared with PWT-00.

### PWT-11 — A collapse with no in-range liquidity charges the swap that restores the price (Low)
Found live on Unichain Sepolia ([deployments/unichain-sepolia](../deployments/unichain-sepolia/README.md)). A swap drained a narrow position, so the price ran to MIN_TICK with no liquidity in range. The next window's first swap collapsed there: mu_c reset to the extreme price, and σ clamped to `sigmaMax`. That same swap then moved the price back into the range, which counted as moving "away" from mu_c. It paid avgK ≈ 1, the full cap. A price with no liquidity behind it is not a reference, because any dust swap can move it to the end of the tick range. No funds were at risk: the charge is bounded by the cap and goes to in-range LPs. But it penalised whoever restored the price, and it also corrupted σ.
**Fix:** `beforeSwap` collapses only when the pool has in-range liquidity. Until then, mu_c keeps the last backed price and σ is not updated. Held charges are donated at the same collapse, so `_donateAccrued` no longer needs its own liquidity check. Pools with liquidity in range behave exactly as before, so the model parity and the six-year replay are unchanged. The first swap of a window pays one extra `getLiquidity` read (+1.1k gas, 39.6k overhead). `test_noCollapseWithoutInRangeLiquidity_rescueSwapNotCharged` charges the rescue swap 4.03e15 under the old hook and nothing under the new one.

### PWT-12 — Quotes for charged swaps drift on an idle pool (Informational)
Found live on Unichain Sepolia. When a window closed long ago, the next swap's collapse folds the whole idle time into σ, with weight `1 - (1 - alpha)^dt`, where dt is the idle time capped at 7 days. Because the price did not move, σ decays toward `sigmaMin`, w narrows, and the same swap is charged a little more each second. On the deployed ETH/USDC defaults, a 100 USDC charged quote fell by about 2e-6 of its output per minute. Within one block, and within an open window, the quoter equals settlement exactly. Uncharged swaps never drift. **Mitigation:** integrators should quote with a small slippage tolerance, which a real route has anyway, rather than `amountOutMin = quote`. This is noted under Security and limitations in the README.

### PWT-13 — One large move across a window boundary drives σ to its maximum (Low)
Found in the live extreme tests on Unichain Sepolia, where σ clamped at `sigmaMax` after a single extreme window. Each collapse folded the full squared move of the last window into σ², so σ could jump to its maximum in one window and stay high for hours. A higher σ means a wider packet and lower charges. `test/PawtomSigmaSpike.t.sol` measures the attack on a pool with 1M of each token:
- **Attack:** push the price 3% just before a window closes and trade it back just after.
- **Cost:** about 125 tokens of fees and charges.
- **Effect:** σ went from 7 to 21 bps/min.
- **Gain:** arbitrageurs then paid about 64 tokens less in charges over the next 140 windows, and σ was still raised at the end.

An attacker who also does most of the arbitrage could come out ahead.

**Fix:** a window's move counts at most 4σ: the variance sample is capped at `16 σ²` (`MAX_SAMPLE_RATIO`). One window can now raise σ² by at most about 7.5%. The same push moves σ from 7.00 to 7.23 bps/min and saves arbitrageurs 3.6 tokens, against the attacker's cost of about 128 tokens. Sustained volatility is still followed: σ² can double in about 10 windows, and `test_adaptiveWindow_shrinksInHighVolatility` still reaches `sigmaMax`, now in about 30 windows of 4% swings instead of one. The Python model, history vectors, parity vectors and backtest use the same cap. On the six-year daily replay the total charge rises 3.0%, because σ no longer spikes after the largest days. Gas is 39.8k for the first swap of a window and 39.3k for later swaps.

### PWT-14 — Holding a charge on any donate failure lets out-of-gas skip the donation (Low)
Introduced and fixed within the gas work, before merge. To save a liquidity read, `afterSwap` tries `donate` and holds the charge if it fails. The first version treated *every* failure as "no liquidity in range". An out-of-gas inside `donate`, under the 63/64 rule, would then hold the charge instead of donating it, so a swapper could choose that outcome with a tight gas limit. The held charge would later go to whoever is in range at the next collapse (compare PWT-10). It also broke gas estimation: a drain on the live v5 hook ran out of gas at its estimated limit. **Fix:** the hook holds a charge only when `donate` reverts with `Pool.NoLiquidityToReceiveFees` and bubbles every other revert, so a tight gas limit simply fails the swap. `test_donateFailureOtherThanNoLiquidityRevertsTheSwap` fails on the first version and passes on the fix.

### PWT-15 — `_id` hashes the pool key straight from calldata (Informational)
For gas, `_id` computes the PoolId as `keccak256` of the key's five words copied raw from calldata, instead of decoding them first. A non-canonical encoding (dirty high bits in an address, `uint24` or `int24` field) would give a different id from the PoolManager's, and the hook would read another pool's state. This cannot happen: `beforeSwap` and `afterSwap` are `onlyPoolManager`, and the PoolManager always encodes the key with Solidity's ABI encoder. `_tryDonate` forwards the same raw words, and the PoolManager's decoder would reject a dirty key. **Status:** acknowledged; it would matter only if the hook's entry points were opened to other callers.

### PWT-00 — Held charges could be sniped (High, fixed in PR #2)
The original design held every charge until the next window. A 99× JIT position plus a dust swap collected 98.99% of them in one transaction. Charges are now donated in the swap that pays them (`test_jitAfterChargeCannotSnipeIt`).

## Review of the gas-optimised hook (v6)

The gas work replaced storage reads, library calls and an event with immutables, bit flags and four assembly helpers (see the README's gas section). It was re-reviewed by hand and with Slither 0.11.6.

**Slither triage** (47 results, 7 detectors):

| Detector | Where | Assessment |
|---|---|---|
| divide-before-multiply | `_collapse`: σ² from the stored σ, then scaled; `PawtomMath.erf`: Horner steps | Benign. σ²/1e18 keeps about 10 significant digits at realistic σ, and model parity still holds to 1e-4 (history to 1e-6). `erf` is PWT-05. |
| incorrect-equality | `flags & CUSTOM_PARAMS == 0`, `charge == 0`, `w == 0` | False positives: bit tests and zero guards, never balance comparisons. |
| unused-return | `_donateAccrued` ignores `donate`'s delta | By design: the held claims are burnt in the same call, which settles that delta. |
| timestamp | windows and σ | By design (PWT-07). |
| assembly | `_id`, `_poolSlot`, `_extsload`, `_tryDonate`, the transient start price | Reviewed below. |
| naming-convention, too-many-digits | `D_*` immutables, A&S constants | Style. |

**Assembly, reviewed by hand:**

- `_tryDonate` builds `donate(key, amount0, amount1, "")`: the selector, the key's five words, two amounts, the `hookData` offset 0x100 and a zero length, 0x124 bytes in all. It writes above the free-memory pointer without moving it, which `memory-safe` allows for memory that is not read again. A failed call returns false only for `NoLiquidityToReceiveFees` (exactly 4 bytes, `0xa74f97ab`); any other revert, including out-of-gas under the 63/64 rule, is bubbled up (PWT-14).
- `_poolSlot` and `_extsload` use only the scratch space 0x00–0x3f, call `extsload(bytes32)` (`0x1e2eaeaf`) as a `staticcall` on the immutable PoolManager, and revert if it fails.
- `_id` is PWT-15.
- The state slot packs `uint32 lastCollapse` (valid until 2106), `uint24 interval` (≤ 1 day), `uint8 flags`, `int80 muC` and `uint104 sigma`. The flags are cleared on every collapse (`HAS_ACCRUED`) or kept (`CUSTOM_PARAMS`) exactly as the held-charge and custom-parameter tests expect.

No new finding beyond PWT-14 (fixed before merge) and PWT-15.

## Checklist (playbook decision tree)

| Area | Result |
|---|---|
| Proxy / storage layout / initializer | Not applicable: non-upgradeable, no initializer. |
| Reentrancy (single, cross-function, read-only) | External calls only to the trusted PoolManager; hook entry points `onlyPoolManager`; CEI applied (PWT-03); no ETH or token transfers by the hook. |
| Arithmetic | Solidity 0.8 checked by default; `unchecked` only in `erf`/`intK`, with documented input bounds that the hook guarantees. Narrowing casts (`int80`, `uint104`, `uint40`, `uint32`, `uint128`, `int128`) are each bounded and commented. |
| Access control | One privileged function, owner-only via `msg.sender` (no `tx.origin`), only before initialisation; zero-owner rejected. |
| Delegatecall / selfdestruct | None. |
| Randomness / signatures | None. |
| CREATE2 | The hook is deployed via the standard CREATE2 deployer to a flag-mined address; nothing approves or pre-funds that address. |
| MEV / front-running | PWT-06, PWT-07, PWT-08; the Quoter result equals settlement (tested). |
| DoS | PWT-01 fixed. Donation is skipped without in-range liquidity rather than reverting. `accrued` (uint128) could only overflow beyond 3.4e38 token units. |
| Flash loans / oracle manipulation | No external oracle; the reference price is the pool's own price at the last collapse. Manipulating it within a window is charged by the path integral (`test_crossingMuChargesOnlyTheFarSide`, split-invariance fuzz tests). |

## Review of v7: measured momentum and priority charges

**Scope:** `src/PawtomHook.sol` and `src/libraries/PawtomMath.sol` at the v7 rewrite (`git diff e081aee -- src/`).
**Method:**
- The *security-review* skill (business logic, authorization, error handling).
- Uniswap's *v4-security-foundations* checklist: caller verification, delta accounting, permission risk, router identity, token hazards.
- A red-team and pre-mortem pass on the economics.
- Slither, before and after the fixes.

Every swap path is also exercised by unit, fuzz and invariant tests (1,000 runs each in CI), by parity with the floating-point model, and by forks of Unichain Sepolia and of Unichain mainnet's live ETH/USDC pool.
**Status:** every finding is fixed or acknowledged. This is an internal review, **not a professional audit**.

### Checklist

| Area | Result |
|---|---|
| Caller verification | Every callback is `onlyPoolManager` (BaseHook). `setPoolParams` is owner-only, and only before the pool is initialised. |
| Permissions | `afterInitialize`, `beforeSwap`, `afterSwap`, `afterSwapReturnDelta`. No `beforeSwapReturnDelta`, so no NoOp path. No liquidity hooks, so LPs can always withdraw. |
| Delta accounting | The hook's `+charge` from `afterSwapReturnDelta` is cancelled in the same call by `donate(charge)`, or by `mint(charge)` claims when no liquidity is in range. Held claims are donated and burned at the next backed measurement. Every path nets to zero; tests check that a plain pool's output equals the hook pool's output plus the charge. |
| Charge bounds | momentum ≤ cap × \|unspecified\| (rounded up by at most 1 wei); priority ≤ priorityCap × \|unspecified\|. `_validate` requires cap + priorityCap + fee < 100%, so the returned delta never exceeds the unspecified amount. |
| Router identity | Not used: neither charge depends on who calls. The priority charge reads `tx.gasprice`, which is the outer transaction's price (see PWT-16). |
| Token hazards | The hook never transfers tokens; donations and claims move through the PoolManager. |
| Denial of service | `kernel` never reverts (PWT-18). `ethTo` inputs are clamped to 2^120. Deltas are clamped to int64. σ ≥ 1e9. There are no loops. A swap cannot be made to revert through hook state. |
| Transient storage | One flag per pool per transaction (the priority charge is paid once). It holds no value that persists or that another pool can read. |

### Findings

| ID | Severity | Title | Status |
|---|---|---|---|
| PWT-16 | Medium | The priority charge can fall on retail through a wallet's or bundler's tip, and quotes omit it | Fixed (cap 0.1%) and documented |
| PWT-17 | Low | `_measure` wrote state after donating held charges | Fixed |
| PWT-18 | Low | `kernel` overflowed for extreme x / w | Fixed during development |
| PWT-19 | Low | A block that started without liquidity was measured once liquidity returned | Fixed during development |
| PWT-20 | Informational | Uncontested arbitrage avoids the priority charge by bidding at or below the floor | Acknowledged (measured) |
| PWT-21 | Informational | Retail trading with the measured move pays the momentum charge | Acknowledged (by design, measured) |
| PWT-22 | Informational | A swap that lands in a later block than its quote is measured against that block | Acknowledged (documented) |
| PWT-23 | Informational | The priority signal depends on Unichain's priority ordering and its single sequencer | Acknowledged |
| PWT-24 | Informational | An LP can create a measured move to raise the charge on the next block | Acknowledged (unprofitable) |

PWT-06 (front-running `setPoolParams`), PWT-08 (JIT shares a charge it was in range for), PWT-10 (held charges and JIT) and PWT-15 (`_id` from calldata) carry over unchanged.

### PWT-16: the priority charge can fall on retail (Medium)

The charge is `priorityK × (tx.gasprice − basefee − floor)`. The trader doesn't always choose `tx.gasprice`:
- a wallet that defaults to a 1.5 gwei tip, or
- an ERC-4337 bundler that adds one

can make a retail swap pay it. At the original 1% cap, a $50 swap from such a wallet would pay $0.50. Quotes from `eth_call` usually run at gas price 0 or the base fee, so they don't show the charge.

**Fix:**
- **Lower cap:** 1% → 0.1% of the unspecified amount. On the real-flow judge (`model/flow_eval.py`) this recovers the same share of toxic profit (17.1% at the 0 s horizon, 13.2% at 10 s) as the 1% cap, because the cap only ever bound retail-sized swaps. It also lowers the charge on benign flow and raises the toxic-to-benign ratio from 1.15 to 1.31.
- **Low tip in the Pawtom app:** the frontend sends its swaps with a priority fee below the floor.
- **Integrator note:** `INTEGRATING.md` tells integrators to do the same, or to add up to 0.1% to slippage.

### PWT-17: state written after donating held charges (Low)

`_measure` donated held charges (calls to the PoolManager) before writing the pool's new state (Slither: reentrancy-benign). This undid PWT-03's checks-effects-interactions ordering. It wasn't exploitable: the PoolManager is trusted, and `donate`, `burn` and `mint` can't call back into this hook. **Fix:** the state is written first; `test_chargeHeldOnlyWhenNoInRangeLiquidity_thenDonated` covers the path.

### PWT-18: `kernel` overflow for extreme inputs (Low, fixed during development)

The first `kernel` computed x²/w in full precision, which overflows when x and w are both near 2^256. The hook can't reach it (|Δ| < 2^63), but the library must not depend on its caller. **Fix:** saturate once x ≥ 10w, then compute r = x/w (< 10e18) and e = r²/2. `testFuzz_kernel_boundedAndMonotone` fuzzes the whole uint256 domain.

### PWT-19: measuring a block that began without liquidity (Low, fixed during development)

After a drain sends the price to MAX_TICK, the block that starts there has no liquidity. Measuring its move once liquidity returned would read "edge − MAX_TICK" as information, and would charge the next swap that continued the rescue at the cap: v6's PWT-11 in a new form. **Fix:** a block counts as a measurement only if it started with liquidity in range and the pool still has liquidity when the next block begins (`UNBACKED` flag). Covered by `test_rescueAfterDrainIsNotCharged`.

### PWT-20 to PWT-24 (Informational)

- **PWT-20.** On three days of real flow, the swaps whose transaction bid at least 0.1 gwei were 1% of volume and earned 43% of toxic profit. These are contested trades, where bidding below the floor loses the race. Uncontested arbitrage bids about 0.005 gwei and pays only the momentum charge. This is inherent to any priority-based charge.
- **PWT-21.** Swaps that continue the last block's move pay at most 2 bps. On real flow, benign flow pays about 0.95 bps of momentum charge on average, against 7.3 bps under v6's charge.
- **PWT-22.** Within a block, the quote equals settlement for any transaction at or below the priority floor (tested with the V4Quoter). A swap that lands in a later block is measured against that block's move: the difference is bounded by the 2 bps cap. `momentumRates()` previews the rate for the current block.
- **PWT-23.** Unichain's builder orders by priority fee within each Flashblock, so a contested arbitrage reveals itself by its bid. With a single sequencer, ordering is trusted. Block numbers and timestamps are stored as uint32 (they wrap in about 136 years and in 2106).
- **PWT-24.** An LP who pushes the price to create a measured move pays the LP fee and the price impact. Arbitrage then trades the price back against the move, which is free. Only swaps continuing the push pay, and that charge is shared by every in-range LP pro rata. The attacker's cost exceeds its share.

### Slither 0.11.6 on v7

After the fixes: 37 results from 6 detectors, all triaged.
- **divide-before-multiply (4):** the σ update in 1e18 fixed point. There's one rounding per step and the result is clamped to [σ_min, σ_max], as in PWT-05.
- **incorrect-equality (6):** comparisons with zero for empty states and zero charges.
- **unused-return (1):** the `BalanceDelta` returned by `donate` for held charges, which is settled by the swap's returned delta.
- **timestamp (9):** the measurement's 60 s lifetime and the σ update (PWT-07). A sequencer can skew time by seconds against a 60 s lifetime.
- **assembly (5):** the hand-encoded `donate`, the key hash, slot reads and the transient flag.
- **naming-convention (12):** immutables in the `D_` style.

## Review of v8: the priority rate

Scope: the v8 diff to `src/PawtomHook.sol` and `src/libraries/PawtomMath.sol`. The priority charge becomes `min(priorityRate × (tip − floor), priorityCapPips)` of each swap's unspecified amount, on every swap. The ETH conversion, the 2^120 clamp, `ethCurrency`, the transient once-per-transaction flag and `PawtomMath.ethTo` are removed. `capPips = 0` (momentum off) is now valid, and `kW == 0` marks a pool without its own parameters. A view, `priorityRateFor`, is added.

**Slither** (`slither . --filter-paths "lib/|node_modules|test/|script/"`): 38 results, all in the categories accepted for v7 (assembly, timestamp comparisons, naming of immutables, divide-before-multiply in `_nextSigma`, strict equality in `_kernelRate`, the ignored return of `donate`). None is on the new code.

**Checklist on the new paths**

| Check | Result |
|---|---|
| Overflow in the rate | `over >= cap / priorityRate` takes the cap before `over × priorityRate` is formed; at most one wei-unit of rate is rounded towards LPs at the boundary (PWT-25). Tested at `priorityRate = 2^64 − 1` and a 1 ETH-per-gas tip |
| Division by zero | `priorityRate == 0` returns before dividing |
| Evasion by splitting | The rate applies to every swap; a dust swap first does not absorb it (`test_priority_everySwapOfTheTransactionPays`) |
| Bids below the base fee | `tx.gasprice <= block.basefee` is no bid (L1 deposits run at gas price 0) |
| Exact output | The charge raises the input by the same rate (`test_priority_exactOut_chargesTheInput`) |
| Parameter sentinel | Every validated parameter set has `kW > 0`, so a pool with momentum off is never mistaken for one with no parameters (`test_momentumOff_priorityOnlyPool`) |
| Quote vs. settlement | The charge depends only on the sender's gas price: a quote simulated at that gas price equals settlement (PWT-26) |

| ID | Severity | Finding | Status |
|---|---|---|---|
| PWT-25 | Informational | At the cap boundary, `cap / priorityRate` rounds down, so a tip just below the exact boundary can be charged the cap: at most one wei-unit of rate (1e-18 of the swap) more | Acknowledged, in LPs' favour |
| PWT-26 | Low | A quote simulated at gas price 0 leaves out the priority charge a high-tip transaction then pays (up to 0.1%); this replaces PWT-16's framing | Mitigated: the charge is exactly quotable at the sender's gas price (tested; checked against the live pool), `priorityRateFor` exposes it, and INTEGRATING.md tells routers to quote at their gas price or bid at most 0.1 gwei |
