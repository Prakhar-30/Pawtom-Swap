// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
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
}
