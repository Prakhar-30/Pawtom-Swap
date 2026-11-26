// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {Constants} from "@uniswap/v4-core/test/utils/Constants.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IV4Quoter} from "@uniswap/v4-periphery/src/interfaces/IV4Quoter.sol";
import {V4Quoter} from "@uniswap/v4-periphery/src/lens/V4Quoter.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";

import {EasyPosm} from "./utils/libraries/EasyPosm.sol";
import {PawtomFixture} from "./utils/PawtomFixture.sol";
import {PawtomHook} from "../src/PawtomHook.sol";
import {PawtomMath} from "../src/libraries/PawtomMath.sol";

/// @dev Makes two swaps in one transaction (the suite runs with isolate = true: each top-level call is its own
///      transaction, so a second swap from the test contract would be a new transaction).
contract TwoSwaps {
    function run(PawtomHookTest t, bool zeroForOne, uint256 a, uint256 b) external returns (uint256 p1, uint256 p2) {
        (,, p1) = t.externalChargedSwap(zeroForOne, a);
        (,, p2) = t.externalChargedSwap(zeroForOne, b);
    }
}

contract PawtomHookTest is PawtomFixture {
    using EasyPosm for IPositionManager;
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;

    V4Quoter quoter;

    // Swap sizes against 1M full-range liquidity at price 1: a log move of ~2 * amount / L, so 50 tokens ~ 1 bp.
    uint256 constant ONE_BP = 50e18;
    uint256 constant ARB = 1_775e18; // ~ +35.5 bps
    uint256 constant RETAIL = 10e18; // ~ +0.2 bps

    function setUp() public {
        setUpPawtom();
        quoter = new V4Quoter(poolManager);
        nextBlock(1);
    }

    /// @dev Exact-in on both pools, so their prices stay equal; returns the hook pool's output and charge parts and
    ///      the plain pool's output.
    function _both(bool zeroForOne, uint256 amountIn)
        internal
        returns (uint256 hookOut, uint256 momentum, uint256 priority, uint256 plainOut)
    {
        (hookOut, momentum, priority) = chargedSwapExactIn(zeroForOne, amountIn);
        (, plainOut) = swapExactIn(plainKey, zeroForOne, amountIn);
    }

    function externalChargedSwap(bool zeroForOne, uint256 amountIn) external returns (uint256, uint256, uint256) {
        return chargedSwapExactIn(zeroForOne, amountIn);
    }

    /// @dev The momentum charge the hook should take from an output `out`, given its current measurement.
    function _expectedMomentum(uint256 out) internal view returns (uint256) {
        (,,,, int64 delta, uint256 sig) = hookState();
        return FixedPointMathLib.mulDivUp(out, expectedRate(delta, sig), 1e18);
    }

    // ------------------------------------------------------------------
    // Deployment / configuration
    // ------------------------------------------------------------------

    function test_permissionsMatchAddress() public view {
        Hooks.Permissions memory p = hook.getHookPermissions();
        assertTrue(p.afterInitialize && p.beforeSwap && p.afterSwap && p.afterSwapReturnDelta);
        assertFalse(p.beforeInitialize || p.beforeAddLiquidity || p.beforeSwapReturnDelta || p.beforeDonate);
        Hooks.validateHookPermissions(IHooks(address(hook)), p);
    }

    function test_initialiseStoresParamsAndState() public view {
        (uint32 bn, uint32 bt, uint32 pt, int80 uStart, int64 delta, uint256 sig) = hook.state(hookId);
        assertEq(bn, 1);
        assertEq(bt, 1);
        assertEq(pt, 1);
        assertEq(uStart, 0, "price 1");
        assertEq(delta, 0);
        assertEq(sig, SIGMA0);
        (uint24 cap, uint24 pcap,,,,,,,,,) = hook.params(hookId);
        assertEq(cap, CAP);
        assertEq(pcap, PCAP);
    }

    function test_logPrice() public view {
        assertEq(hook.logPrice(uint160(Constants.SQRT_PRICE_1_1)), 0);
        assertApproxEqAbs(hook.logPrice(uint160(Constants.SQRT_PRICE_2_1)), 693147180559945309, 1e6, "ln 2");
    }

    function test_rejectsDynamicFeePools() public {
        PoolKey memory k = PoolKey(currency0, currency1, LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, IHooks(address(hook)));
        vm.expectRevert();
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
    }

    function test_constructor_rejectsZeroOwner() public {
        vm.expectRevert(PawtomHook.NotOwner.selector);
        deployCodeTo(
            "PawtomHook.sol:PawtomHook",
            abi.encode(poolManager, address(0), defaultParams()),
            address(uint160(hookFlags()) ^ (0x5555 << 144))
        );
    }

    function test_setPoolParams_customParamsApplied() public {
        PoolKey memory k = PoolKey(currency0, currency1, FEE, 60, IHooks(address(hook)));
        PawtomHook.Params memory p = defaultParams();
        p.capPips = 777;
        p.priorityRate = 0;
        vm.prank(hookOwner);
        hook.setPoolParams(k, p);
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        (uint24 cap,,,,,,,,,, uint64 rate) = hook.params(k.toId());
        assertEq(cap, 777);
        assertEq(rate, 0);
    }

    function test_setPoolParams_onlyOwner() public {
        PoolKey memory k = PoolKey(currency0, currency1, FEE, 60, IHooks(address(hook)));
        vm.expectRevert(PawtomHook.NotOwner.selector);
        hook.setPoolParams(k, defaultParams());
    }

    function test_setPoolParams_frozenAfterInitialise() public {
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.PoolAlreadyInitialized.selector);
        hook.setPoolParams(hookKey, defaultParams());
    }

    function test_setPoolParams_validation() public {
        PoolKey memory k = PoolKey(currency0, currency1, FEE, 60, IHooks(address(hook)));
        PawtomHook.Params[10] memory bad;
        for (uint256 i; i < 10; i++) {
            bad[i] = defaultParams();
        }
        bad[0].priorityCapPips = 999_350; // cap (200) + priority cap + fee (450) = 100%
        bad[1].capPips = 998_600; // cap + priority cap (1000) + fee (450) >= 100%
        bad[2].kW = 0;
        bad[3].alpha = 1e18 + 1;
        bad[4].sigmaMin = 1e9 - 1;
        bad[5].sigmaMin = SIGMA0 + 1;
        bad[6].sigmaMax = 1e18 + 1;
        bad[7].gap = 0;
        bad[8].gap = 1 days + 1;
        bad[9].sigma0 = SIGMA0 * 3 + 1; // above sigmaMax
        for (uint256 i; i < 10; i++) {
            vm.prank(hookOwner);
            vm.expectRevert(PawtomHook.InvalidParams.selector);
            hook.setPoolParams(k, bad[i]);
        }
    }

    // ------------------------------------------------------------------
    // Momentum charge
    // ------------------------------------------------------------------

    function test_firstMoveIsNotCharged() public {
        (uint256 hookOut, uint256 m, uint256 p, uint256 plainOut) = _both(false, ARB);
        assertEq(m + p, 0, "nothing measured yet");
        assertEq(hookOut, plainOut, "a plain pool's price");
    }

    function test_continuationIsCharged_exactly() public {
        _both(false, ARB); // block 2: +35.5 bps
        nextBlock(1);
        (uint256 hookOut, uint256 m,, uint256 plainOut) = _both(false, ARB);
        (,,,, int64 delta, uint256 sig) = hookState();
        assertApproxEqAbs(uint256(int256(delta)), 0.00355e18, 0.00002e18, "measured block 2's move");
        assertEq(expectedRate(delta, sig), uint256(CAP) * 1e12, "far past the kernel width: the cap");
        assertEq(m, _expectedMomentum(plainOut), "charge = ceil(rate * output)");
        assertEq(hookOut + m, plainOut, "the charge is the only difference to a plain pool");
    }

    function test_swapAgainstTheMoveIsFree() public {
        _both(false, ARB);
        nextBlock(1);
        (uint256 hookOut, uint256 m, uint256 p, uint256 plainOut) = _both(true, ARB);
        assertEq(m + p, 0);
        assertEq(hookOut, plainOut);
    }

    function test_zeroForOneContinuationAlsoCharged() public {
        _both(true, ARB);
        nextBlock(1);
        (, uint256 m,, uint256 plainOut) = _both(true, ARB);
        (,,,, int64 delta,) = hookState();
        assertLt(delta, 0);
        assertEq(m, _expectedMomentum(plainOut));
        assertGt(m, 0);
    }

    function test_kernelRampFromDeadZone() public {
        // Moves of 0.3, 1, 2 and 6 bps in one block, each continued by a swap in the next: the charge rises from 0
        // inside the 0.5 bps dead zone to the cap.
        uint256[4] memory sizes = [uint256(15e18), ONE_BP, 2 * ONE_BP, 6 * ONE_BP];
        uint256 last;
        for (uint256 i; i < 4; i++) {
            nextBlock(2);
            _both(false, sizes[i]);
            nextBlock(1);
            (, uint256 m,, uint256 plainOut) = _both(false, RETAIL);
            uint256 rate = m * 1e18 / plainOut;
            if (i == 0) assertEq(m, 0, "inside the dead zone");
            else assertGt(rate, last, "rises with the measured move");
            last = rate;
            nextBlock(1);
            _both(true, sizes[i] + RETAIL); // back to price 1, against the move: free
        }
        assertApproxEqRel(last, uint256(CAP) * 1e12, 0.02e18, "6 bps = many kernel widths: ~ the cap");
    }

    function test_sameBlockSwapsShareOneMeasurement_splitInvariant() public {
        _both(false, ARB);
        nextBlock(1);
        // One swap of 2X, against two swaps of X in the same block, on a twin pool state: same rate, same total.
        uint256 snap = vm.snapshotState();
        (, uint256 mOne,, uint256 outOne) = _both(false, 2 * ARB);
        vm.revertToState(snap);
        (, uint256 mA,, uint256 outA) = _both(false, ARB);
        (, uint256 mB,, uint256 outB) = _both(false, ARB);
        assertApproxEqAbs(mA * 1e18 / outA, mB * 1e18 / outB, 2, "one rate in the block (up to rounding)");
        assertApproxEqAbs(mA + mB, mOne, 2, "splitting in the block saves nothing (up to rounding)");
        assertApproxEqAbs(outA + outB, outOne, 2);
    }

    function test_walkingAMoveAcrossBlocksIsChargedEachStep() public {
        // v6 let a move walked in small per-block steps inside its 60 s window pay only near the window start;
        // here every step after the first continues the previous block's move and pays.
        _both(false, 3 * ONE_BP);
        for (uint256 i; i < 10; i++) {
            nextBlock(1);
            (, uint256 m,, uint256 plainOut) = _both(false, 3 * ONE_BP);
            assertGt(m, 0, "each continuing step pays");
            assertEq(m, _expectedMomentum(plainOut));
        }
    }

    function test_idlePoolGoesBackToTheBaseFee() public {
        _both(false, ARB);
        nextBlock(GAP + 1); // the measured move is now stale
        (uint256 hookOut, uint256 m, uint256 p, uint256 plainOut) = _both(false, ARB);
        assertEq(m + p, 0, "no stale measurement survives an idle pool");
        assertEq(hookOut, plainOut);
        // ... while a fresh one, within the gap, still counts.
        nextBlock(GAP);
        (, uint256 m2,,) = _both(false, RETAIL);
        assertGt(m2, 0);
    }

    function test_chargeBoundedByCap() public {
        _both(false, 20 * ARB); // a huge move
        nextBlock(1);
        (, uint256 m,, uint256 plainOut) = _both(false, ARB);
        assertLe(m, FixedPointMathLib.mulDivUp(plainOut, uint256(CAP) * 1e12, 1e18));
    }

    function test_exactOut_chargeIncreasesInput() public {
        _both(true, ARB);
        nextBlock(1);
        (uint256 paid, uint256 m,) = chargedSwapExactOut(true, 1_000e18);
        (uint256 plainPaid,) = swapExactOut(plainKey, true, 1_000e18);
        assertGt(m, 0);
        assertEq(paid, plainPaid + m, "taken on the input of an exact-output swap");
    }

    // ------------------------------------------------------------------
    // Volatility
    // ------------------------------------------------------------------

    function test_sigmaUpdatesFromBlockMoves() public {
        _both(false, 5 * ONE_BP);
        nextBlock(1);
        _both(false, RETAIL); // measures +5 bps over 1 s: far above sigma0 (~0.9 bps/s)
        (,,,,, uint256 sig) = hookState();
        assertGt(sig, SIGMA0);
    }

    function test_sigmaSpike_onePushIsBounded() public {
        _both(false, 40 * ARB); // ~ +14% in one block
        nextBlock(1);
        _both(false, RETAIL);
        (,,,,, uint256 sig) = hookState();
        // keep = (1 - alpha)^1, sample capped at 16 sigma^2: sigma^2 rises by at most 15 * alpha ~ 0.125%.
        assertLe(sig * sig, uint256(SIGMA0) * SIGMA0 * 100126 / 100000);
        assertGt(sig, SIGMA0, "but it does rise");
    }

    function testFuzz_sigmaStaysWithinBounds(uint256 seed, uint8 n) public {
        for (uint256 i; i < uint256(n) % 30 + 1; i++) {
            seed = uint256(keccak256(abi.encode(seed)));
            nextBlock(1 + seed % 600);
            uint256 amt = 1e18 + seed % (3 * ARB);
            swapExactIn(hookKey, seed & 1 == 0, amt);
            (,,,,, uint256 sig) = hookState();
            assertGe(sig, SIGMA0 / 3 - 1);
            assertLe(sig, uint256(SIGMA0) * 3 + 1);
        }
    }

    // ------------------------------------------------------------------
    // Priority charge
    // ------------------------------------------------------------------

    function test_priority_belowFloorIsFree() public {
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei + FLOOR); // a tip exactly at the floor
        (uint256 hookOut,, uint256 p, uint256 plainOut) = _both(false, ARB);
        assertEq(p, 0);
        assertEq(hookOut, plainOut);
    }

    /// @dev 0.5 gwei above the floor at 10 bps per gwei: exactly 5 bps of the output, rounded up, whichever currency
    ///      the output is: the rate needs no price conversion.
    function test_priority_rateAboveFloor_exactInBothDirections() public {
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei + FLOOR + 0.5 gwei);
        (uint256 hookOut,, uint256 p, uint256 plainOut) = _both(true, ARB);
        assertEq(p, FixedPointMathLib.mulDivUp(plainOut, 5e14, 1e18), "5 bps of the output (currency1)");
        assertEq(hookOut + p, plainOut);
        nextBlock(61); // past the measurement, so the next pair is uncharged by momentum
        (hookOut,, p, plainOut) = _both(false, RETAIL);
        assertEq(p, FixedPointMathLib.mulDivUp(plainOut, 5e14, 1e18), "5 bps of the output (currency0)");
        assertEq(hookOut + p, plainOut);
    }

    function test_priority_exactOut_chargesTheInput() public {
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei + FLOOR + 0.5 gwei);
        vm.recordLogs();
        (uint256 hookIn,) = swapExactOut(hookKey, true, RETAIL);
        (, uint256 p) = _parseCharge(vm.getRecordedLogs());
        (uint256 plainIn,) = swapExactOut(plainKey, true, RETAIL);
        assertEq(p, FixedPointMathLib.mulDivUp(plainIn, 5e14, 1e18), "5 bps of the input");
        assertEq(hookIn, plainIn + p);
    }

    function test_priority_capped() public {
        vm.fee(1 gwei);
        vm.txGasPrice(1_000_000 gwei); // an absurd tip
        (,, uint256 p, uint256 plainOut) = _both(true, RETAIL);
        assertEq(p, FixedPointMathLib.mulDivUp(plainOut, uint256(PCAP) * 1e12, 1e18), "0.1% of the output");
    }

    function test_priority_gasPriceBelowBaseFeeIsNotABid() public {
        vm.fee(1 gwei);
        vm.txGasPrice(0); // OP-stack deposit transactions
        (,, uint256 p,) = _both(true, ARB);
        assertEq(p, 0);
    }

    /// @dev A rate on every swap: a dust swap first cannot absorb it for the real one (a once-per-transaction rule
    ///      would let it).
    function test_priority_everySwapOfTheTransactionPays() public {
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei + FLOOR + 1 gwei);
        TwoSwaps two = new TwoSwaps();
        (uint256 p1, uint256 p2) = two.run(this, true, 1e15, RETAIL);
        assertGt(p1, 0);
        assertGt(p2, 0, "the second swap pays its own priority charge");
        assertGt(p2, p1 * 1000, "in proportion to its size");
    }

    function test_priority_offWhenTheRateIsZero() public {
        PoolKey memory k = _customPool(60, 200, 0);
        vm.fee(1 gwei);
        vm.txGasPrice(100 gwei);
        vm.recordLogs();
        swapExactIn(k, true, ARB);
        (uint256 m, uint256 pr) = _parseCharge(vm.getRecordedLogs());
        assertEq(m + pr, 0);
    }

    function test_momentumOff_priorityOnlyPool() public {
        PoolKey memory k = _customPool(60, 0, PRATE);
        swapExactIn(k, false, ARB); // a large up-move to measure
        nextBlock(1);
        vm.recordLogs();
        swapExactIn(k, false, RETAIL); // continues it: no momentum charge with cap 0
        (uint256 m, uint256 pr) = _parseCharge(vm.getRecordedLogs());
        assertEq(m + pr, 0, "momentum off");
        (uint256 up, uint256 down) = hook.momentumRates(k);
        assertEq(up + down, 0, "and the view agrees");
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei + FLOOR + 1 gwei);
        vm.recordLogs();
        swapExactIn(k, false, RETAIL);
        (m, pr) = _parseCharge(vm.getRecordedLogs());
        assertEq(m, 0);
        assertGt(pr, 0, "the priority charge still applies");
    }

    /// @dev With the largest rate and a 1 ETH-per-gas tip, the rate is compared with the cap before multiplying: no
    ///      overflow, the cap applies.
    function test_priority_noOverflowAtTheLargestRate() public {
        PoolKey memory k = _customPool(40, CAP, type(uint64).max);
        vm.fee(1 gwei);
        vm.txGasPrice(1 ether);
        vm.recordLogs();
        (, uint256 out) = swapExactIn(k, false, RETAIL);
        (, uint256 pr) = _parseCharge(vm.getRecordedLogs());
        assertEq(pr, FixedPointMathLib.mulDivUp(out + pr, uint256(PCAP) * 1e12, 1e18), "capped at 0.1%");
    }

    function test_priorityRateFor_matchesSettlement() public {
        assertEq(hook.priorityRateFor(hookKey, FLOOR), 0, "at the floor");
        assertEq(hook.priorityRateFor(hookKey, FLOOR + 0.5 gwei), 5e14, "5 bps at 0.5 gwei above it");
        assertEq(hook.priorityRateFor(hookKey, 1_000_000 gwei), uint256(PCAP) * 1e12, "capped");
        PoolKey memory unknown = PoolKey(currency0, currency1, FEE, 200, IHooks(address(hook)));
        assertEq(hook.priorityRateFor(unknown, 1 gwei), 0, "no pool, no rate");
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei + FLOOR + 0.5 gwei);
        (,, uint256 p, uint256 plainOut) = _both(true, ARB);
        assertEq(p, FixedPointMathLib.mulDivUp(plainOut, hook.priorityRateFor(hookKey, FLOOR + 0.5 gwei), 1e18));
    }

    /// @dev A quote simulated at the gas price the sender will use includes the priority charge exactly: the charge
    ///      depends on nothing else the sender does not choose.
    function test_priority_quoteAtTheSendersGasPriceEqualsSettlement() public {
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei); // no tip
        uint256 free = _quoteIn(true, ARB);
        vm.txGasPrice(1 gwei + FLOOR + 0.7 gwei); // the gas price the sender will use
        uint256 quoted = _quoteIn(true, ARB);
        assertEq(free - quoted, FixedPointMathLib.mulDivUp(free, 7e14, 1e18), "7 bps lower: the priority charge");
        (, uint256 out) = swapExactIn(hookKey, true, ARB);
        assertEq(out, quoted, "settlement at that gas price equals its quote");
    }

    /// @dev A fresh pool with its own momentum cap and priority rate, full-range liquidity, one block in.
    function _customPool(int24 spacing, uint24 cap, uint64 rate) internal returns (PoolKey memory k) {
        k = PoolKey(currency0, currency1, FEE, spacing, IHooks(address(hook)));
        PawtomHook.Params memory p = defaultParams();
        p.capPips = cap;
        p.priorityRate = rate;
        vm.prank(hookOwner);
        hook.setPoolParams(k, p);
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        addFullRange(k, LIQUIDITY, address(this));
        nextBlock(1);
    }

    // ------------------------------------------------------------------
    // Quotes
    // ------------------------------------------------------------------

    function _quoteIn(bool zeroForOne, uint256 amount) internal returns (uint256 out) {
        (out,) = quoter.quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams({
                poolKey: hookKey, zeroForOne: zeroForOne, exactAmount: uint128(amount), hookData: ""
            })
        );
    }

    function _quoteOut(bool zeroForOne, uint256 amount) internal returns (uint256 amountIn) {
        (amountIn,) = quoter.quoteExactOutputSingle(
            IV4Quoter.QuoteExactSingleParams({
                poolKey: hookKey, zeroForOne: zeroForOne, exactAmount: uint128(amount), hookData: ""
            })
        );
    }

    function test_quoteEqualsSettlement() public {
        swapExactIn(hookKey, false, ARB);
        nextBlock(1);
        // First swap of a block (measures), then a later swap in the same block, then exact-out.
        uint256 q1 = _quoteIn(false, ARB);
        (, uint256 out1) = swapExactIn(hookKey, false, ARB);
        assertEq(q1, out1);
        uint256 q2 = _quoteIn(false, ARB);
        (, uint256 out2) = swapExactIn(hookKey, false, ARB);
        assertEq(q2, out2);
        uint256 q3 = _quoteOut(true, 1_500e18);
        (uint256 in3,) = swapExactOut(hookKey, true, 1_500e18);
        assertEq(q3, in3);
    }

    function test_momentumRatesViewMatchesSettlement() public {
        _both(false, ARB);
        nextBlock(1);
        // Before any swap in this block the view previews the measurement the next swap will make.
        (uint256 up, uint256 down) = hook.momentumRates(hookKey);
        assertEq(down, 0);
        (, uint256 m,, uint256 plainOut) = _both(false, RETAIL);
        assertEq(m, FixedPointMathLib.mulDivUp(plainOut, up, 1e18), "preview == settlement (new block)");
        (uint256 up2,) = hook.momentumRates(hookKey);
        (, uint256 m2,, uint256 plainOut2) = _both(false, RETAIL);
        assertEq(m2, FixedPointMathLib.mulDivUp(plainOut2, up2, 1e18), "preview == settlement (same block)");
        nextBlock(GAP + 5);
        (uint256 up3, uint256 down3) = hook.momentumRates(hookKey);
        assertEq(up3 + down3, 0, "stale");
    }

    // ------------------------------------------------------------------
    // Donation, held charges and liquidity edges
    // ------------------------------------------------------------------

    /// @dev A narrow position (ticks -100..100) on a fresh pool: its range can be drained in one swap.
    function _mintNarrow(PoolKey memory k) internal returns (uint256 posId) {
        (posId,) = positionManager.mint(k, -100, 100, 1_000e18, 100e18, 100e18, address(this), block.timestamp, "");
    }

    function _collect(uint256 tokenId, address to) internal returns (uint256 f0, uint256 f1) {
        uint256 b0 = currency0.balanceOf(to);
        uint256 b1 = currency1.balanceOf(to);
        positionManager.collect(tokenId, 0, 0, to, block.timestamp, Constants.ZERO_BYTES);
        f0 = currency0.balanceOf(to) - b0;
        f1 = currency1.balanceOf(to) - b1;
    }

    function test_chargeDonatedToInRangeLPsImmediately() public {
        _both(false, ARB);
        _collect(hookTokenId, makeAddr("sink")); // clear LP fees so far
        nextBlock(1);
        (, uint256 m,) = chargedSwapExactIn(false, ARB); // charge in currency0 (the output)
        assertGt(m, 0);
        (uint128 acc0, uint128 acc1) = hook.accrued(hookId);
        assertEq(acc0 + acc1, 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), 0, "hook holds nothing");
        (uint256 f0,) = _collect(hookTokenId, makeAddr("lp"));
        assertApproxEqAbs(f0, m, 2, "the sole in-range LP receives the whole charge, in the same swap");
    }

    function test_chargeHeldOnlyWhenNoInRangeLiquidity_thenDonated() public {
        PoolKey memory k = PoolKey(currency0, currency1, 500, TICK_SPACING, IHooks(address(hook)));
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        uint256 posId = _mintNarrow(k);
        nextBlock(1);
        swapExactIn(k, false, 1e18); // an up-move of ~20 bps on the narrow range, to measure
        nextBlock(1);
        swapExactIn(k, false, 1_000e18); // continues it and blows through the range: charge held
        (uint128 acc0,) = hook.accrued(k.toId());
        assertGt(acc0, 0);
        assertEq(poolManager.getLiquidity(k.toId()), 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), acc0, "held as ERC-6909 claims");

        // No in-range liquidity at the next block's first swap: not a measurement, keeps holding. The dust swap
        // walks the price back to the range edge, so liquidity is in range again afterwards.
        nextBlock(1);
        swapExactIn(k, true, 1e6);
        (uint128 stillHeld,) = hook.accrued(k.toId());
        assertEq(stillHeld, acc0);
        (,,,, int64 d,) = hook.state(k.toId());
        assertEq(d, 0, "a move made without liquidity is not a measurement");
        assertGt(poolManager.getLiquidity(k.toId()), 0);

        nextBlock(1);
        swapExactIn(k, true, 1e6); // a measurement with liquidity: donates what was held
        (uint128 after0,) = hook.accrued(k.toId());
        assertEq(after0, 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), 0);
        (uint256 f0,) = _collect(posId, makeAddr("narrowLp"));
        assertGe(f0, acc0 - 2, "the LP got the held charge");
    }

    /// @dev PWT-11 carried over: after a drain sends the price to MAX_TICK, the swap that restores it must not pay
    ///      for that unbacked move.
    function test_rescueAfterDrainIsNotCharged() public {
        PoolKey memory k = PoolKey(currency0, currency1, 500, TICK_SPACING, IHooks(address(hook)));
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        _mintNarrow(k);
        nextBlock(1);
        swapExactIn(k, false, 1_000e18); // drains the range up to MAX_TICK
        nextBlock(1);
        vm.recordLogs();
        swapExactIn(k, true, 1e18); // the rescue, down: back into the range
        (uint256 m, uint256 p) = _parseCharge(vm.getRecordedLogs());
        assertEq(m + p, 0);
        nextBlock(1);
        vm.recordLogs();
        assertGt(poolManager.getLiquidity(k.toId()), 0, "back in range");
        swapExactIn(k, true, 1e15); // continues the rescue's move: that block started without liquidity
        (m, p) = _parseCharge(vm.getRecordedLogs());
        assertEq(m + p, 0, "a block that began unbacked is not a measurement");
    }

    function test_donateFailureOtherThanNoLiquidityRevertsTheSwap() public {
        _both(false, ARB);
        nextBlock(1);
        vm.mockCallRevert(
            address(poolManager),
            abi.encodeWithSelector(IPoolManager.donate.selector),
            abi.encodeWithSignature("Boom()")
        );
        vm.expectRevert();
        swapExactIn(hookKey, false, ARB); // charged, so the hook donates
    }

    function test_jitAfterChargeCannotSnipeIt() public {
        _both(false, ARB);
        nextBlock(1);
        (, uint256 m,) = chargedSwapExactIn(false, ARB);
        assertGt(m, 0);
        nextBlock(1);
        MockERC20(Currency.unwrap(currency0)).mint(address(this), 200_000_000e18);
        MockERC20(Currency.unwrap(currency1)).mint(address(this), 200_000_000e18);
        uint256 jitId = addFullRange(hookKey, LIQUIDITY * 99, address(this));
        swapExactIn(hookKey, true, 1e6); // a dust swap against the move: pays its LP fee in currency0, no charge
        (uint256 jit0,) = _collect(jitId, makeAddr("jit"));
        // The JIT position earns only its 99% share of the dust swap's own 4.5 bps fee (~445 wei), none of the
        // earlier charge.
        assertLe(jit0, 1e6 * 450 / 1e6, "sniper collects none of the earlier charge");
        assertGt(m, 1e15);
    }

    // ------------------------------------------------------------------
    // Edges: every branch a swap can reach
    // ------------------------------------------------------------------

    function test_momentumRates_uninitialisedPoolAndBothDirections() public {
        PoolKey memory unknown = PoolKey(currency0, currency1, FEE, 200, IHooks(address(hook)));
        (uint256 up0, uint256 down0) = hook.momentumRates(unknown);
        assertEq(up0 + down0, 0, "no pool, no rate");
        _both(true, ARB); // a down-move
        nextBlock(1);
        (uint256 up, uint256 down) = hook.momentumRates(hookKey);
        assertEq(up, 0);
        assertEq(down, uint256(CAP) * 1e12, "a large down-move: the cap, for zeroForOne swaps");
    }

    function test_momentumRates_unbackedBlockPreviewsNothing() public {
        PoolKey memory k = PoolKey(currency0, currency1, 500, TICK_SPACING, IHooks(address(hook)));
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        _mintNarrow(k);
        nextBlock(1);
        swapExactIn(k, false, 1_000e18); // drains to MAX_TICK
        nextBlock(1);
        (uint256 up, uint256 down) = hook.momentumRates(k);
        assertEq(up + down, 0, "no liquidity in range: the next swap measures nothing");
        swapExactIn(k, true, 1e18); // back into range, in a block that started unbacked
        nextBlock(1);
        (up, down) = hook.momentumRates(k);
        assertEq(up + down, 0, "a block that started unbacked is not a measurement");
    }

    function test_sigma_twoBlocksWithOneTimestamp() public {
        _both(false, 5 * ONE_BP);
        vm.roll(block.number + 1); // same timestamp: dt counts as 1 s
        (, uint256 m,,) = _both(false, RETAIL);
        assertGt(m, 0);
        (,,,,, uint256 sig) = hookState();
        assertGt(sig, SIGMA0);
    }

    function test_sigma_longIdleIsCappedAndDecaysToTheFloor() public {
        _both(false, 2 * ONE_BP);
        nextBlock(30 days); // folded in as at most 7 days, and long enough to decay to sigmaMin
        (, uint256 m,,) = _both(false, RETAIL);
        assertEq(m, 0, "a month-old move is not a measurement");
        (,,,,, uint256 sig) = hookState();
        assertApproxEqRel(sig, SIGMA0 / 3, 1e9, "decayed to the floor (sigma^2 rounding: 1e-9)");
    }

    function test_dustSwapWithZeroOutputPaysNothing() public {
        _both(false, ARB);
        nextBlock(1);
        (uint256 out, uint256 m, uint256 p) = chargedSwapExactIn(false, 1); // 1 wei in: 0 out
        assertEq(out + m + p, 0);
    }

    function test_heldChargeInCurrency1_thenDonatedAndBurned() public {
        PoolKey memory k = PoolKey(currency0, currency1, 500, TICK_SPACING, IHooks(address(hook)));
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        uint256 posId = _mintNarrow(k);
        nextBlock(1);
        swapExactIn(k, true, 1e18); // a down-move to measure
        nextBlock(1);
        swapExactIn(k, true, 1_000e18); // continues it and drains to MIN_TICK: the charge (currency1) is held
        (, uint128 acc1) = hook.accrued(k.toId());
        assertGt(acc1, 0);
        assertEq(poolManager.balanceOf(address(hook), currency1.toId()), acc1);
        nextBlock(1);
        swapExactIn(k, false, 1e6); // unbacked block: back to the range edge
        nextBlock(1);
        swapExactIn(k, false, 1e6); // backed: donates and burns the claims
        (, uint128 after1) = hook.accrued(k.toId());
        assertEq(after1, 0);
        assertEq(poolManager.balanceOf(address(hook), currency1.toId()), 0);
        (, uint256 f1) = _collect(posId, makeAddr("narrowLp1"));
        assertGe(f1, acc1 - 2);
    }

    function test_hugeBlockMoveIsClampedAndCharged() public {
        // A tiny full-range pool: one swap moves the price by more than e^9.2 and leaves liquidity in range.
        PoolKey memory k = PoolKey(currency0, currency1, FEE, 120, IHooks(address(hook)));
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        addFullRange(k, 1e18, address(this));
        nextBlock(1);
        swapExactIn(k, false, 1e24);
        nextBlock(1);
        swapExactIn(k, false, 1e15); // measures the move
        (,,,, int64 d,) = hook.state(k.toId());
        assertEq(d, type(int64).max, "clamped");
    }

    function test_zeroWidthKernelStillCharges() public {
        PoolKey memory k = PoolKey(currency0, currency1, FEE, 30, IHooks(address(hook)));
        PawtomHook.Params memory p = defaultParams();
        p.kW = 1; // w = 1e-18 * sigma rounds to 0, so the hook uses w = 1 wei
        vm.prank(hookOwner);
        hook.setPoolParams(k, p);
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        addFullRange(k, LIQUIDITY, address(this));
        nextBlock(1);
        swapExactIn(k, false, ONE_BP); // +1 bp
        nextBlock(1);
        vm.recordLogs();
        (, uint256 out) = swapExactIn(k, false, RETAIL);
        (uint256 m,) = _parseCharge(vm.getRecordedLogs());
        assertEq(m, FixedPointMathLib.mulDivUp(out + m, uint256(CAP) * 1e12, 1e18), "past the dead zone: the full cap");
    }

    // ------------------------------------------------------------------
    // Gas
    // ------------------------------------------------------------------

    function test_gas_overheadVsPlainPool() public {
        // Warm both pools in both directions first, so every fee-growth slot is already non-zero: what a live pool
        // pays. (The first-ever donation in a currency writes a zero slot, a one-off 20k.)
        _both(true, ARB);
        _both(false, ARB);
        nextBlock(1);
        _both(true, ARB);
        nextBlock(1);
        _both(true, ARB); // measured move: down
        nextBlock(1);

        uint256 g = gasleft();
        swapExactIn(plainKey, true, ARB);
        uint256 plainFirst = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, true, ARB); // first swap in the block: measures, then pays the momentum charge
        uint256 hookFirst = g - gasleft();

        g = gasleft();
        swapExactIn(plainKey, true, ARB);
        uint256 plainLater = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, true, ARB); // a later charged swap in the block
        uint256 hookLater = g - gasleft();

        g = gasleft();
        swapExactIn(plainKey, false, RETAIL);
        uint256 plainRetail = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, false, RETAIL); // against the move: uncharged
        uint256 hookRetail = g - gasleft();

        emit log_named_uint("plain swap gas", plainLater);
        emit log_named_uint("hook overhead: uncharged swap", hookRetail - plainRetail);
        emit log_named_uint("hook overhead: first swap in block (measure + charge + donate)", hookFirst - plainFirst);
        emit log_named_uint("hook overhead: later charged swap in block (charge + donate)", hookLater - plainLater);
        vm.snapshotValue("pawtom_overhead_uncharged_swap", hookRetail - plainRetail);
        vm.snapshotValue("pawtom_overhead_first_swap_in_block", hookFirst - plainFirst);
        vm.snapshotValue("pawtom_overhead_later_charged_swap", hookLater - plainLater);
        assertLt(hookRetail - plainRetail, 15_000, "uncharged swaps (most retail flow)");
        assertLt(hookLater - plainLater, 35_000, "a charged swap");
        assertLt(hookFirst - plainFirst, 55_000, "the block's first swap, once per block and pool");
    }
}
