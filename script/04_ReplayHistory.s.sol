// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/console2.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager, SwapParams} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-core/test/utils/LiquidityAmounts.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

import {BaseScript} from "./base/BaseScript.sol";
import {LiquidityHelpers} from "./base/LiquidityHelpers.sol";
import {PawtomConfig} from "./base/PawtomConfig.sol";

import {PawtomHook} from "../src/PawtomHook.sol";

/// @notice Replays six years of daily ETH/USDC closes (model/history/eth_usdc_daily.csv) through a deployed
///         PawtomHook: one swap per day moves a dedicated replay pool to that day's close, with one day compressed
///         into one 1 s collapse window. Check the result with `python3 model/verify_replay.py`.
/// @dev Env:
///        HOOK          deployed PawtomHook; the broadcaster must be its owner (to set the replay parameters)
///        REPLAY_TOKEN0, REPLAY_TOKEN1, SWAP_TEST   optional: reuse tokens / router from an earlier run
///        REPLAY_FROM, REPLAY_TO   optional: step range [from, to), default all 2,190 steps; use to run in chunks
///      Run with --slow so each swap lands in a later block (a new 1 s window), as the expected values assume.
contract ReplayHistoryScript is BaseScript, LiquidityHelpers {
    using StateLibrary for IPoolManager;

    string constant CSV = "model/history/eth_usdc_daily.csv";

    function run() external {
        PawtomHook hook = PawtomHook(vm.envAddress("HOOK"));
        uint256 from = vm.envOr("REPLAY_FROM", uint256(1));
        uint256 to = vm.envOr("REPLAY_TO", uint256(2191));
        require(from >= 1 && from < to, "ReplayHistory: bad step range");

        vm.startBroadcast();
        (PoolKey memory key, PoolSwapTest swapper) = _setUp(hook);

        vm.readLine(CSV); // header
        string[] memory day0 = vm.split(vm.readLine(CSV), ",");
        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        if (sqrtP == 0) _createPool(hook, key, uint160(vm.parseUint(day0[2])));

        uint256 step;
        for (string memory line = vm.readLine(CSV); bytes(line).length > 0; line = vm.readLine(CSV)) {
            step++;
            if (step < from) continue;
            if (step >= to) break;
            string[] memory f = vm.split(line, ",");
            swapper.swap(
                key,
                SwapParams({
                    zeroForOne: vm.parseUint(f[3]) == 1,
                    amountSpecified: -1e36, // exact input, stopped by the price limit
                    sqrtPriceLimitX96: uint160(vm.parseUint(f[2]))
                }),
                PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
                ""
            );
        }
        vm.stopBroadcast();
        vm.closeFile(CSV);
        console2.log("replayed steps", from, "to", to - 1);
    }

    function _setUp(PawtomHook hook) internal returns (PoolKey memory key, PoolSwapTest swapper) {
        address t0 = vm.envOr("REPLAY_TOKEN0", address(0));
        address t1 = vm.envOr("REPLAY_TOKEN1", address(0));
        if (t0 == address(0) || t1 == address(0)) {
            MockERC20 a = new MockERC20("Pawtom Replay Ether", "prETH", 18);
            MockERC20 b = new MockERC20("Pawtom Replay Dollar", "prUSD", 18);
            a.mint(deployerAddress, 1e30);
            b.mint(deployerAddress, 1e30);
            (t0, t1) = (address(a), address(b));
            console2.log("REPLAY_TOKEN0", t0);
            console2.log("REPLAY_TOKEN1", t1);
        }
        if (t0 > t1) (t0, t1) = (t1, t0);
        key = PoolKey(
            Currency.wrap(t0), Currency.wrap(t1), PawtomConfig.LP_FEE, PawtomConfig.REPLAY_TICK_SPACING, IHooks(hook)
        );

        address router = vm.envOr("SWAP_TEST", address(0));
        if (router == address(0)) {
            swapper = new PoolSwapTest(poolManager);
            MockERC20(t0).approve(address(swapper), type(uint256).max);
            MockERC20(t1).approve(address(swapper), type(uint256).max);
            console2.log("SWAP_TEST", address(swapper));
        } else {
            swapper = PoolSwapTest(router);
        }
    }

    function _createPool(PawtomHook hook, PoolKey memory key, uint160 sqrtP0) internal {
        hook.setPoolParams(key, PawtomConfig.replayParams());
        poolManager.initialize(key, sqrtP0);

        int24 lo = TickMath.minUsableTick(key.tickSpacing);
        int24 hi = TickMath.maxUsableTick(key.tickSpacing);
        (uint256 a0, uint256 a1) = LiquidityAmounts.getAmountsForLiquidity(
            sqrtP0, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), PawtomConfig.REPLAY_LIQUIDITY
        );
        Position memory pos = Position(lo, hi, PawtomConfig.REPLAY_LIQUIDITY, a0 + 1, a1 + 1);
        bytes[] memory calls = new bytes[](1);
        calls[0] = _mintCall(key, pos, deployerAddress, block.timestamp + 3600);
        tokenApprovals(key);
        positionManager.multicall(calls);
        console2.log("replay pool created at day-0 price");
    }
}
