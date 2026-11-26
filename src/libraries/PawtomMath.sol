// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";

/// @title PawtomMath
/// @notice 1e18 fixed-point maths for the Pawtom v7 charges.
library PawtomMath {
    uint256 internal constant WAD = 1e18;
    uint256 internal constant Q96 = 0x1000000000000000000000000;
    /// @dev Beyond this exponent (1e18), exp(-e) is below 1e-18 and the kernel is exactly 1.
    uint256 internal constant SATURATION = 42e18;

    /// @notice The measurement kernel K(x) = 1 - exp(-x^2 / 2w^2) for x > 0, else 0 (1e18 fixed point).
    /// @dev Monotone non-decreasing in x, 0 at x = 0, and exactly 1e18 once x is about 9.2 w or more. Defined for
    ///      every x and w (w = 0 is a zero-width packet: any x > 0 gives 1e18); it never reverts.
    function kernel(uint256 x, uint256 w) internal pure returns (uint256) {
        if (x == 0) return 0;
        // At x >= 10 w the exponent is >= 50: saturated. Below, r = x / w < 10 (1e18) and e = r^2 / 2 < 5e37.
        if (w == 0 || x / w >= 10) return WAD;
        uint256 r = FullMath.mulDiv(x, WAD, w);
        uint256 e = r * r / (2 * WAD);
        if (e >= SATURATION) return WAD;
        // forge-lint: disable-next-line(unsafe-typecast)
        uint256 f = uint256(FixedPointMathLib.expWad(-int256(e))); // e < 42e18, so this is in (0, 1e18]
        return f >= WAD ? 0 : WAD - f;
    }

    /// @notice An amount of ETH (wei) in the other currency of a pool at sqrtPriceX96 (price = token1 / token0).
    /// @param ethIs0 ETH is currency0 (then the result is in currency1), else currency1 (result in currency0).
    function ethTo(uint256 ethAmount, uint160 sqrtPriceX96, bool ethIs0) internal pure returns (uint256) {
        if (ethIs0) {
            // amount1 = eth * P = eth * sqrtP^2 / 2^192, rounded down twice (in the trader's favour)
            return FullMath.mulDiv(FullMath.mulDiv(ethAmount, sqrtPriceX96, Q96), sqrtPriceX96, Q96);
        }
        // amount0 = eth / P = eth * 2^192 / sqrtP^2
        return FullMath.mulDiv(FullMath.mulDiv(ethAmount, Q96, sqrtPriceX96), Q96, sqrtPriceX96);
    }
}
