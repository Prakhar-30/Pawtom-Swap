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
        vm.roll(block.number + 1); // swaps happen in a block after initialisation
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
        (uint24 cap, uint64 kW, uint64 kZ, uint64 alpha, uint64 s0, uint64 smin, uint64 smax) = hook.params(hookId);
        assertEq(cap, 4000);
        assertEq(kW, 1e18);
        assertEq(kZ, 1e18);
        assertEq(alpha, 0.005e18);
        assertEq(s0, SIGMA0);
        assertEq(smin, SIGMA0 / 3);
        assertEq(smax, SIGMA0 * 3);

        (uint64 lastBlock, int96 muC, uint96 sigma2) = hookState();
        assertEq(lastBlock, block.number - 1);
        assertEq(muC, 0); // price 1 -> u = 0
        assertEq(sigma2, uint256(SIGMA0) * SIGMA0 / 1e18);

        (int256 w, int256 z) = hook.widths(hookKey);
        assertEq(w, int256(uint256(SIGMA0)));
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
        (uint24 cap,, uint64 kZ,,,,) = hook.params(k.toId());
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
        assertEq(a1, surcharge); // output currency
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

    function test_collapseOnlyOnFirstSwapOfBlock() public {
        swapExactIn(hookKey, false, ARB);
        (uint64 lb1, int96 mu1,) = hookState();
        assertEq(lb1, block.number);
        assertEq(mu1, 0, "first swap measured the pre-swap price");

        int256 uAfter = currentU(hookId);
        swapExactIn(hookKey, false, ARB);
        (, int96 mu2,) = hookState();
        assertEq(mu2, mu1, "same block: mu_c unchanged");

        vm.roll(block.number + 1);
        int256 uNext = currentU(hookId);
        assertGt(uNext, uAfter);
        swapExactIn(hookKey, true, RETAIL);
        (uint64 lb3, int96 mu3,) = hookState();
        assertEq(lb3, block.number);
        assertEq(mu3, uNext, "new block: mu_c collapses to the current price");
    }

    function test_sigmaUpdatesFromBlockMove() public {
        swapExactIn(hookKey, false, ARB); // block move ~35.5 bps
        uint256 move = uint256(currentU(hookId));
        vm.roll(block.number + 1);
        swapExactIn(hookKey, true, RETAIL);
        (,, uint96 sigma2) = hookState();
        uint256 s2 = uint256(SIGMA0) * SIGMA0 / 1e18;
        s2 = s2 * 995 / 1000; // first collapse of block 2 folded in a zero move since initialisation
        uint256 expected = (995 * s2 + 5 * (move * move / 1e18)) / 1000;
        uint256 max2 = uint256(SIGMA0 * 3) ** 2 / 1e18;
        if (expected > max2) expected = max2;
        assertApproxEqRel(sigma2, expected, 1e12);
    }

    function testFuzz_sigmaStaysWithinBoundsUnderWashTrading(uint256 seed, uint8 nBlocks) public {
        nBlocks = uint8(bound(nBlocks, 5, 60));
        (,,,,, uint64 smin, uint64 smax) = hook.params(hookId);
        uint256 min2 = uint256(smin) * smin / 1e18;
        uint256 max2 = uint256(smax) * smax / 1e18;
        for (uint256 i; i < nBlocks; i++) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            uint256 amt = bound(r, 1e15, 50_000e18);
            swapExactIn(hookKey, true, amt);
            swapExactIn(hookKey, false, amt); // wash it back
            vm.roll(block.number + 1 + (r >> 200) % 3);
            swapExactIn(hookKey, (r & 1) == 1, 1e15);
            (,, uint96 sigma2) = hookState();
            assertGe(sigma2, min2);
            assertLe(sigma2, max2);
        }
    }

    function test_sigmaDecaysTowardFloorWhenQuiet() public {
        for (uint256 i; i < 400; i++) {
            vm.roll(block.number + 1);
            swapExactIn(hookKey, i % 2 == 0, 1e12); // negligible moves
        }
        (,, uint96 sigma2) = hookState();
        uint256 s0sq = uint256(SIGMA0) * SIGMA0 / 1e18;
        assertLt(sigma2, s0sq * 2 / 10); // (0.995)^400 ~ 0.135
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
        vm.roll(block.number + 1);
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

    function test_chargeDonatedToLPsOnNextBlock() public {
        (, uint256 surcharge,) = chargedSwapExactIn(false, ARB); // charge in currency0 (output)
        (uint128 acc0, uint128 acc1) = hook.accrued(hookId);
        assertEq(acc0, surcharge);
        assertEq(acc1, 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), surcharge, "held as 6909 claims");

        // Same block: not yet donated.
        address lp = makeAddr("lp");
        (uint256 f0,) = _collect(hookTokenId, lp);
        assertEq(f0, 0, "no currency0 fees before donation");

        // Next block: the first swap donates to in-range LPs before swapping.
        vm.roll(block.number + 1);
        swapExactIn(hookKey, false, 1e12); // tiny token1-in swap: LP fee accrues in token1 only
        (acc0, acc1) = hook.accrued(hookId);
        assertEq(acc0, 0);
        assertEq(poolManager.balanceOf(address(hook), currency0.toId()), 0);

        (f0,) = _collect(hookTokenId, lp);
        assertApproxEqAbs(f0, surcharge, 2, "the sole LP receives the whole charge");
    }

    function test_donationCarriesOverWithoutInRangeLiquidity() public {
        // Fresh pool with a narrow position; push the price out of range so in-range liquidity is zero.
        PoolKey memory k = PoolKey(currency0, currency1, FEE, TICK_SPACING, IHooks(address(hook)));
        k.fee = 500;
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        positionManager.mint(k, -100, 100, 1_000e18, 100e18, 100e18, address(this), block.timestamp, "");
        vm.roll(block.number + 1);
        swapExactIn(k, false, 1_000e18); // blows through the range: charged, price ends above tick 100
        (uint128 acc0,) = hook.accrued(k.toId());
        assertGt(acc0, 0);
        assertEq(poolManager.getLiquidity(k.toId()), 0);

        vm.roll(block.number + 1);
        swapExactIn(k, true, 1e6); // must not revert; donation deferred (charge, if any, is in currency1)
        (uint128 acc0After,) = hook.accrued(k.toId());
        assertEq(acc0After, acc0);
    }

    /// @dev A JIT position added just before the donating swap gets at most its pro-rata share of one donation.
    function test_jitCapturesAtMostProRataShareOfDonation() public {
        (, uint256 surcharge,) = chargedSwapExactIn(false, ARB);
        vm.roll(block.number + 1);

        address jit = makeAddr("jit");
        address lp = makeAddr("lp");
        uint256 jitId = addFullRange(hookKey, LIQUIDITY, address(this)); // same size as incumbent: 50%
        swapExactIn(hookKey, false, 1e12); // donates (charge in currency0), LP fee only in currency1
        (uint256 jit0,) = _collect(jitId, jit);
        (uint256 lp0,) = _collect(hookTokenId, lp);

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
        vm.roll(block.number + 1);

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

        emit log_named_uint("plain swap gas", plainLater);
        emit log_named_uint("hook overhead: first swap in block (collapse + donate + charge)", hookFirst - plainFirst);
        emit log_named_uint("hook overhead: later swap in block (charge)", hookLater - plainLater);

        vm.snapshotValue("pawtom_overhead_first_swap_in_block", hookFirst - plainFirst);
        vm.snapshotValue("pawtom_overhead_later_swap_in_block", hookLater - plainLater);
        assertLt(hookLater - plainLater, 40_000, "target: < 40k extra gas per swap");
    }
}
