// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {PawtomMath} from "../src/libraries/PawtomMath.sol";

/// @dev External wrapper so `vm.expectRevert` and gas measurement work on library calls.
contract PawtomMathHarness {
    function erf(int256 x) external pure returns (int256) {
        return PawtomMath.erf(x);
    }

    function intK(int256 a, int256 b, int256 w) external pure returns (int256) {
        return PawtomMath.intK(a, b, w);
    }

    function awayInt(int256 u0, int256 u1, int256 mc, int256 w, int256 z) external pure returns (int256) {
        return PawtomMath.awayInt(u0, u1, mc, w, z);
    }
}

contract PawtomMathTest is Test {
    int256 constant WAD = 1e18;
    PawtomMathHarness h;

    function setUp() public {
        h = new PawtomMathHarness();
    }

    // ------------------------------------------------------------------
    // erf
    // ------------------------------------------------------------------

    function test_erf_knownValues() public view {
        // A&S 7.1.26 max abs error 1.5e-7; allow 2e-7 for fixed-point rounding.
        uint256 tol = 2e11;
        assertApproxEqAbs(h.erf(0), 0, tol);
        assertApproxEqAbs(h.erf(0.1e18), 112462916018284892, tol);
        assertApproxEqAbs(h.erf(0.5e18), 520499877813046537, tol);
        assertApproxEqAbs(h.erf(1e18), 842700792949714869, tol);
        assertApproxEqAbs(h.erf(1.5e18), 966105146475310713, tol);
        assertApproxEqAbs(h.erf(2e18), 995322265018952734, tol);
        assertApproxEqAbs(h.erf(3e18), 999977909503001415, tol);
        assertEq(h.erf(50e18), WAD);
        assertEq(h.erf(-50e18), -WAD);
    }

    function testFuzz_erf_oddSymmetry(int256 x) public view {
        x = bound(x, -1e30, 1e30);
        assertEq(h.erf(-x), -h.erf(x));
    }

    function testFuzz_erf_bounded(int256 x) public view {
        x = bound(x, -1e30, 1e30);
        int256 e = h.erf(x);
        assertLe(e, WAD);
        assertGe(e, -WAD);
    }

    // ------------------------------------------------------------------
    // Reference vectors from the product overview (mu_c = 0)
    // ------------------------------------------------------------------

    function _checkVector(int256 u0, int256 u1, int256 w, int256 z, int256 wantA, int256 wantK) internal view {
        int256 a = h.awayInt(u0, u1, 0, w, z);
        if (wantA == 0) {
            assertEq(a, 0, "awayInt should be zero");
            return;
        }
        assertApproxEqRel(uint256(a), uint256(wantA), 1e12, "awayInt"); // 1e-6 relative
        int256 du = u1 > u0 ? u1 - u0 : u0 - u1;
        int256 avgK = a * WAD / du;
        assertApproxEqRel(uint256(avgK), uint256(wantK), 1e12, "avgK");
    }

    function test_referenceVectors() public view {
        _checkVector(0, 0.004e18, 0.0007e18, 0, 0.0031226801e18, 0.78067003e18);
        _checkVector(0, 0.004e18, 0.0007e18, 0.0005e18, 0.0026226806e18, 0.65567015e18);
        _checkVector(0.004e18, 0.001e18, 0.0007e18, 0.0005e18, 0, 0);
        _checkVector(0, -0.006e18, 0.0007e18, 0.00045e18, 0.0046726801e18, 0.77878002e18);
        _checkVector(0.002e18, -0.002e18, 0.0007e18, 0.00045e18, 0.0006962003e18, 0.17405007e18);
        _checkVector(0, 0.0004e18, 0.0007e18, 0.00045e18, 0, 0);
    }

    // ------------------------------------------------------------------
    // intK
    // ------------------------------------------------------------------

    function testFuzz_intK_nonNegativeAndBounded(int256 a, int256 len, int256 w) public view {
        w = bound(w, 1e10, 1e17);
        a = bound(a, 0, 1e18);
        len = bound(len, 0, 1e18);
        int256 r = h.intK(a, a + len, w);
        assertGe(r, 0);
        assertLe(r, len);
    }

    function testFuzz_intK_monotoneInB(int256 a, int256 l1, int256 l2, int256 w) public view {
        w = bound(w, 1e10, 1e17);
        a = bound(a, 0, 1e18);
        l1 = bound(l1, 0, 1e18);
        l2 = bound(l2, l1, 1e18);
        int256 r1 = h.intK(a, a + l1, w);
        int256 r2 = h.intK(a, a + l2, w);
        // A&S erf is smooth but not exact: allow its absolute error (1.5e-7 * w * sqrt(pi/2) * 2).
        int256 tol = w * 4e11 / WAD + 1;
        assertGe(r2 + tol, r1);
    }

    function test_intK_farTailIsLinear() public view {
        // Far from mu_c, K -> 1 so the integral equals the path length.
        int256 w = 0.0007e18;
        assertApproxEqAbs(h.intK(0.1e18, 0.2e18, w), 0.1e18, 1);
    }

    function test_intK_revertsOnZeroWidth() public {
        vm.expectRevert(PawtomMath.ZeroWidth.selector);
        h.intK(0, 1e15, 0);
    }

    // ------------------------------------------------------------------
    // awayInt
    // ------------------------------------------------------------------

    function testFuzz_awayInt_towardMuIsZero(int256 mc, int256 a, int256 frac, int256 w, int256 z) public view {
        mc = bound(mc, -50e18, 50e18);
        a = bound(a, -1e18, 1e18);
        frac = bound(frac, 0, WAD); // end point lies between start and mu_c
        w = bound(w, 1e10, 1e17);
        z = bound(z, 0, 1e16);
        int256 b = a * frac / WAD;
        assertEq(h.awayInt(mc + a, mc + b, mc, w, z), 0);
    }

    function testFuzz_awayInt_insideDeadZoneIsZero(int256 mc, int256 a, int256 b, int256 w, int256 z) public view {
        mc = bound(mc, -50e18, 50e18);
        z = bound(z, 0, 1e16);
        w = bound(w, 1e10, 1e17);
        a = bound(a, -z, z);
        b = bound(b, -z, z);
        assertEq(h.awayInt(mc + a, mc + b, mc, w, z), 0);
    }

    function testFuzz_awayInt_mirrorSymmetric(int256 a, int256 b, int256 w, int256 z) public view {
        a = bound(a, -1e17, 1e17);
        b = bound(b, -1e17, 1e17);
        w = bound(w, 1e10, 1e17);
        z = bound(z, 0, 1e16);
        assertEq(h.awayInt(a, b, 0, w, z), h.awayInt(-a, -b, 0, w, z));
    }

    function testFuzz_awayInt_additive(int256 a, int256 m, int256 b, int256 w, int256 z) public view {
        // Splitting one monotone path at any midpoint gives the same total (split-proofness at the math level).
        w = bound(w, 1e12, 1e17);
        z = bound(z, 0, 1e16);
        a = bound(a, -1e17, 1e17);
        b = bound(b, a, a + 1e17);
        m = bound(m, a, b);
        int256 whole = h.awayInt(a, b, 0, w, z);
        int256 parts = h.awayInt(a, m, 0, w, z) + h.awayInt(m, b, 0, w, z);
        // A&S error enters once per evaluation of erf; allow a few multiples of it.
        assertApproxEqAbs(parts, whole, uint256(w * 1e12 / WAD) + 4);
    }

    function testFuzz_awayInt_neverExceedsPath(int256 a, int256 b, int256 mc, int256 w, int256 z) public view {
        mc = bound(mc, -50e18, 50e18);
        a = bound(a, -1e18, 1e18);
        b = bound(b, -1e18, 1e18);
        w = bound(w, 1e10, 1e17);
        z = bound(z, 0, 1e16);
        int256 r = h.awayInt(mc + a, mc + b, mc, w, z);
        int256 len = a > b ? a - b : b - a;
        assertGe(r, 0);
        assertLe(r, len);
    }
}
