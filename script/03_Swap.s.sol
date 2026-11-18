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

        // A charge is donated by the hook in the swap (the PoolManager's Donate, sender = hook) or, when the swap left
        // no liquidity in range, held (the hook's ChargeHeld).
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 donateSig = keccak256("Donate(bytes32,address,uint256,uint256)");
        for (uint256 i; i < logs.length; i++) {
            Vm.Log memory l = logs[i];
            bool donated = l.emitter == address(poolManager) && l.topics[0] == donateSig
                && address(uint160(uint256(l.topics[2]))) == address(poolKey.hooks);
            bool held = l.emitter == address(poolKey.hooks) && l.topics[0] == PawtomHook.ChargeHeld.selector;
            if (donated || held) {
                (uint256 a0, uint256 a1) = abi.decode(l.data, (uint256, uint256));
                console2.log(held ? "collapse charge (held)" : "collapse charge (donated to LPs)", a0 + a1);
            }
        }
    }
}
