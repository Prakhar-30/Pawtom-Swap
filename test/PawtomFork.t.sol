// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "forge-std/interfaces/IERC20.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-core/test/utils/LiquidityAmounts.sol";
import {Constants} from "@uniswap/v4-core/test/utils/Constants.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IV4Quoter} from "@uniswap/v4-periphery/src/interfaces/IV4Quoter.sol";
import {V4Quoter} from "@uniswap/v4-periphery/src/lens/V4Quoter.sol";

import {EasyPosm} from "./utils/libraries/EasyPosm.sol";
import {PawtomFixture} from "./utils/PawtomFixture.sol";
import {PawtomHook} from "../src/PawtomHook.sol";

/// @notice The hook against the real Uniswap v4 deployment on Unichain Sepolia (test tokens).
///         Skipped unless UNICHAIN_SEPOLIA_RPC_URL is set, e.g. https://sepolia.unichain.org
contract PawtomForkUnichainSepoliaTest is PawtomFixture {
    uint256 constant ARB = 1_775e18; // ~ +35.5 bps on the fixture's 1M full-range liquidity
    V4Quoter quoter;

    function setUp() public {
        string memory rpc = vm.envOr("UNICHAIN_SEPOLIA_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        assertEq(block.chainid, 1301, "not Unichain Sepolia");
        setUpPawtom(); // uses the canonical PoolManager / PositionManager / router on this chain
        quoter = new V4Quoter(poolManager);
        nextWindow();
    }

    function test_fork_usesCanonicalDeployment() public view {
        assertEq(address(poolManager), 0x00B036B58a818B1BC34d502D3fE730Db729e62AC);
        assertEq(address(positionManager), 0xf969Aee60879C54bAAed9F3eD26147Db216Fd664);
    }

    function test_fork_chargeQuoteAndRetail() public {
        uint256 quoted;
        (quoted,) = quoter.quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams({
                poolKey: hookKey, zeroForOne: false, exactAmount: uint128(ARB), hookData: ""
            })
        );
        (uint256 hookOut, uint256 charge, uint256 avgK) = chargedSwapExactIn(false, ARB);
        (, uint256 plainOut) = swapExactIn(plainKey, false, ARB);
        assertEq(quoted, hookOut, "quote == settlement");
        assertEq(hookOut + charge, plainOut, "charge is the only difference to a plain pool");
        assertApproxEqAbs(avgK, 0.63e18, 0.02e18, "worked example: avgK ~ 0.63 at +35.5 bps");

        (, uint256 retailCharge,) = chargedSwapExactIn(true, 10e18);
        assertEq(retailCharge, 0, "back toward mu_c: base fee only");
    }

    function test_fork_gasOverhead() public {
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
        emit log_named_uint("unichain sepolia: plain swap gas", plainLater);
        emit log_named_uint("unichain sepolia: overhead, first swap in window", hookFirst - plainFirst);
        emit log_named_uint("unichain sepolia: overhead, later swap in window", hookLater - plainLater);
        assertLt(hookFirst - plainFirst, 30_000);
        assertLt(hookLater - plainLater, 30_000);
    }
}

/// @notice ETH/USDC on a fork of Unichain mainnet with realistic liquidity: a hook pool and a plain pool, both
///         started at the live ETH/USDC 5 bps pool's price and given its in-range liquidity (+-10% range).
///         Skipped unless UNICHAIN_RPC_URL is set, e.g. https://mainnet.unichain.org
contract PawtomForkUnichainEthUsdcTest is PawtomFixture {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using EasyPosm for IPositionManager;

    address constant USDC = 0x078D782b760474a361dDA0AF3839290b0EF57AD6;

    uint160 sqrtP0;
    uint128 liveLiquidity;

    function setUp() public {
        string memory rpc = vm.envOr("UNICHAIN_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        assertEq(block.chainid, 130, "not Unichain");
        deployArtifactsAndLabel();

        // The live ETH/USDC 5 bps v4 pool (native ETH is currency0).
        PoolKey memory live = PoolKey(Currency.wrap(address(0)), Currency.wrap(USDC), 500, 10, IHooks(address(0)));
        (sqrtP0,,,) = poolManager.getSlot0(live.toId());
        liveLiquidity = poolManager.getLiquidity(live.toId());
        require(sqrtP0 != 0 && liveLiquidity != 0, "live ETH/USDC pool not found");

        address hookAddr = address(hookFlags() ^ (0x4444 << 144));
        deployCodeTo("PawtomHook.sol:PawtomHook", abi.encode(poolManager, hookOwner, defaultParams()), hookAddr);
        hook = PawtomHook(hookAddr);

        currency0 = Currency.wrap(address(0));
        currency1 = Currency.wrap(USDC);
        hookKey = PoolKey(currency0, currency1, FEE, TICK_SPACING, IHooks(hookAddr));
        plainKey = PoolKey(currency0, currency1, FEE, TICK_SPACING, IHooks(address(0)));
        hookId = hookKey.toId();
        plainId = plainKey.toId();

        vm.deal(address(this), 1_000_000 ether);
        deal(USDC, address(this), 10_000_000_000e6);
        IERC20(USDC).approve(address(permit2), type(uint256).max);
        IERC20(USDC).approve(address(swapRouter), type(uint256).max);
        permit2.approve(USDC, address(positionManager), type(uint160).max, type(uint48).max);

        poolManager.initialize(hookKey, sqrtP0);
        (uint160 plainSqrtP,,,) = poolManager.getSlot0(plainId);
        if (plainSqrtP == 0) poolManager.initialize(plainKey, sqrtP0);
        else require(plainSqrtP == sqrtP0, "plain 4.5 bps pool already exists at another price");

        _addLiveLikeLiquidity(hookKey);
        _addLiveLikeLiquidity(plainKey);
        nextWindow();
    }

    function _addLiveLikeLiquidity(PoolKey memory key) internal {
        int24 tick = TickMath.getTickAtSqrtPrice(sqrtP0);
        int24 lo = ((tick - 953) / TICK_SPACING) * TICK_SPACING; // ~ -10%
        int24 hi = ((tick + 953) / TICK_SPACING) * TICK_SPACING; // ~ +10%
        (uint256 a0, uint256 a1) = LiquidityAmounts.getAmountsForLiquidity(
            sqrtP0, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), liveLiquidity
        );
        positionManager.mint(key, lo, hi, liveLiquidity, a0 + 1, a1 + 1, address(this), block.timestamp, "");
    }

    /// @dev USDC needed to push the price up by `tenthBps` tenths of a basis point (Delta sqrtP ~ move/2 * sqrtP).
    function _usdcForMove(uint256 tenthBps) internal view returns (uint256) {
        uint256 dSqrt = uint256(sqrtP0) * tenthBps / 200_000;
        return FullMath.mulDiv(liveLiquidity, dSqrt, 1 << 96);
    }

    function _buyEth(PoolKey memory key, uint256 usdcIn) internal returns (uint256 ethOut, uint256 charge) {
        vm.recordLogs();
        BalanceDelta d = swapRouter.swapExactTokensForTokens({
            amountIn: usdcIn,
            amountOutMin: 0,
            zeroForOne: false,
            poolKey: key,
            hookData: Constants.ZERO_BYTES,
            receiver: address(this),
            deadline: block.timestamp + 1
        });
        ethOut = uint256(int256(d.amount0()));
        (charge,) = _parseCharge(vm.getRecordedLogs());
    }

    function test_fork_ethUsdc_arbPaysRetailDoesNot() public {
        emit log_named_uint("live ETH/USDC in-range liquidity", liveLiquidity);

        // Arbitrage after a +40 bps CEX move: pushes the pool ~35.5 bps.
        uint256 arbIn = _usdcForMove(355); // 35.5 bps
        emit log_named_uint("arb size (USDC, 6 dp)", arbIn);
        (uint256 hookOut, uint256 charge) = _buyEth(hookKey, arbIn);
        (uint256 plainOut,) = _buyEth(plainKey, arbIn);
        assertGt(charge, 0);
        assertEq(hookOut + charge, plainOut, "charge is the only difference to a plain pool");
        uint256 chargeBps = charge * 10_000 * 1e4 / plainOut; // in 1e-4 bps
        emit log_named_decimal_uint("arb collapse charge (bps of output)", chargeBps, 4);
        assertApproxEqRel(chargeBps, 25.2e4, 0.05e18, "worked example: ~25 bps on top of the base fee");

        // Next window: a retail buy that moves the price 1 bp (inside the 4.5 bps dead zone) pays only the base fee.
        // Sized by price impact, not dollars: the live pool's in-range liquidity varies a lot from block to block.
        nextWindow();
        uint256 retailIn = _usdcForMove(10);
        emit log_named_uint("retail size for a 1 bp move (USDC, 6 dp)", retailIn);
        (, uint256 retailCharge) = _buyEth(hookKey, retailIn);
        assertEq(retailCharge, 0, "retail inside the dead zone pays only the base fee");
    }

    receive() external payable {}
}
