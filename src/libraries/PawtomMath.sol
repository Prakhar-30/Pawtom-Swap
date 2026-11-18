// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

/// @title PawtomMath
/// @notice Pure 1e18 fixed-point maths for the Pawtom collapse charge.
/// @dev All log-price quantities (u, mu_c, w, z) are natural-log units scaled by 1e18.
///
///      K(d)  = 1 - exp(-d^2 / 2w^2)                         (decoherence kernel, 1 - Born fidelity)
///      intK  = integral of K from a to b
///            = (b - a) - w * sqrt(pi/2) * (erf(b / (w*sqrt2)) - erf(a / (w*sqrt2)))
///      awayInt = intK over the part of a price path that moves away from mu_c beyond the dead zone z.
library PawtomMath {
    error ZeroWidth();

    int256 internal constant WAD = 1e18;

    // Abramowitz & Stegun 7.1.26 constants (|error| < 1.5e-7).
    int256 internal constant P = 327591100000000000;
    int256 internal constant A1 = 254829592000000000;
    int256 internal constant A2 = -284496736000000000;
    int256 internal constant A3 = 1421413741000000000;
    int256 internal constant A4 = -1453152027000000000;
    int256 internal constant A5 = 1061405429000000000;

    int256 internal constant SQRT2 = 1414213562373095049; // sqrt(2)
    int256 internal constant SQRT_PI_OVER_2 = 1253314137315500251; // sqrt(pi/2)

    /// @dev Beyond |x| = 10, 1 - erf(x) < 3e-45, i.e. erf is exactly +-1 at 1e18 precision.
    int256 internal constant ERF_SATURATION = 10e18;

    /// @notice Error function, A&S 7.1.26, odd-symmetric by construction.
    function erf(int256 x) internal pure returns (int256) {
        // A&S coefficients sum to 1.000000001, so the raw formula gives erf(0) = -1e-9; pin it to exactly 0.
        if (x == 0) return 0;
        int256 ax = x < 0 ? -x : x;
        if (ax >= ERF_SATURATION) return x < 0 ? -WAD : WAD;

        // Every intermediate is bounded (0 < ax < 10e18, 0 < t <= 1e18, |poly| < 2e18, exp <= 1e18), far from int256
        // limits, so overflow checks are pure overhead here.
        unchecked {
            // t = 1 / (1 + p|x|)
            int256 t = (WAD * WAD) / (WAD + (P * ax) / WAD);
            // Horner: t * (a1 + t * (a2 + t * (a3 + t * (a4 + t * a5))))
            int256 poly = A4 + (A5 * t) / WAD;
            poly = A3 + (poly * t) / WAD;
            poly = A2 + (poly * t) / WAD;
            poly = A1 + (poly * t) / WAD;
            poly = (poly * t) / WAD;

            int256 r = WAD - (poly * FixedPointMathLib.expWad(-((ax * ax) / WAD))) / WAD;
            return x < 0 ? -r : r;
        }
    }

    /// @notice Integral of K(x) = 1 - exp(-x^2/2w^2) over [a, b] (requires a <= b, 0 <= a).
    /// @dev Clamped to [0, b - a] so approximation error can never make the charge negative or exceed the cap.
    function intK(int256 a, int256 b, int256 w) internal pure returns (int256 r) {
        if (w <= 0) revert ZeroWidth();
        if (b <= a) return 0;
        // Bounded: |a|, |b| < 200e18 (log-prices are within +-89), 0 < w <= 100e18 (validated by the hook), so the
        // largest product, w * sqrt(pi/2) * dErf, is below 3e56 — far from int256 limits.
        unchecked {
            int256 s = (w * SQRT2) / WAD;
            if (s == 0) s = 1;
            int256 dErf = erf((b * WAD) / s) - erf((a * WAD) / s);
            r = (b - a) - (w * SQRT_PI_OVER_2 * dErf) / (WAD * WAD);
            if (r < 0) r = 0;
            else if (r > b - a) r = b - a;
        }
    }

    /// @notice Charged ("away") part of the path u0 -> u1 relative to the collapse point mc.
    /// @param u0 log-price before the trade
    /// @param u1 log-price after the trade
    /// @param mc collapse point mu_c (log-price at the block's measurement)
    /// @param w  wave-packet width (k_w * sigma_block)
    /// @param z  Heisenberg dead zone (k_z * f0)
    function awayInt(int256 u0, int256 u1, int256 mc, int256 w, int256 z) internal pure returns (int256) {
        int256 a = u0 - mc;
        int256 b = u1 - mc;
        if (b > a) {
            int256 lo = a > z ? a : z;
            return b > lo ? intK(lo - z, b - z, w) : int256(0);
        } else {
            int256 hi = a < -z ? a : -z;
            return hi > b ? intK(-hi - z, -b - z, w) : int256(0);
        }
    }
}
