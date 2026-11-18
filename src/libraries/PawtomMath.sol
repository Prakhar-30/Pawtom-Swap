// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

/// @title PawtomMath
/// @notice 1e18 fixed-point maths for the collapse charge. K(d) = 1 - exp(-d^2 / 2w^2) and
///         intK(a, b) = (b - a) - w * sqrt(pi/2) * (erf(b / (w * sqrt2)) - erf(a / (w * sqrt2))).
library PawtomMath {
    error ZeroWidth();

    int256 internal constant WAD = 1e18;

    // Abramowitz & Stegun 7.1.26 (|error| < 1.5e-7).
    int256 internal constant P = 327591100000000000;
    int256 internal constant A1 = 254829592000000000;
    int256 internal constant A2 = -284496736000000000;
    int256 internal constant A3 = 1421413741000000000;
    int256 internal constant A4 = -1453152027000000000;
    int256 internal constant A5 = 1061405429000000000;

    int256 internal constant SQRT2 = 1414213562373095049;
    int256 internal constant SQRT_PI_OVER_2 = 1253314137315500251;
    int256 internal constant ERF_SATURATION = 10e18; // 1 - erf(10) < 3e-45

    /// @notice Error function (A&S 7.1.26), odd-symmetric, erf(0) = 0.
    function erf(int256 x) internal pure returns (int256) {
        if (x == 0) return 0; // the A&S coefficients sum to 1.000000001
        int256 ax = x < 0 ? -x : x;
        if (ax >= ERF_SATURATION) return x < 0 ? -WAD : WAD;

        // 0 < ax < 10e18 and 0 < t <= 1e18 keep every product far below 2^255.
        unchecked {
            int256 t = (WAD * WAD) / (WAD + (P * ax) / WAD);
            int256 poly = A4 + (A5 * t) / WAD;
            poly = A3 + (poly * t) / WAD;
            poly = A2 + (poly * t) / WAD;
            poly = A1 + (poly * t) / WAD;
            poly = (poly * t) / WAD;
            int256 r = WAD - (poly * FixedPointMathLib.expWad(-((ax * ax) / WAD))) / WAD;
            return x < 0 ? -r : r;
        }
    }

    /// @notice Integral of K over [a, b], clamped to [0, b - a] so approximation error never makes it negative.
    /// @dev Requires |a|, |b| < 2^120 and w < 2^80. PawtomHook passes log-price distances (< 200e18) and
    ///      w <= kW * sigma * sqrt(T) < 6e21.
    function intK(int256 a, int256 b, int256 w) internal pure returns (int256 r) {
        if (w <= 0) revert ZeroWidth();
        if (b <= a) return 0;
        unchecked {
            int256 s = (w * SQRT2) / WAD;
            if (s == 0) s = 1;
            int256 dErf = erf((b * WAD) / s) - erf((a * WAD) / s);
            r = (b - a) - (w * SQRT_PI_OVER_2 * dErf) / (WAD * WAD);
            if (r < 0) r = 0;
            else if (r > b - a) r = b - a;
        }
    }

    /// @notice intK over the part of the path u0 -> u1 that moves away from mc beyond the dead zone z.
    /// @param mc reference log-price mu_c
    /// @param w  packet width
    /// @param z  dead zone half-width
    function awayInt(int256 u0, int256 u1, int256 mc, int256 w, int256 z) internal pure returns (int256) {
        int256 a = u0 - mc;
        int256 b = u1 - mc;
        if (b > a) {
            int256 lo = a > z ? a : z;
            return b > lo ? intK(lo - z, b - z, w) : int256(0);
        }
        int256 hi = a < -z ? a : -z;
        return hi > b ? intK(-hi - z, -b - z, w) : int256(0);
    }
}
