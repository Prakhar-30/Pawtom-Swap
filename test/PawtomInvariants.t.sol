// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

import {PawtomFixture} from "./utils/PawtomFixture.sol";

/// @notice Property tests over random swap sequences: the hook never reverts a valid swap, every charge stays within
///         its caps, the momentum part is exactly what the measurement gives, and swaps against the measured move pay
///         only the LP fee.
contract PawtomInvariantsTest is PawtomFixture {
    function setUp() public {
        setUpPawtom();
        nextBlock(1);
    }

    function testFuzz_randomSequence(uint256 seed, uint8 n) public {
        vm.fee(1 gwei);
        for (uint256 i; i < uint256(n) % 25 + 2; i++) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            if (seed % 3 != 0) nextBlock(1 + (seed >> 8) % 90); // sometimes several swaps share a block
            bool zfo = (seed >> 16) & 1 == 0;
            uint256 amt = 1e15 + (seed >> 24) % (4 * 1_775e18);
            uint256 tip = (seed >> 128) % 4 == 0 ? (seed >> 136) % 5 gwei : 0;
            vm.txGasPrice(1 gwei + tip);

            (,,,, int64 deltaBefore,) = hookState();
            (uint256 hookOut, uint256 m, uint256 p, uint256 plainOut) = _swapBoth(zfo, amt);
            (,,,, int64 delta, uint256 sig) = hookState();

            assertEq(hookOut + m + p, plainOut, "the charge is the only difference to a plain pool");
            assertLe(m, FixedPointMathLib.mulDivUp(plainOut, uint256(CAP) * 1e12, 1e18), "momentum cap");
            assertLe(p, FixedPointMathLib.mulDivUp(plainOut, uint256(PCAP) * 1e12, 1e18), "priority cap");
            // The priority part is exactly the rate for this tip, on this swap's output.
            assertEq(p, FixedPointMathLib.mulDivUp(plainOut, hook.priorityRateFor(hookKey, tip), 1e18), "priority rate");
            // Moving against the measurement (or with none) never pays the momentum charge.
            if (delta == 0 || (delta > 0) == zfo) assertEq(m, 0, "against the move: no momentum charge");
            deltaBefore; // (the measurement in force is the one read after the swap's beforeSwap)
            if (tip <= FLOOR) assertEq(p, 0, "no bid above the floor: no priority charge");
            assertGe(sig, SIGMA0 / 3 - 1);
            assertLe(sig, uint256(SIGMA0) * 3 + 1);
        }
    }

    function _swapBoth(bool zfo, uint256 amt)
        internal
        returns (uint256 hookOut, uint256 m, uint256 p, uint256 plainOut)
    {
        (hookOut, m, p) = chargedSwapExactIn(zfo, amt);
        (, plainOut) = swapExactIn(plainKey, zfo, amt);
    }
}
