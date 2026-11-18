// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/console2.sol";

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {CurrencyLibrary, Currency} from "@uniswap/v4-core/src/types/Currency.sol";

import {BaseScript} from "./base/BaseScript.sol";
import {LiquidityHelpers} from "./base/LiquidityHelpers.sol";

/// @notice Creates the Pawtom pool (4.5 bps LP fee, tick spacing 10, PawtomHook) and adds a first position.
/// @dev Env: TOKEN0, TOKEN1, HOOK (required);
///      SQRT_PRICE_X96 starting price as sqrt(token1/token0) * 2^96 (default 2^96, i.e. price 1);
///      AMOUNT0, AMOUNT1 maximum token amounts for the position (default 100e18 each);
///      RANGE_SPACINGS half-width of the position in tick spacings (default 750 = +-7,500 ticks);
///      FULL_RANGE=true for a min-to-max usable tick position instead.
contract CreatePoolAndAddLiquidityScript is BaseScript, LiquidityHelpers {
    using CurrencyLibrary for Currency;

    function run() external {
        PoolKey memory poolKey = pawtomPoolKey();
        uint160 startingPrice = uint160(vm.envOr("SQRT_PRICE_X96", uint256(2 ** 96)));
        uint256 amount0 = vm.envOr("AMOUNT0", uint256(100e18));
        uint256 amount1 = vm.envOr("AMOUNT1", uint256(100e18));
        Position memory pos = vm.envOr("FULL_RANGE", false)
            ? _planFullRange(poolKey, startingPrice, amount0, amount1)
            : _planPosition(
                poolKey, startingPrice, amount0, amount1, int24(int256(vm.envOr("RANGE_SPACINGS", uint256(750))))
            );

        // Multicall: initialise the pool, then mint the position, atomically.
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encodeWithSelector(positionManager.initializePool.selector, poolKey, startingPrice, "");
        params[1] = _mintCall(poolKey, pos, deployerAddress, block.timestamp + 3600);

        // If the pool is an ETH pair, native tokens are to be transferred
        uint256 valueToPass = poolKey.currency0.isAddressZero() ? pos.amount0Max : 0;

        vm.startBroadcast();
        tokenApprovals(poolKey);
        positionManager.multicall{value: valueToPass}(params);
        vm.stopBroadcast();

        console2.log("Pawtom pool created; liquidity", pos.liquidity);
        console2.log("tickLower", int256(pos.tickLower));
        console2.log("tickUpper", int256(pos.tickUpper));
    }
}
