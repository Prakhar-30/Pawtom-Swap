// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PawtomMath} from "../src/libraries/PawtomMath.sol";

contract PawtomMathTest is Test {
    uint256 constant WAD = 1e18;

    // ------------------------------------------------------------------
    // kernel K(x) = 1 - exp(-x^2 / 2w^2)
    // ------------------------------------------------------------------

    function test_kernel_knownValues() public pure {
        assertEq(PawtomMath.kernel(0, 1e14), 0);
        // x = w: 1 - e^-0.5 = 0.393469340287366576
        assertApproxEqAbs(PawtomMath.kernel(1e14, 1e14), 393469340287366576, 10);
        // x = 2w: 1 - e^-2 = 0.864664716763387308
        assertApproxEqAbs(PawtomMath.kernel(2e14, 1e14), 864664716763387308, 10);
        // x = 0.5w: 1 - e^-0.125 = 0.117503097415404
        assertApproxEqAbs(PawtomMath.kernel(0.5e14, 1e14), 117503097415404000, 1e3);
        assertEq(PawtomMath.kernel(20e14, 1e14), WAD, "saturates exactly");
        assertEq(PawtomMath.kernel(1, 0), WAD, "zero width: any move is information");
        assertEq(PawtomMath.kernel(type(uint256).max, 1), WAD);
    }

    function testFuzz_kernel_boundedAndMonotone(uint256 x, uint256 dx, uint256 w) public pure {
        // Over the whole domain: never reverts, never above 1, never decreasing in x.
        dx = bound(dx, 0, type(uint256).max - x);
        uint256 k1 = PawtomMath.kernel(x, w);
        uint256 k2 = PawtomMath.kernel(x + dx, w);
        assertLe(k1, WAD);
        assertLe(k1, k2, "non-decreasing in x");
    }

    function testFuzz_kernel_decreasingInWidth(uint256 x, uint256 w, uint256 dw) public pure {
        x = bound(x, 1, 1e18);
        w = bound(w, 1e10, 1e18);
        dw = bound(dw, 0, 1e18);
        assertGe(PawtomMath.kernel(x, w), PawtomMath.kernel(x, w + dw), "wider packet: smaller charge");
    }

    // ------------------------------------------------------------------
    // ethTo: an ETH amount in the pool's other currency
    // ------------------------------------------------------------------

    function test_ethTo_priceOne() public pure {
        uint160 one = 79228162514264337593543950336; // 2^96
        assertEq(PawtomMath.ethTo(1e18, one, true), 1e18);
        assertEq(PawtomMath.ethTo(1e18, one, false), 1e18);
    }

    function test_ethTo_priceFour() public pure {
        uint160 two = 158456325028528675187087900672; // sqrt(4) * 2^96: 4 token1 per token0
        assertEq(PawtomMath.ethTo(1e18, two, true), 4e18, "ETH is token0: 1 ETH = 4 token1");
        assertEq(PawtomMath.ethTo(1e18, two, false), 0.25e18, "ETH is token1: 1 ETH = 0.25 token0");
    }

    /// @dev The hook clamps ETH amounts to 2^120; at that size the conversion never overflows at any valid price.
    function testFuzz_ethTo_neverOverflowsBelowClamp(uint256 eth, uint160 sqrtP, bool ethIs0) public pure {
        eth = bound(eth, 0, 2 ** 120);
        sqrtP = uint160(bound(sqrtP, TickMath.MIN_SQRT_PRICE, TickMath.MAX_SQRT_PRICE - 1));
        PawtomMath.ethTo(eth, sqrtP, ethIs0);
    }
}
