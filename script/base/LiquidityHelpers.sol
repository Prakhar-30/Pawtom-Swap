// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "forge-std/interfaces/IERC20.sol";

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {CurrencyLibrary, Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-core/test/utils/LiquidityAmounts.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

import {BaseScript} from "./BaseScript.sol";

contract LiquidityHelpers is BaseScript {
    using CurrencyLibrary for Currency;

    struct Position {
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        uint256 amount0Max;
        uint256 amount1Max;
    }

    /// @dev A position centred on `sqrtPriceX96`, `rangeSpacings` tick spacings either side, sized from token amounts.
    function _planPosition(
        PoolKey memory poolKey,
        uint160 sqrtPriceX96,
        uint256 amount0,
        uint256 amount1,
        int24 rangeSpacings
    ) internal pure returns (Position memory pos) {
        int24 currentTick = TickMath.getTickAtSqrtPrice(sqrtPriceX96);
        pos.tickLower = truncateTickSpacing(currentTick - rangeSpacings * poolKey.tickSpacing, poolKey.tickSpacing);
        pos.tickUpper = truncateTickSpacing(currentTick + rangeSpacings * poolKey.tickSpacing, poolKey.tickSpacing);
        pos.liquidity = LiquidityAmounts.getLiquidityForAmounts(
            sqrtPriceX96,
            TickMath.getSqrtPriceAtTick(pos.tickLower),
            TickMath.getSqrtPriceAtTick(pos.tickUpper),
            amount0,
            amount1
        );
        // slippage limits
        pos.amount0Max = amount0 + 1;
        pos.amount1Max = amount1 + 1;
    }

    /// @dev A full-range position (min to max usable tick), sized from token amounts.
    function _planFullRange(PoolKey memory poolKey, uint160 sqrtPriceX96, uint256 amount0, uint256 amount1)
        internal
        pure
        returns (Position memory pos)
    {
        pos.tickLower = TickMath.minUsableTick(poolKey.tickSpacing);
        pos.tickUpper = TickMath.maxUsableTick(poolKey.tickSpacing);
        pos.liquidity = LiquidityAmounts.getLiquidityForAmounts(
            sqrtPriceX96,
            TickMath.getSqrtPriceAtTick(pos.tickLower),
            TickMath.getSqrtPriceAtTick(pos.tickUpper),
            amount0,
            amount1
        );
        pos.amount0Max = amount0 + 1;
        pos.amount1Max = amount1 + 1;
    }

    /// @dev Calldata for PositionManager.modifyLiquidities minting `pos` to `recipient`.
    function _mintCall(PoolKey memory poolKey, Position memory pos, address recipient, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        (bytes memory actions, bytes[] memory mintParams) = _mintLiquidityParams(
            poolKey, pos.tickLower, pos.tickUpper, pos.liquidity, pos.amount0Max, pos.amount1Max, recipient, ""
        );
        return
            abi.encodeWithSelector(
                positionManager.modifyLiquidities.selector, abi.encode(actions, mintParams), deadline
            );
    }

    function _mintLiquidityParams(
        PoolKey memory poolKey,
        int24 _tickLower,
        int24 _tickUpper,
        uint256 liquidity,
        uint256 amount0Max,
        uint256 amount1Max,
        address recipient,
        bytes memory hookData
    ) internal pure returns (bytes memory, bytes[] memory) {
        bytes memory actions = abi.encodePacked(
            uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR), uint8(Actions.SWEEP), uint8(Actions.SWEEP)
        );

        bytes[] memory params = new bytes[](4);
        params[0] = abi.encode(poolKey, _tickLower, _tickUpper, liquidity, amount0Max, amount1Max, recipient, hookData);
        params[1] = abi.encode(poolKey.currency0, poolKey.currency1);
        params[2] = abi.encode(poolKey.currency0, recipient);
        params[3] = abi.encode(poolKey.currency1, recipient);

        return (actions, params);
    }

    /// @dev Approve the PositionManager (through Permit2) to pull each ERC-20 side of the pool. Works from the
    ///      sorted pool currencies, so it is correct whichever order TOKEN0 / TOKEN1 were given in.
    function tokenApprovals(PoolKey memory poolKey) public {
        _approve(poolKey.currency0);
        _approve(poolKey.currency1);
    }

    function _approve(Currency currency) private {
        if (currency.isAddressZero()) return;
        address token = Currency.unwrap(currency);
        IERC20(token).approve(address(permit2), type(uint256).max);
        permit2.approve(token, address(positionManager), type(uint160).max, type(uint48).max);
    }

    function truncateTickSpacing(int24 tick, int24 tickSpacing) internal pure returns (int24) {
        /// forge-lint: disable-next-line(divide-before-multiply)
        return ((tick / tickSpacing) * tickSpacing);
    }
}
