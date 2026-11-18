// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-core/test/utils/LiquidityAmounts.sol";
import {Constants} from "@uniswap/v4-core/test/utils/Constants.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {PathKey} from "hookmate/interfaces/router/PathKey.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

import {EasyPosm} from "./utils/libraries/EasyPosm.sol";
import {PawtomFixture} from "./utils/PawtomFixture.sol";
import {PawtomHook} from "../src/PawtomHook.sol";

/// @notice The cases first proven live on Unichain Sepolia (deployments/unichain-sepolia, v3), as unit tests:
///         USDC with 6 decimals against WETH with 18, dust swaps, the dead zone's edge and the ramp to the cap, a
///         round trip in one transaction, splitting a move across windows, swaps across the whole tick range, and a
///         native-ETH pool.
contract PawtomLiveCasesTest is PawtomFixture {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using EasyPosm for IPositionManager;

    MockERC20 usdc; // 6 decimals
    MockERC20 weth; // 18 decimals
    bool usdcIs0;

    PoolKey mainKey; // tick spacing 10, +-7,500 ticks around 3,000 USDC/WETH
    PoolKey twinKey; // same liquidity, tick spacing 20: a second pool to compare from the same state
    PoolKey fullKey; // tick spacing 200, full range, small

    /// @dev sqrt(1e18 / 3000e6) * 2^96: 3,000 USDC (6 decimals) per WETH (18 decimals), USDC as token0.
    uint160 constant SQRT_3000_USDC0 = 1446501726624926496477173928747177;

    function setUp() public {
        deployArtifactsAndLabel();
        usdc = new MockERC20("Pawtom USD Coin", "USDC", 6);
        weth = new MockERC20("Pawtom Wrapped Ether", "WETH", 18);
        usdcIs0 = address(usdc) < address(weth);
        (currency0, currency1) = usdcIs0
            ? (Currency.wrap(address(usdc)), Currency.wrap(address(weth)))
            : (Currency.wrap(address(weth)), Currency.wrap(address(usdc)));
        for (uint256 i; i < 2; i++) {
            MockERC20 t = i == 0 ? usdc : weth;
            t.mint(address(this), type(uint128).max);
            t.approve(address(permit2), type(uint256).max);
            t.approve(address(swapRouter), type(uint256).max);
            permit2.approve(address(t), address(positionManager), type(uint160).max, type(uint48).max);
        }

        address hookAddr = address(hookFlags() ^ (0x4444 << 144));
        deployCodeTo("PawtomHook.sol:PawtomHook", abi.encode(poolManager, hookOwner, defaultParams()), hookAddr);
        hook = PawtomHook(hookAddr);

        // sqrt price of 3,000 USDC/WETH in raw units for whichever token is token0.
        uint160 sqrtP = usdcIs0 ? SQRT_3000_USDC0 : uint160((uint256(1) << 192) / SQRT_3000_USDC0);
        mainKey = PoolKey(currency0, currency1, FEE, 10, IHooks(hookAddr));
        twinKey = PoolKey(currency0, currency1, FEE, 20, IHooks(hookAddr));
        fullKey = PoolKey(currency0, currency1, FEE, 200, IHooks(hookAddr));
        int24 tick = TickMath.getTickAtSqrtPrice(sqrtP);
        for (uint256 i; i < 2; i++) {
            PoolKey memory k = i == 0 ? mainKey : twinKey;
            poolManager.initialize(k, sqrtP);
            int24 lo = ((tick - 7_500) / 20) * 20;
            int24 hi = ((tick + 7_500) / 20) * 20;
            _mint(k, lo, hi, sqrtP, 900_000e6, 300e18);
        }
        poolManager.initialize(fullKey, sqrtP);
        _mint(fullKey, TickMath.minUsableTick(200), TickMath.maxUsableTick(200), sqrtP, 3_000e6, 1e18);
        nextWindow();
    }

    function _mint(PoolKey memory k, int24 lo, int24 hi, uint160 sqrtP, uint256 usdcAmt, uint256 wethAmt) internal {
        (uint256 a0, uint256 a1) = usdcIs0 ? (usdcAmt, wethAmt) : (wethAmt, usdcAmt);
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1
        );
        positionManager.mint(k, lo, hi, liq, a0 + 1, a1 + 1, address(this), block.timestamp, "");
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    struct Result {
        uint256 paid;
        uint256 received;
        uint256 charge;
        uint256 avgK;
        bool collapsed;
    }

    /// @dev Exact-in amount (incl. the LP fee) that moves WETH's price by `tenthBps` tenths of a bp, up or down.
    function _amountFor(PoolKey memory k, bool wethUp, uint256 tenthBps)
        internal
        view
        returns (bool zeroForOne, uint256 amountIn)
    {
        (uint160 sqrtP,,,) = poolManager.getSlot0(k.toId());
        uint128 liq = poolManager.getLiquidity(k.toId());
        zeroForOne = usdcIs0 == wethUp; // buying WETH = paying USDC
        uint256 f = uint256(FixedPointMathLib.expWad(int256(tenthBps * 1e18 / 200_000))); // sqrt-price factor
        uint256 net;
        if (zeroForOne) {
            uint160 next = uint160(uint256(sqrtP) * 1e18 / f);
            net = SqrtPriceMath.getAmount0Delta(next, sqrtP, liq, true);
        } else {
            uint160 next = uint160(uint256(sqrtP) * f / 1e18);
            net = SqrtPriceMath.getAmount1Delta(sqrtP, next, liq, true);
        }
        amountIn = net * 1e6 / (1e6 - FEE) + 1;
    }

    function _swap(PoolKey memory k, bool zeroForOne, uint256 amount, bool exactIn) internal returns (Result memory r) {
        vm.recordLogs();
        (r.paid, r.received) = exactIn ? swapExactIn(k, zeroForOne, amount) : swapExactOut(k, zeroForOne, amount);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (r.charge, r.avgK) = _parseCharge(logs);
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == PawtomHook.Collapse.selector) {
                r.collapsed = true;
            }
        }
    }

    function _move(PoolKey memory k, bool wethUp, uint256 tenthBps) internal returns (Result memory r) {
        (bool zfo, uint256 amt) = _amountFor(k, wethUp, tenthBps);
        r = _swap(k, zfo, amt, true);
        // Exact-in: the user receives the pool's output minus the charge, which is never above the cap.
        if (r.charge > 0) {
            assertLe(r.charge, FixedPointMathLib.fullMulDivUp(r.received + r.charge, 4000, 1e6), "charge <= cap");
        }
    }

    /// @dev Charge as a share of the pool's output, in hundredths of a bp.
    function _rate(Result memory r) internal pure returns (uint256) {
        return r.charge == 0 ? 0 : r.charge * 1e6 / (r.received + r.charge);
    }

    // ---------------------------------------------------------------------
    // 6 vs 18 decimals: dust
    // ---------------------------------------------------------------------

    function test_decimals_dustSwapsInEveryDirectionAndMode() public {
        bool usdcIn = usdcIs0;
        Result memory r = _swap(mainKey, usdcIn, 1, true); // 1e-6 USDC in
        assertEq(r.received, 0, "the LP fee rounds up to the whole unit");
        assertEq(r.charge, 0);
        r = _swap(mainKey, !usdcIn, 1, true); // 1 wei WETH in
        assertEq(r.charge, 0);
        r = _swap(mainKey, usdcIn, 1, false); // exact-out 1 wei WETH
        assertEq(r.received, 1);
        assertEq(r.charge, 0);
        r = _swap(mainKey, !usdcIn, 1, false); // exact-out 1e-6 USDC
        assertEq(r.received, 1);
        assertEq(r.charge, 0);
    }

    // ---------------------------------------------------------------------
    // The dead zone's edge and the ramp to the cap (one window)
    // ---------------------------------------------------------------------

    function test_decimals_rampFromDeadZoneToCap() public {
        Result memory r = _move(mainKey, true, 40); // +4.0 bps, opens the window
        assertTrue(r.collapsed);
        assertEq(r.charge, 0, "inside the 4.5 bps dead zone");

        uint16[7] memory legs = [uint16(6), 14, 40, 100, 300, 1000, 2500]; // to +4.6, 6, 10, 20, 50, 150, 400 bps
        uint256 prevK;
        uint256 rate;
        for (uint256 i; i < legs.length; i++) {
            r = _move(mainKey, true, legs[i]);
            assertFalse(r.collapsed, "one window");
            assertGt(r.avgK, 0, "beyond the dead zone");
            assertGe(r.avgK, prevK, "avgK rises along the ramp");
            rate = _rate(r);
            assertLe(rate, 4000, "never above the 40 bps cap");
            prevK = r.avgK;
        }
        assertApproxEqRel(prevK, 1e18, 1e12, "far out, avgK saturates");
        assertEq(rate, 4000, "and the charge is exactly the cap");

        r = _move(mainKey, false, 3950); // back toward mu_c
        assertEq(r.charge, 0, "moving toward mu_c is free");
    }

    // ---------------------------------------------------------------------
    // Round trip in one transaction
    // ---------------------------------------------------------------------

    function test_roundTripInOneTransaction_onlyAwayLegCharged() public {
        _move(mainKey, true, 10); // open the window
        (, uint256 amt) = _amountFor(mainKey, true, 300); // +30 bps of USDC
        Currency usdcC = Currency.wrap(address(usdc));
        PathKey[] memory path = new PathKey[](2);
        path[0] = PathKey(Currency.wrap(address(weth)), FEE, 10, IHooks(address(hook)), "");
        path[1] = PathKey(usdcC, FEE, 10, IHooks(address(hook)), "");
        uint256 before = usdc.balanceOf(address(this));

        vm.recordLogs();
        swapRouter.swapExactTokensForTokens(amt, 0, usdcC, path, address(this), block.timestamp + 1);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 charges;
        uint256 swaps;
        for (uint256 i; i < logs.length; i++) {
            if (
                logs[i].emitter == address(poolManager) && logs[i].topics[0] == PM_DONATE_SIG
                    && address(uint160(uint256(logs[i].topics[2]))) == address(hook)
            ) charges++; // each charge is donated by the hook in its swap
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == PawtomHook.Collapse.selector) {
                revert("collapse");
            }
            if (logs[i].emitter == address(poolManager) && logs[i].topics[0] == IPoolManager.Swap.selector) swaps++;
        }
        assertEq(swaps, 2, "two swaps through the same pool");
        assertEq(charges, 1, "the away leg pays, the return leg does not");
        uint256 lost = before - usdc.balanceOf(address(this));
        // Two LP fees (9 bps) plus a charge on the away leg: costly, so a sandwich-style round trip doesn't pay.
        assertGt(lost * 1e4, amt * 20, "round trip costs more than 20 bps");
        assertLt(lost * 1e4, amt * 50, "and less than two caps plus fees");
    }

    // ---------------------------------------------------------------------
    // Splitting a move across windows
    // ---------------------------------------------------------------------

    function test_splittingAcrossWindowsPaysMuchLess() public {
        // Same move from the same state on two identical pools: +40 bps at once vs five +8 bps steps, one per window.
        _move(mainKey, true, 5);
        _move(twinKey, true, 5);
        uint256 atOnce = _move(mainKey, true, 400).charge;
        uint256 split;
        for (uint256 i; i < 5; i++) {
            if (i > 0) nextWindow();
            Result memory r = _move(twinKey, true, 80);
            assertEq(r.collapsed, i > 0, "each step after the first opens a new window");
            split += r.charge;
        }
        assertGt(split, 0, "each 8 bps step still leaves its 4.5 bps dead zone");
        assertLt(split * 20, atOnce, "splitting pays at least 20x less: the price of letting the pool catch up");
    }

    // ---------------------------------------------------------------------
    // Across the whole tick range, liquidity in range throughout
    // ---------------------------------------------------------------------

    function test_extremeRange_toBothEndsAndBack() public {
        PoolId id = fullKey.toId();
        (uint160 sqrtP0,,,) = poolManager.getSlot0(id);
        uint128 liq = poolManager.getLiquidity(id);
        uint160 sLo = TickMath.getSqrtPriceAtTick(-880_000);
        uint160 sHi = TickMath.getSqrtPriceAtTick(880_000);

        // token0 in: down to tick -880,000.
        uint256 in0 = SqrtPriceMath.getAmount0Delta(sLo, sqrtP0, liq, true) * 1e6 / (1e6 - FEE);
        Result memory r = _swap(fullKey, true, in0, true);
        (, int24 t1,,) = poolManager.getSlot0(id);
        assertLt(t1, -879_000, "near the bottom of the range");
        assertGt(r.charge, 0);
        assertLe(r.charge, FixedPointMathLib.fullMulDivUp(r.received + r.charge, 4000, 1e6), "charge <= cap");
        assertGt(poolManager.getLiquidity(id), 0);

        // token1 in, same window: across mu_c to tick +880,000. Only the part moving away from mu_c is charged.
        (uint160 s1,,,) = poolManager.getSlot0(id);
        uint256 in1 = SqrtPriceMath.getAmount1Delta(s1, sHi, liq, true) * 1e6 / (1e6 - FEE);
        r = _swap(fullKey, false, in1, true);
        (, int24 t2,,) = poolManager.getSlot0(id);
        assertGt(t2, 879_000, "near the top of the range");
        // K is ~1 on all of the path above mu_c (the starting tick) and 0 below it, so avgK is that share of the path.
        uint256 share = uint256(int256(t2 - TickMath.getTickAtSqrtPrice(sqrtP0))) * 1e18 / uint256(int256(t2 - t1));
        assertApproxEqRel(r.avgK, share, 0.01e18, "avgK = share of the path beyond mu_c");
        assertLe(r.charge, FixedPointMathLib.fullMulDivUp(r.received + r.charge, 4000, 1e6), "charge <= cap");

        // Next window: collapses at the top (liquidity is in range there) and comes back to the start price.
        nextWindow();
        (uint160 s2,,,) = poolManager.getSlot0(id);
        uint256 back = SqrtPriceMath.getAmount0Delta(sqrtP0, s2, liq, true) * 1e6 / (1e6 - FEE);
        r = _swap(fullKey, true, back, true);
        assertTrue(r.collapsed);
        assertLe(_rate(r), 4000, "capped even after a collapse at an extreme price");
        assertGt(poolManager.getLiquidity(id), 0);
    }
}

/// @notice A native-ETH pool (ETH as currency0, as on Unichain's real ETH/USDC pools): charges in ETH are donated
///         in ETH, charges in USDC in USDC, and the quote equals settlement.
contract PawtomNativeEthTest is PawtomFixture {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using EasyPosm for IPositionManager;

    MockERC20 usdc;

    function setUp() public {
        deployArtifactsAndLabel();
        usdc = new MockERC20("Pawtom USD Coin", "USDC", 6);
        usdc.mint(address(this), type(uint128).max);
        usdc.approve(address(permit2), type(uint256).max);
        usdc.approve(address(swapRouter), type(uint256).max);
        permit2.approve(address(usdc), address(positionManager), type(uint160).max, type(uint48).max);
        vm.deal(address(this), 1_000_000 ether);

        address hookAddr = address(hookFlags() ^ (0x4444 << 144));
        deployCodeTo("PawtomHook.sol:PawtomHook", abi.encode(poolManager, hookOwner, defaultParams()), hookAddr);
        hook = PawtomHook(hookAddr);
        currency0 = Currency.wrap(address(0));
        currency1 = Currency.wrap(address(usdc));
        hookKey = PoolKey(currency0, currency1, FEE, TICK_SPACING, IHooks(hookAddr));
        hookId = hookKey.toId();

        // 3,000 USDC (6 decimals) per ETH (18 decimals): sqrt(3000e6 / 1e18) * 2^96.
        uint160 sqrtP = 4339505179874779489431521;
        poolManager.initialize(hookKey, sqrtP);
        int24 tick = TickMath.getTickAtSqrtPrice(sqrtP);
        int24 lo = ((tick - 7_500) / 10) * 10;
        int24 hi = ((tick + 7_500) / 10) * 10;
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), 300 ether, 900_000e6
        );
        (hookTokenId,) = positionManager.mint(
            hookKey, lo, hi, liq, 300 ether + 1, 900_000e6 + 1, address(this), block.timestamp, ""
        );
        nextWindow();
    }

    receive() external payable {}

    function _sellEth(uint256 ethIn) internal returns (uint256 usdcOut, uint256 charge) {
        vm.recordLogs();
        BalanceDelta d = swapRouter.swapExactTokensForTokens{value: ethIn}({
            amountIn: ethIn,
            amountOutMin: 0,
            zeroForOne: true,
            poolKey: hookKey,
            hookData: Constants.ZERO_BYTES,
            receiver: address(this),
            deadline: block.timestamp + 1
        });
        usdcOut = uint256(int256(d.amount1()));
        (charge,) = _parseCharge(vm.getRecordedLogs());
    }

    function _buyEth(uint256 usdcIn) internal returns (uint256 ethOut, uint256 charge) {
        vm.recordLogs();
        BalanceDelta d = swapRouter.swapExactTokensForTokens({
            amountIn: usdcIn,
            amountOutMin: 0,
            zeroForOne: false,
            poolKey: hookKey,
            hookData: Constants.ZERO_BYTES,
            receiver: address(this),
            deadline: block.timestamp + 1
        });
        ethOut = uint256(int256(d.amount0()));
        (charge,) = _parseCharge(vm.getRecordedLogs());
    }

    function test_nativeEth_smallTradesUncharged() public {
        (, uint256 c1) = _buyEth(300e6); // ~0.1 ETH: ~2 bps, inside the dead zone
        (, uint256 c2) = _sellEth(0.1 ether); // and back
        assertEq(c1 + c2, 0);
    }

    function test_nativeEth_chargeInEthDonatedInEth() public {
        uint256 pmEthBefore = address(poolManager).balance;
        (uint256 ethOut, uint256 charge) = _buyEth(12_000e6); // ~+80 bps: charged in ETH, the output
        assertGt(charge, 0);
        assertGt(ethOut, 0);
        assertEq(poolManager.balanceOf(address(hook), 0), 0, "nothing held: donated in the same swap");
        (uint128 a0, uint128 a1) = hook.accrued(hookId);
        assertEq(a0 + a1, 0);
        assertEq(address(hook).balance, 0, "the hook never holds ETH");
        assertLt(address(poolManager).balance, pmEthBefore, "ETH left the pool to the trader");
    }

    function test_nativeEth_sellingEthChargedInUsdc() public {
        (uint256 usdcOut, uint256 charge) = _sellEth(4 ether); // ~-80 bps: charged in USDC, the output
        assertGt(charge, 0);
        assertGt(usdcOut, 0);
        assertEq(usdc.balanceOf(address(hook)), 0);
    }
}
