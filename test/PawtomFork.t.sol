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
        nextBlock(1);
    }

    function test_fork_usesCanonicalDeployment() public view {
        assertEq(address(poolManager), 0x00B036B58a818B1BC34d502D3fE730Db729e62AC);
        assertEq(address(positionManager), 0xf969Aee60879C54bAAed9F3eD26147Db216Fd664);
    }

    function test_fork_continuationChargedQuotedAndAgainstFree() public {
        swapExactIn(hookKey, false, ARB);
        swapExactIn(plainKey, false, ARB);
        nextBlock(1);
        (uint256 quoted,) = quoter.quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams({
                poolKey: hookKey, zeroForOne: false, exactAmount: uint128(ARB), hookData: ""
            })
        );
        (uint256 hookOut, uint256 momentum,) = chargedSwapExactIn(false, ARB);
        (, uint256 plainOut) = swapExactIn(plainKey, false, ARB);
        assertEq(quoted, hookOut, "quote == settlement");
        assertGt(momentum, 0, "continues the measured move");
        assertEq(hookOut + momentum, plainOut, "the charge is the only difference to a plain pool");

        nextBlock(1);
        (, uint256 m2, uint256 p2) = chargedSwapExactIn(true, 10e18);
        assertEq(m2 + p2, 0, "against the measured move: LP fee only");
    }

    function test_fork_gasOverhead() public {
        // Warm both pools in both directions so every fee-growth slot is non-zero, as on a live pool.
        for (uint256 i; i < 2; i++) {
            swapExactIn(hookKey, i == 0, ARB);
            swapExactIn(plainKey, i == 0, ARB);
            nextBlock(1);
        }
        swapExactIn(hookKey, true, ARB);
        swapExactIn(plainKey, true, ARB);
        nextBlock(1);
        uint256 g = gasleft();
        swapExactIn(plainKey, true, ARB);
        uint256 plainFirst = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, true, ARB); // measures, continues the down-move: charged
        uint256 hookFirst = g - gasleft();
        g = gasleft();
        swapExactIn(plainKey, false, 10e18);
        uint256 plainAgainst = g - gasleft();
        g = gasleft();
        swapExactIn(hookKey, false, 10e18); // against the move: uncharged
        uint256 hookAgainst = g - gasleft();
        emit log_named_uint("unichain sepolia: plain swap", plainFirst);
        emit log_named_uint(
            "unichain sepolia: overhead, first swap in block (measure + charge)", hookFirst - plainFirst
        );
        emit log_named_uint("unichain sepolia: overhead, uncharged swap", hookAgainst - plainAgainst);
        assertLt(hookFirst - plainFirst, 55_000);
        assertLt(hookAgainst - plainAgainst, 15_000);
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
        nextBlock(1);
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
        (uint256 m, uint256 p) = _parseCharge(vm.getRecordedLogs());
        charge = m + p;
    }

    function test_fork_ethUsdc_continuationPaysAgainstDoesNot() public {
        emit log_named_uint("live ETH/USDC in-range liquidity", liveLiquidity);
        // Block 1: an arbitrage pushes the pool up ~3 bps (a CEX move). Block 2: arbitrage continuing it pays the
        // momentum charge; a retail sell against it pays only the LP fee. Sized by price impact, not dollars.
        _buyEth(hookKey, _usdcForMove(30));
        _buyEth(plainKey, _usdcForMove(30));
        nextBlock(1);
        uint256 contIn = _usdcForMove(20);
        (uint256 hookOut, uint256 charge) = _buyEth(hookKey, contIn);
        (uint256 plainOut,) = _buyEth(plainKey, contIn);
        assertGt(charge, 0);
        assertEq(hookOut + charge, plainOut, "charge is the only difference to a plain pool");
        uint256 chargeBps = charge * 10_000 * 1e4 / plainOut; // 1e-4 bps
        emit log_named_decimal_uint("continuation charge (bps of output)", chargeBps, 4);
        assertLe(chargeBps, 2.0001e4, "never above the 2 bps cap");

        nextBlock(1);
        vm.recordLogs();
        swapRouter.swapExactTokensForTokens{value: 0.1 ether}({
            amountIn: 0.1 ether,
            amountOutMin: 0,
            zeroForOne: true,
            poolKey: hookKey,
            hookData: Constants.ZERO_BYTES,
            receiver: address(this),
            deadline: block.timestamp + 1
        });
        (uint256 m, uint256 p) = _parseCharge(vm.getRecordedLogs());
        assertEq(m + p, 0, "a sell against the measured up-move pays only the LP fee");
    }

    receive() external payable {}
}
