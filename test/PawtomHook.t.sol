// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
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

contract PawtomHookTest is PawtomFixture {
    using EasyPosm for IPositionManager;
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;

    V4Quoter quoter;

    // Swap sizes against 1M full-range liquidity at price 1 (log move ~= 2 * amount / L).
    uint256 constant ARB = 1_775e18; // ~ +35.5 bps, the worked example's arbitrage
    uint256 constant RETAIL = 10e18; // ~ +0.2 bps

    function setUp() public {
        setUpPawtom();
        quoter = new V4Quoter(poolManager);
        nextWindow(); // first swaps happen in the window after initialisation
    }

    // ------------------------------------------------------------------
    // Deployment / configuration
    // ------------------------------------------------------------------

    function test_permissionsMatchAddress() public view {
        Hooks.Permissions memory p = hook.getHookPermissions();
        assertTrue(p.afterInitialize && p.beforeSwap && p.afterSwap && p.afterSwapReturnDelta);
        assertFalse(p.beforeSwapReturnDelta || p.beforeDonate || p.afterAddLiquidity);
        assertEq(uint160(address(hook)) & Hooks.ALL_HOOK_MASK, hookFlags());
    }

    function test_initialiseStoresParamsAndState() public view {
        (
            uint24 cap,
            uint64 kW,
            uint64 kZ,
            uint64 alpha,
            uint32 iMin,
            uint32 iMax,,
            uint64 s0,
            uint64 smin,
            uint64 smax
        ) = hook.params(hookId);
        assertEq(cap, 4000);
        assertEq(kW, 1e18);
        assertEq(kZ, 1e18);
        assertEq(alpha, ALPHA);
        assertEq(iMin, WINDOW);
        assertEq(iMax, WINDOW);
        assertEq(s0, SIGMA0);
        assertEq(smin, SIGMA0 / 3);
        assertEq(smax, SIGMA0 * 3);

        (uint40 lastCollapse, uint32 interval, int80 muC, uint104 sigma2) = hookState();
        assertEq(lastCollapse, block.timestamp - WINDOW);
        assertEq(interval, WINDOW);
        assertEq(muC, 0); // price 1 -> u = 0
        assertEq(sigma2, uint256(SIGMA0) * SIGMA0 / 1e18);

        // w = sigma_s * sqrt(60 s) = 7 bps, the backtest's per-minute sigma
        (int256 w, int256 z) = hook.widths(hookKey);
        assertApproxEqAbs(w, 0.0007e18, 1e6);
        assertEq(z, 0.00045e18);
    }

    function test_logPrice() public view {
        assertEq(hook.logPrice(uint160(Constants.SQRT_PRICE_1_1)), 0);
        // sqrt(4) = 2 -> u = ln 4
        assertApproxEqAbs(hook.logPrice(uint160(Constants.SQRT_PRICE_4_1)), 1386294361119890618, 10);
        assertApproxEqAbs(hook.logPrice(uint160(Constants.SQRT_PRICE_1_4)), -1386294361119890618, 10);
    }

    function test_rejectsDynamicFeePools() public {
        PoolKey memory k = PoolKey(currency0, currency1, LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, IHooks(address(hook)));
        vm.expectRevert();
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
    }

    function test_setPoolParams_customParamsApplied() public {
        PoolKey memory k = PoolKey(currency0, currency1, 90, 1, IHooks(address(hook)));
        PawtomHook.Params memory p = defaultParams();
        p.capPips = 300;
        p.kZ = 0.5e18;
        vm.prank(hookOwner);
        hook.setPoolParams(k, p);
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        (uint24 cap,, uint64 kZ,,,,,,,) = hook.params(k.toId());
        assertEq(cap, 300);
        assertEq(kZ, 0.5e18);
    }

    function test_setPoolParams_onlyOwner() public {
        PoolKey memory k = PoolKey(currency0, currency1, 90, 1, IHooks(address(hook)));
        vm.expectRevert(PawtomHook.NotOwner.selector);
        hook.setPoolParams(k, defaultParams());
    }

    function test_setPoolParams_frozenAfterInitialise() public {
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.PoolAlreadyInitialized.selector);
        hook.setPoolParams(hookKey, defaultParams());
    }

    function test_setPoolParams_validation() public {
        PoolKey memory k = PoolKey(currency0, currency1, 90, 1, IHooks(address(hook)));
        PawtomHook.Params memory p = defaultParams();

        p.capPips = 0;
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        p = defaultParams();
        p.capPips = 999_911; // f0 + c >= 100%
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        p = defaultParams();
        p.sigmaMin = 0;
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        p = defaultParams();
        p.sigma0 = p.sigmaMax + 1;
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        p = defaultParams();
        p.intervalMin = 0;
        p.intervalMax = 0;
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        p = defaultParams();
        p.intervalMin = 120; // min > max
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        p = adaptiveParams();
        p.kT = 0; // adaptive window needs kT
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        p = defaultParams();
        p.intervalMax = 1 days + 1;
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);

        // Below 1e9, sigmaMin^2 rounds to zero in 1e18 fixed point (see test_adaptiveWindow_survivesSigmaFloor).
        p = adaptiveParams();
        p.sigmaMin = 1e9 - 1;
        vm.prank(hookOwner);
        vm.expectRevert(PawtomHook.InvalidParams.selector);
        hook.setPoolParams(k, p);
    }

    function test_constructor_rejectsZeroOwner() public {
        vm.expectRevert(PawtomHook.NotOwner.selector);
        deployCodeTo(
            "PawtomHook.sol:PawtomHook",
            abi.encode(poolManager, address(0), defaultParams()),
            address(uint160(hookFlags()) ^ (0x5555 << 144))
        );
    }

    /// @dev Regression: with sigmaMin small enough that sigma^2 rounds to zero, the adaptive window divided by zero
    ///      at every collapse and bricked the pool. Validation now requires sigmaMin >= 1e9; at that floor, a pool
    ///      whose volatility decays to the minimum keeps collapsing and swapping.
    function test_adaptiveWindow_survivesSigmaFloor() public {
        PoolKey memory k = PoolKey(currency0, currency1, FEE, 60, IHooks(address(hook)));
        PawtomHook.Params memory p = adaptiveParams();
        p.sigmaMin = 1e9;
        p.sigma0 = 1e9;
        p.intervalMax = 1 days;
        vm.prank(hookOwner);
        hook.setPoolParams(k, p);
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        addFullRange(k, LIQUIDITY, address(this));
        for (uint256 i; i < 5; i++) {
            vm.roll(block.number + 1);
            vm.warp(block.timestamp + 1 days);
            swapExactIn(k, i % 2 == 0, 1e12);
        }
        (, uint32 interval,, uint104 sigma2) = hook.state(k.toId());
        assertEq(sigma2, 1, "sigma^2 sits at the 1e18-fixed-point floor");
        assertEq(interval, 1 days, "window clamps at intervalMax instead of dividing by zero");
    }

    // ------------------------------------------------------------------
    // Charge mechanics
    // ------------------------------------------------------------------

    function test_exactIn_chargeReducesOutput() public {
        (uint256 hookOut, uint256 surcharge, uint256 avgK) = chargedSwapExactIn(false, ARB);
        (, uint256 plainOut) = swapExactIn(plainKey, false, ARB);
        assertGt(surcharge, 0);
        assertEq(hookOut + surcharge, plainOut, "hook output + charge == plain output");
        // Worked example: 0 -> +35.5 bps, z = 4.5 bps, w = 7 bps => avgK ~ 0.63, rate ~ 4.5 + 25 bps.
        assertApproxEqAbs(avgK, 0.63e18, 0.02e18);
        assertApproxEqRel(surcharge, plainOut * 4000 * avgK / 1e24, 1e12);
    }

    function test_exactOut_chargeIncreasesInput() public {
        uint256 out = 1_700e18;
        (uint256 hookIn, uint256 surcharge,) = chargedSwapExactOut(false, out);
        (uint256 plainIn,) = swapExactOut(plainKey, false, out);
        assertGt(surcharge, 0);
        assertEq(hookIn, plainIn + surcharge, "hook input == plain input + charge");
    }

    function test_zeroForOneDirectionAlsoCharged() public {
        (uint256 hookOut, uint256 surcharge,) = chargedSwapExactIn(true, ARB);
        (, uint256 plainOut) = swapExactIn(plainKey, true, ARB);
        assertGt(surcharge, 0);
        assertEq(hookOut + surcharge, plainOut);
        (uint128 a0, uint128 a1) = hook.accrued(hookId);
        assertEq(a0, 0);
        assertEq(a1, 0); // donated immediately, nothing held
    }

    function test_smallRetailTradePaysOnlyBaseFee() public {
        (uint256 hookOut, uint256 surcharge,) = chargedSwapExactIn(false, RETAIL);
        (, uint256 plainOut) = swapExactIn(plainKey, false, RETAIL);
        assertEq(surcharge, 0);
        assertEq(hookOut, plainOut);
    }

    function test_tradeBackTowardMuPaysOnlyBaseFee() public {
        chargedSwapExactIn(false, ARB); // push price up away from mu_c
        (, uint256 surcharge,) = chargedSwapExactIn(true, 300e18); // sell back toward mu_c, same block
        assertEq(surcharge, 0);
    }

    function test_sameDirectionRetailAfterArbPaysNearCap() public {
        // The documented trade-off: retail that follows an arb in the same block, same direction.
        chargedSwapExactIn(false, ARB);
        (uint256 out, uint256 surcharge, uint256 avgK) = chargedSwapExactIn(false, RETAIL);
        assertGt(avgK, 0.98e18);
        assertApproxEqRel(surcharge, (out + surcharge) * 4000 / 1e6, 0.02e18);
    }

    function test_chargeBoundedByCap() public {
        // A huge displacement: avgK -> 1, so the charge -> c * |amount| but never above it.
        (uint256 out, uint256 surcharge, uint256 avgK) = chargedSwapExactIn(false, 200_000e18);
        assertGt(avgK, 0.99e18);
        assertLe(surcharge, ((out + surcharge) * 4000 + 1e6 - 1) / 1e6);
    }

    // ------------------------------------------------------------------
    // Collapse timing and sigma
    // ------------------------------------------------------------------

    function test_collapseOncePerWindowAcrossBlocks() public {
        swapExactIn(hookKey, false, ARB);
        (uint40 t1, uint32 iv, int80 mu1,) = hookState();
        assertEq(t1, block.timestamp);
        assertEq(iv, WINDOW);
        assertEq(mu1, 0, "first swap measured the pre-swap price");

        // Later blocks inside the same window keep mu_c, so a move spread over blocks is still measured from it.
        for (uint256 i; i < 5; i++) {
            vm.roll(block.number + 1);
            vm.warp(block.timestamp + 2); // Base-like 2 s blocks
            swapExactIn(hookKey, false, ARB / 5);
            (,, int80 mu,) = hookState();
            assertEq(mu, mu1, "same window: mu_c unchanged");
        }

        // Exactly T seconds after the collapse the next swap measures again.
        vm.roll(block.number + 1);
        vm.warp(t1 + WINDOW);
        int256 uNext = currentU(hookId);
        swapExactIn(hookKey, true, RETAIL);
        (uint40 t3,, int80 mu3,) = hookState();
        assertEq(t3, block.timestamp);
        assertEq(mu3, uNext, "new window: mu_c collapses to the current price");
    }

    function test_crossBlockStepsInsideWindowStillCharged() public {
        // The L2 failure mode a per-block collapse would allow: an arb walking a 35 bps move in ~3.5 bps steps,
        // one per 2 s block. Each step alone sits inside the 4.5 bps dead zone, but the window keeps mu_c fixed.
        uint256 total;
        for (uint256 i; i < 10; i++) {
            if (i > 0) {
                vm.roll(block.number + 1);
                vm.warp(block.timestamp + 2);
            }
            (, uint256 s,) = chargedSwapExactIn(false, ARB / 10);
            total += s;
        }
        assertGt(total, 0);

        // Same walk with a fresh mu_c every step (what a 1-block window would do) pays nothing.
        uint256 perBlockTotal;
        for (uint256 i; i < 10; i++) {
            nextWindow();
            (, uint256 s,) = chargedSwapExactIn(false, ARB / 10);
            perBlockTotal += s;
        }
        assertEq(perBlockTotal, 0);
    }

    function test_sigmaUpdatesFromWindowMove() public {
        uint256 keep = FixedPointMathLib.rpow(1e18 - ALPHA, WINDOW, 1e18);
        uint256 s2 = uint256(SIGMA0) * SIGMA0 / 1e18;
        s2 = keep * s2 / 1e18; // the setUp window folded in a zero move since initialisation

        swapExactIn(hookKey, false, ARB); // window move ~35.5 bps
        uint256 move = uint256(currentU(hookId));
        nextWindow();
        swapExactIn(hookKey, true, RETAIL);
        (,,, uint104 sigma2) = hookState();
        uint256 sample = move * move / 1e18 / WINDOW;
        if (sample > 16 * s2) sample = 16 * s2; // a window's move counts at most 4 sigma (PWT-13)
        uint256 expected = (keep * s2 + (1e18 - keep) * sample) / 1e18;
        uint256 max2 = uint256(SIGMA0 * 3) ** 2 / 1e18;
        if (expected > max2) expected = max2;
        assertApproxEqRel(sigma2, expected, 1e12);
    }

    function testFuzz_sigmaStaysWithinBoundsUnderWashTrading(uint256 seed, uint8 nWindows) public {
        nWindows = uint8(bound(nWindows, 5, 60));
        (,,,,,,,, uint64 smin, uint64 smax) = hook.params(hookId);
        uint256 min2 = uint256(smin) * smin / 1e18;
        uint256 max2 = uint256(smax) * smax / 1e18;
        for (uint256 i; i < nWindows; i++) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            uint256 amt = bound(r, 1e15, 50_000e18);
            swapExactIn(hookKey, true, amt);
            swapExactIn(hookKey, false, amt); // wash it back
            vm.roll(block.number + 1);
            vm.warp(block.timestamp + 1 + (r >> 200) % 300);
            swapExactIn(hookKey, (r & 1) == 1, 1e15);
            (,,, uint104 sigma2) = hookState();
            assertGe(sigma2, min2);
            assertLe(sigma2, max2);
        }
    }

    function test_sigmaDecaysTowardFloorWhenQuiet() public {
        for (uint256 i; i < 400; i++) {
            nextWindow();
            swapExactIn(hookKey, i % 2 == 0, 1e12); // negligible moves
        }
        (,,, uint104 sigma2) = hookState();
        uint256 s0sq = uint256(SIGMA0) * SIGMA0 / 1e18;
        assertLt(sigma2, s0sq * 2 / 10); // (1 - 0.005/60)^(400*60) ~ 0.135
    }

    // ------------------------------------------------------------------
    // Adaptive window
    // ------------------------------------------------------------------

    function _adaptivePool() internal returns (PoolKey memory k) {
        k = PoolKey(currency0, currency1, FEE, 60, IHooks(address(hook))); // distinct tick spacing -> new pool
        vm.prank(hookOwner);
        hook.setPoolParams(k, adaptiveParams());
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        addFullRange(k, LIQUIDITY, address(this));
    }

    function test_adaptiveWindow_initialFromSigma0() public {
        PoolKey memory k = _adaptivePool();
        (, uint32 interval,,) = hook.state(k.toId());
        // T = (1.5 * 4.5 bps / sigma0)^2 = (6.75e-4 / 9.037e-5)^2 = 55.79 -> 55 s
        assertEq(interval, 55);
    }

    function test_adaptiveWindow_shrinksInHighVolatility() public {
        PoolKey memory k = _adaptivePool();
        // Sustained volatility still drives sigma up: each window can raise sigma^2 by at most ~7.5% (PWT-13), so
        // reaching sigmaMax (x9 variance) takes about 30 windows of ~4% swings rather than one.
        for (uint256 i; i < 45; i++) {
            vm.roll(block.number + 1);
            vm.warp(block.timestamp + 60);
            swapExactIn(k, i % 2 == 0, 20_000e18); // ~4% swings every minute
        }
        (, uint32 interval,,) = hook.state(k.toId());
        // sigma pinned at sigmaMax = 3 * sigma0 -> T = 55.79 / 9 = 6.2 s, clamped to the 12 s floor
        assertEq(interval, 12);
    }

    function test_adaptiveWindow_growsWhenQuiet() public {
        PoolKey memory k = _adaptivePool();
        for (uint256 i; i < 40; i++) {
            vm.roll(block.number + 1);
            vm.warp(block.timestamp + 3600);
            swapExactIn(k, i % 2 == 0, 1e12);
        }
        (, uint32 interval,,) = hook.state(k.toId());
        // sigma decays to sigmaMin = sigma0 / 3 -> T = 55.79 * 9 = 502 s, clamped to the 300 s ceiling
        assertEq(interval, 300);
    }

    // ------------------------------------------------------------------
    // Quote consistency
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

    function test_quoteEqualsSettlement_exactIn() public {
        // First swap of the block (includes the collapse) ...
        uint256 q1 = _quoteIn(false, ARB);
        (, uint256 out1) = swapExactIn(hookKey, false, ARB);
        assertEq(q1, out1);
        // ... and a later swap in the same block, deep in the charged region.
        uint256 q2 = _quoteIn(false, ARB);
        (, uint256 out2) = swapExactIn(hookKey, false, ARB);
        assertEq(q2, out2);
        // ... and the first swap of the next block, which also donates.
        nextWindow();
        uint256 q3 = _quoteIn(true, ARB);
        (, uint256 out3) = swapExactIn(hookKey, true, ARB);
        assertEq(q3, out3);
    }

    function test_quoteEqualsSettlement_exactOut() public {
        uint256 q1 = _quoteOut(true, 1_500e18);
        (uint256 in1,) = swapExactOut(hookKey, true, 1_500e18);
        assertEq(q1, in1);
        uint256 q2 = _quoteOut(true, 1_500e18);
        (uint256 in2,) = swapExactOut(hookKey, true, 1_500e18);
        assertEq(q2, in2);
    }

    // ------------------------------------------------------------------
    // Donation to LPs
    // ------------------------------------------------------------------

    function _collect(uint256 tokenId, address to) internal returns (uint256 f0, uint256 f1) {
        uint256 b0 = currency0.balanceOf(to);
        uint256 b1 = currency1.balanceOf(to);
        positionManager.collect(tokenId, 0, 0, to, block.timestamp, Constants.ZERO_BYTES);
        f0 = currency0.balanceOf(to) - b0;
        f1 = currency1.balanceOf(to) - b1;
    }

    function test_chargeDonatedToInRangeLPsImmediately() public {
        // Price-up exact-in: the trader pays token1 (LP fee in token1), the charge is in token0 (the output).
        (, uint256 surcharge,) = chargedSwapExactIn(false, ARB);
        assertGt(surcharge, 0);

        (uint128 acc0, uint128 acc1) = hook.accrued(hookId);
        assertEq(acc0, 0);
        assertEq(acc1, 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), 0, "hook holds nothing");

        (uint256 f0,) = _collect(hookTokenId, makeAddr("lp"));
        assertApproxEqAbs(f0, surcharge, 2, "the sole in-range LP receives the whole charge, in the same swap");
    }

    function test_chargeHeldOnlyWhenNoInRangeLiquidity() public {
        // Fresh pool with a narrow position; the charged swap pushes the price out of range (zero liquidity),
        // so the charge cannot be donated and is held until a collapse finds in-range liquidity again.
        PoolKey memory k = PoolKey(currency0, currency1, FEE, TICK_SPACING, IHooks(address(hook)));
        k.fee = 500;
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        (uint256 posId,) =
            positionManager.mint(k, -100, 100, 1_000e18, 100e18, 100e18, address(this), block.timestamp, "");
        nextWindow();
        swapExactIn(k, false, 1_000e18); // blows through the range: charged, price ends above tick 100
        (uint128 acc0,) = hook.accrued(k.toId());
        assertGt(acc0, 0);
        assertEq(poolManager.getLiquidity(k.toId()), 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), acc0, "held as ERC-6909 claims");

        // No in-range liquidity at the next collapse: must not revert, keeps holding. (This dust swap walks the
        // price back down to the range edge, so liquidity is in range again afterwards.)
        nextWindow();
        swapExactIn(k, true, 1e6);
        (uint128 stillHeld,) = hook.accrued(k.toId());
        assertEq(stillHeld, acc0);
        assertGt(poolManager.getLiquidity(k.toId()), 0);

        // The next collapse finds in-range liquidity and donates what was held.
        nextWindow();
        swapExactIn(k, true, 1e6);
        (uint128 after0,) = hook.accrued(k.toId());
        assertEq(after0, 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), 0);
        (uint256 f0,) = _collect(posId, makeAddr("narrowLp"));
        assertGe(f0, acc0 - 2, "the LP got the held charge");
    }

    /// @dev Regression for the live Unichain Sepolia finding: a window that closed while the price sat at MAX_TICK
    ///      after a drain used to reset mu_c there, so the swap that restored the price paid the full cap. A collapse
    ///      now waits for in-range liquidity: the rescue swap is measured against the last backed reference.
    function test_noCollapseWithoutInRangeLiquidity_rescueSwapNotCharged() public {
        PoolKey memory k = PoolKey(currency0, currency1, 500, TICK_SPACING, IHooks(address(hook)));
        PoolId id = k.toId();
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        (uint256 posId,) =
            positionManager.mint(k, -100, 100, 1_000e18, 100e18, 100e18, address(this), block.timestamp, "");
        nextWindow();
        swapExactIn(k, false, 1_000e18); // drains the range: price runs to MAX_TICK, charge held
        (uint128 held,) = hook.accrued(id);
        {
            (, int24 drainedTick,,) = poolManager.getSlot0(id);
            assertGt(drainedTick, 800_000, "price at the top of the tick range");
            assertEq(poolManager.getLiquidity(id), 0);
            assertGt(held, 0);
        }
        bytes32 before = _stateHash(id);

        // Next window, starting with no in-range liquidity: no collapse; the swap back into the range moves toward
        // the old mu_c and pays only the base fee.
        nextWindow();
        _assertRescueNotCharged(k);
        assertEq(_stateHash(id), before, "state untouched: mu_c, sigma, lastCollapse");
        assertGt(poolManager.getLiquidity(id), 0, "back in range");
        (uint128 stillHeld,) = hook.accrued(id);
        assertEq(stillHeld, held);

        // The next swap starts with in-range liquidity: it collapses at a backed price and donates what was held.
        int256 uBacked = currentU(id);
        swapExactIn(k, true, 1e6);
        (uint40 last,, int80 mu,) = hook.state(id);
        assertEq(last, block.timestamp);
        assertEq(mu, uBacked);
        (uint128 after0,) = hook.accrued(id);
        assertEq(after0, 0);
        (uint256 f0,) = _collect(posId, makeAddr("rescuedLp"));
        assertGe(f0, held - 2, "the LP got the held charge");
    }

    function _stateHash(PoolId id) internal view returns (bytes32) {
        (uint40 last, uint32 interval, int80 mu, uint104 sigma2) = hook.state(id);
        return keccak256(abi.encode(last, interval, mu, sigma2));
    }

    function _assertRescueNotCharged(PoolKey memory k) internal {
        vm.recordLogs();
        swapExactIn(k, true, 1e18);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (uint256 surcharge,) = _parseCharge(logs);
        assertEq(surcharge, 0, "rescue swap not charged");
        for (uint256 i; i < logs.length; i++) {
            assertTrue(logs[i].topics[0] != PawtomHook.Collapse.selector, "no collapse without in-range liquidity");
        }
    }

    /// @dev The hook holds a charge only when donate fails for lack of in-range liquidity. Any other failure, an
    ///      out-of-gas inside donate included, must revert the swap: a tight gas limit must not turn a donation
    ///      into a held charge (found live on Unichain Sepolia, v5).
    function test_donateFailureOtherThanNoLiquidityRevertsTheSwap() public {
        vm.mockCallRevert(
            address(poolManager),
            abi.encodeWithSelector(IPoolManager.donate.selector),
            abi.encodeWithSignature("Boom()")
        );
        vm.expectRevert();
        swapExactIn(hookKey, false, ARB); // charged, so the hook donates
        (uint128 a0, uint128 a1) = hook.accrued(hookId);
        assertEq(a0 + a1, 0, "nothing held");
    }

    /// @dev Regression for the deferred-donation design: a JIT position added after the charged trade, plus a dust
    ///      swap, used to collect ~99% of the held charges in one risk-free transaction. It now collects nothing.
    function test_jitAfterChargeCannotSnipeIt() public {
        (, uint256 surcharge,) = chargedSwapExactIn(false, ARB); // charge in currency0
        assertGt(surcharge, 0);
        nextWindow();

        MockERC20(Currency.unwrap(currency0)).mint(address(this), 200_000_000e18);
        MockERC20(Currency.unwrap(currency1)).mint(address(this), 200_000_000e18);
        uint256 jitId = addFullRange(hookKey, LIQUIDITY * 99, address(this)); // 99% of the pool
        swapExactIn(hookKey, false, 1e6); // dust swap, starts a new window
        (uint256 jit0,) = _collect(jitId, makeAddr("jit"));
        assertEq(jit0, 0, "sniper collects none of the earlier charge");
    }

    /// @dev To share a charge, a JIT LP must be in range during the charged trade (and bear its price move);
    ///      even then it gets only its pro-rata share.
    function test_jitInRangeDuringTradeGetsOnlyProRataShare() public {
        uint256 jitId = addFullRange(hookKey, LIQUIDITY, address(this)); // same size as incumbent: 50%
        (, uint256 surcharge,) = chargedSwapExactIn(false, ARB * 2); // same price move as ARB on 2x liquidity
        (uint256 jit0,) = _collect(jitId, makeAddr("jit"));
        (uint256 lp0,) = _collect(hookTokenId, makeAddr("lp"));
        assertLe(jit0, surcharge / 2 + 1, "JIT <= pro-rata share");
        assertApproxEqAbs(jit0 + lp0, surcharge, 2);
    }

    // ------------------------------------------------------------------
    // Gas
    // ------------------------------------------------------------------

    function test_gas_overheadVsPlainPool() public {
        // Warm both pools so we compare steady-state swaps (first swap of a block, which collapses + donates,
        // and a later in-block swap).
        swapExactIn(hookKey, false, ARB);
        swapExactIn(plainKey, false, ARB);
        nextWindow();

        uint256 g = gasleft();
        swapExactIn(plainKey, true, ARB);
        uint256 plainFirst = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, true, ARB);
        uint256 hookFirst = g - gasleft();

        g = gasleft();
        swapExactIn(plainKey, true, ARB);
        uint256 plainLater = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, true, ARB);
        uint256 hookLater = g - gasleft();

        // A retail-sized swap in the same window: inside the dead zone, so no charge and no donation.
        g = gasleft();
        swapExactIn(plainKey, false, RETAIL);
        uint256 plainRetail = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, false, RETAIL);
        uint256 hookRetail = g - gasleft();

        emit log_named_uint("plain swap gas", plainLater);
        emit log_named_uint("hook overhead: uncharged swap (inside the dead zone)", hookRetail - plainRetail);
        vm.snapshotValue("pawtom_overhead_uncharged_swap", hookRetail - plainRetail);
        emit log_named_uint("hook overhead: first swap in window (collapse + donate + charge)", hookFirst - plainFirst);
        emit log_named_uint("hook overhead: later swap in window (charge)", hookLater - plainLater);

        vm.snapshotValue("pawtom_overhead_first_swap_in_window", hookFirst - plainFirst);
        vm.snapshotValue("pawtom_overhead_later_swap_in_window", hookLater - plainLater);
        // Measured with `isolate = true`: each call is its own transaction with cold storage, as on a real chain.
        assertLt(hookLater - plainLater, 30_000, "target: < 30k extra gas per swap");
        assertLt(hookFirst - plainFirst, 30_000, "target: < 30k extra gas per swap");
        assertLt(hookRetail - plainRetail, 30_000, "target: < 30k extra gas per swap");
    }
}
