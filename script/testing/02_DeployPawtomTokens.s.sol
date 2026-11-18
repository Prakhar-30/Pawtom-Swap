// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/console2.sol";
import {Script} from "forge-std/Script.sol";

import {PawtomTestToken} from "./PawtomTestToken.sol";

/// @notice Testnet only: deploys the platform's test WETH (18 decimals) and USDC (6 decimals, like real USDC), owned
///         by the broadcaster, and mints a starting balance to it. Anyone can claim 10 WETH / 30,000 USDC a day from
///         `faucet()`.
/// @dev Env: MINT_WETH, MINT_USDC (whole tokens, default 1,000 and 3,000,000).
contract DeployPawtomTokensScript is Script {
    function run() external returns (PawtomTestToken weth, PawtomTestToken usdc) {
        require(block.chainid != 1 && block.chainid != 130, "test tokens are for testnets only");

        address[] memory wallets = vm.getWallets();
        address owner = wallets.length > 0 ? wallets[0] : msg.sender;

        vm.startBroadcast();
        weth = new PawtomTestToken("Pawtom Wrapped Ether", "WETH", 18, 10e18, owner);
        usdc = new PawtomTestToken("Pawtom USD Coin", "USDC", 6, 30_000e6, owner);
        weth.mint(owner, vm.envOr("MINT_WETH", uint256(1_000)) * 1e18);
        usdc.mint(owner, vm.envOr("MINT_USDC", uint256(3_000_000)) * 1e6);
        vm.stopBroadcast();

        console2.log("WETH", address(weth));
        console2.log("USDC", address(usdc));
        console2.log("owner", owner);
    }
}
