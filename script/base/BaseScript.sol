// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script} from "forge-std/Script.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

import {Deployers} from "test/utils/Deployers.sol";

import {PawtomConfig} from "./PawtomConfig.sol";

/// @notice Shared configuration between scripts.
/// @dev Uses the canonical Uniswap v4 deployment of the chain being targeted (Unichain Sepolia, Unichain, ...), or
///      deploys local copies on Anvil (chain 31337). Pool settings come from the environment:
///        TOKEN0, TOKEN1  the pair (either order; address(0) is native ETH)
///        HOOK            the deployed PawtomHook
///        TICK_SPACING    optional, defaults to PawtomConfig.TICK_SPACING (a second pool for the same pair)
contract BaseScript is Script, Deployers {
    address immutable deployerAddress;

    constructor() {
        // Make sure artifacts are available, either deploy or configure.
        deployArtifacts();

        deployerAddress = getDeployer();

        vm.label(address(permit2), "Permit2");
        vm.label(address(poolManager), "V4PoolManager");
        vm.label(address(positionManager), "V4PositionManager");
        vm.label(address(swapRouter), "V4SwapRouter");
    }

    /// @notice The Pawtom pool for TOKEN0 / TOKEN1 / HOOK: LP fee f0 = 4.5 bps, tick spacing 10 unless TICK_SPACING is set.
    function pawtomPoolKey() internal view returns (PoolKey memory key) {
        address a = vm.envAddress("TOKEN0");
        address b = vm.envAddress("TOKEN1");
        require(a != b, "BaseScript: TOKEN0 == TOKEN1");
        if (a > b) (a, b) = (b, a);
        key = PoolKey({
            currency0: Currency.wrap(a),
            currency1: Currency.wrap(b),
            fee: PawtomConfig.LP_FEE,
            tickSpacing: int24(vm.envOr("TICK_SPACING", int256(PawtomConfig.TICK_SPACING))),
            hooks: IHooks(vm.envAddress("HOOK"))
        });
    }

    function _etch(address target, bytes memory bytecode) internal override {
        if (block.chainid == 31337) {
            vm.rpc("anvil_setCode", string.concat('["', vm.toString(target), '",', '"', vm.toString(bytecode), '"]'));
        } else {
            revert("Unsupported etch on this network");
        }
    }

    function getDeployer() internal returns (address) {
        address[] memory wallets = vm.getWallets();

        if (wallets.length > 0) {
            return wallets[0];
        } else {
            return msg.sender;
        }
    }
}
