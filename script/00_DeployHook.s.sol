// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/console2.sol";
import {HookMiner} from "@uniswap/v4-periphery/src/utils/HookMiner.sol";

import {BaseScript} from "./base/BaseScript.sol";
import {PawtomConfig} from "./base/PawtomConfig.sol";

import {PawtomHook} from "../src/PawtomHook.sol";

/// @notice Mines a CREATE2 salt that gives an address with the hook's permission flags, and deploys PawtomHook
///         with the recommended ETH/USDC 5 bps parameters as its defaults.
/// @dev Env: HOOK_OWNER (optional, defaults to the deployer) may set per-pool params before a pool is initialised.
///      ETH_CURRENCY (optional, default 1): which currency of the default pools is ETH or WETH, for the priority
///      charge: 0 (native ETH), 1 (WETH sorting after the stablecoin, as on the Unichain Sepolia test tokens), or 2
///      (no ETH side: priority charge off).
contract DeployHookScript is BaseScript {
    function run() public returns (PawtomHook hook) {
        address owner = vm.envOr("HOOK_OWNER", deployerAddress);
        PawtomHook.Params memory params = PawtomConfig.ethUsdc5bps(uint8(vm.envOr("ETH_CURRENCY", uint256(1))));

        bytes memory constructorArgs = abi.encode(poolManager, owner, params);
        (address hookAddress, bytes32 salt) =
            HookMiner.find(CREATE2_FACTORY, PawtomConfig.FLAGS, type(PawtomHook).creationCode, constructorArgs);

        // Deploy through the deterministic CREATE2 deployer explicitly (calldata = salt ++ initcode), rather than
        // relying on Foundry to route `new X{salt: ...}` through it, which it does not do on every setup.
        vm.startBroadcast();
        (bool ok, bytes memory ret) =
            CREATE2_FACTORY.call(abi.encodePacked(salt, type(PawtomHook).creationCode, constructorArgs));
        vm.stopBroadcast();

        require(ok && ret.length == 20, "DeployHookScript: CREATE2 deployment failed");
        hook = PawtomHook(address(bytes20(ret)));
        require(address(hook) == hookAddress, "DeployHookScript: hook address mismatch");
        console2.log("PawtomHook deployed at", address(hook));
        console2.log("owner", owner);
    }
}
