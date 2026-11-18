// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/console2.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {CurrencyLibrary, Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {BaseScript} from "./base/BaseScript.sol";
import {LiquidityHelpers} from "./base/LiquidityHelpers.sol";

/// @notice Adds a position to an existing Pawtom pool, centred on its current price.
/// @dev Env: TOKEN0, TOKEN1, HOOK (required); AMOUNT0, AMOUNT1 (default 1e18 each);
///      RANGE_SPACINGS half-width of the position in tick spacings (default 1000 = +-10,000 ticks).
contract AddLiquidityScript is BaseScript, LiquidityHelpers {
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;

    function run() external {
        PoolKey memory poolKey = pawtomPoolKey();
        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(poolKey.toId());
        require(sqrtPriceX96 != 0, "AddLiquidityScript: pool not initialised");

        Position memory pos = _planPosition(
            poolKey,
            sqrtPriceX96,
            vm.envOr("AMOUNT0", uint256(1e18)),
            vm.envOr("AMOUNT1", uint256(1e18)),
            int24(int256(vm.envOr("RANGE_SPACINGS", uint256(1000))))
        );

        bytes[] memory params = new bytes[](1);
        params[0] = _mintCall(poolKey, pos, deployerAddress, block.timestamp + 60);

        // If the pool is an ETH pair, native tokens are to be transferred
        uint256 valueToPass = poolKey.currency0.isAddressZero() ? pos.amount0Max : 0;

        vm.startBroadcast();
        tokenApprovals(poolKey);
        positionManager.multicall{value: valueToPass}(params);
        vm.stopBroadcast();

        console2.log("Liquidity added", pos.liquidity);
    }
}
