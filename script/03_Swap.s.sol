// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/console2.sol";
import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {CurrencyLibrary, Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";

import {BaseScript} from "./base/BaseScript.sol";

import {PawtomHook} from "../src/PawtomHook.sol";

/// @notice Exact-input swap through the Pawtom pool; logs the output and any collapse charge.
/// @dev Env: TOKEN0, TOKEN1, HOOK (required); AMOUNT_IN (default 1e18); ZERO_FOR_ONE (default true).
contract SwapScript is BaseScript {
    using CurrencyLibrary for Currency;

    function run() external {
        PoolKey memory poolKey = pawtomPoolKey();
        uint256 amountIn = vm.envOr("AMOUNT_IN", uint256(1e18));
        bool zeroForOne = vm.envOr("ZERO_FOR_ONE", true);
        Currency input = zeroForOne ? poolKey.currency0 : poolKey.currency1;

        vm.startBroadcast();
        if (!input.isAddressZero()) IERC20(Currency.unwrap(input)).approve(address(swapRouter), amountIn);

        vm.recordLogs();
        BalanceDelta delta = swapRouter.swapExactTokensForTokens{value: input.isAddressZero() ? amountIn : 0}({
            amountIn: amountIn,
            amountOutMin: 0, // demo only: accept any price impact
            zeroForOne: zeroForOne,
            poolKey: poolKey,
            hookData: new bytes(0),
            receiver: deployerAddress,
            deadline: block.timestamp + 30
        });
        vm.stopBroadcast();

        int128 out = zeroForOne ? delta.amount1() : delta.amount0();
        console2.log("amount out", uint256(int256(out)));

        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter == address(poolKey.hooks) && logs[i].topics[0] == PawtomHook.CollapseCharge.selector) {
                (, uint256 amount, uint256 avgK) = abi.decode(logs[i].data, (address, uint256, uint256));
                console2.log("collapse charge", amount);
                console2.log("average K (1e18)", avgK);
            }
        }
    }
}
