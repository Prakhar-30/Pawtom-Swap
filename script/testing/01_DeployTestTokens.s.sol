// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/console2.sol";
import {Script} from "forge-std/Script.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";

/// @notice Testnet only: deploys two 18-decimal test tokens and mints 10M of each to the broadcasting wallet.
/// @dev Anyone can mint these tokens. Use them on Unichain Sepolia (or a local fork) to try the Pawtom pool, then
///      export the printed addresses as TOKEN0 / TOKEN1.
contract DeployTestTokensScript is Script {
    function run() external returns (MockERC20 tokenA, MockERC20 tokenB) {
        require(block.chainid != 1 && block.chainid != 130, "test tokens are for testnets only");

        address[] memory wallets = vm.getWallets();
        address recipient = wallets.length > 0 ? wallets[0] : msg.sender;

        vm.startBroadcast();
        tokenA = new MockERC20("Pawtom Test Ether", "ptETH", 18);
        tokenB = new MockERC20("Pawtom Test Dollar", "ptUSD", 18);
        tokenA.mint(recipient, 10_000_000e18);
        tokenB.mint(recipient, 10_000_000e18);
        vm.stopBroadcast();

        console2.log("TOKEN0 (ptETH)", address(tokenA));
        console2.log("TOKEN1 (ptUSD)", address(tokenB));
    }
}
