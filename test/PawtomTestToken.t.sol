// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";

import {PawtomTestToken} from "../script/testing/PawtomTestToken.sol";

contract PawtomTestTokenTest is Test {
    PawtomTestToken usdc;
    address owner = makeAddr("owner");
    address alice = makeAddr("alice");

    function setUp() public {
        vm.warp(1_800_000_000);
        usdc = new PawtomTestToken("Pawtom USD Coin", "USDC", 6, 30_000e6, owner);
    }

    function test_metadata() public view {
        assertEq(usdc.name(), "Pawtom USD Coin");
        assertEq(usdc.symbol(), "USDC");
        assertEq(usdc.decimals(), 6);
        assertEq(usdc.owner(), owner);
        assertEq(usdc.faucetAmount(), 30_000e6);
    }

    function test_ownerMints() public {
        vm.prank(owner);
        usdc.mint(alice, 1e30);
        assertEq(usdc.balanceOf(alice), 1e30);
    }

    function test_onlyOwnerMints() public {
        vm.prank(alice);
        vm.expectRevert(PawtomTestToken.NotOwner.selector);
        usdc.mint(alice, 1);
    }

    function test_zeroOwnerRejected() public {
        vm.expectRevert(PawtomTestToken.NotOwner.selector);
        new PawtomTestToken("x", "x", 18, 1, address(0));
    }

    function test_faucetOncePerDay() public {
        vm.prank(alice);
        usdc.faucet();
        assertEq(usdc.balanceOf(alice), 30_000e6);

        vm.warp(block.timestamp + 1 days - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PawtomTestToken.FaucetCooldown.selector, block.timestamp + 1));
        usdc.faucet();

        vm.warp(block.timestamp + 1);
        vm.prank(alice);
        usdc.faucet();
        assertEq(usdc.balanceOf(alice), 60_000e6);
    }

    function test_faucetIsPerAddress() public {
        vm.prank(alice);
        usdc.faucet();
        vm.prank(owner);
        usdc.faucet();
        assertEq(usdc.balanceOf(owner), 30_000e6);
    }
}
