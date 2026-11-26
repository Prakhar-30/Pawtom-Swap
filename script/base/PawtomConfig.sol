// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";

import {PawtomHook} from "../../src/PawtomHook.sol";

/// @notice Recommended Pawtom v8 parameters for L2 timing (1 s blocks).
library PawtomConfig {
    /// @dev ETH/USDC 5 bps class: the pool's static LP fee f0 = 4.5 bps; tick spacing of the 5 bps tier.
    uint24 internal constant LP_FEE = 450;
    int24 internal constant TICK_SPACING = 10;

    /// @dev Hook permissions encoded in the hook address.
    uint160 internal constant FLAGS = uint160(
        Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
    );

    /// @dev 10 bps of the unspecified amount per gwei of priority fee above the floor: 1e-3 / 1e9 wei, 1e18 scale.
    uint64 internal constant PRIORITY_RATE = 1e6;

    /// @notice ETH/USDC 5 bps class. Momentum: cap 2 bps, w = 1.1 sigma, dead zone 0.111 x fee (0.5 bps), a block's
    ///         move counts for 60 s (chosen on real Unichain ETH/USDC flow, model/flow_eval.py). Priority: 10 bps per
    ///         gwei of priority fee above 0.1 gwei, capped at 0.1% (pre-registered and validated out of sample,
    ///         model/PREREGISTRATION.md).
    function ethUsdc5bps() internal pure returns (PawtomHook.Params memory) {
        uint64 sigma0 = 90369611411506; // 7 bps per minute = 0.0007 / sqrt(60) per second
        return PawtomHook.Params({
            capPips: 200,
            priorityCapPips: 1000,
            kW: 1.1e18,
            kZ: 0.111e18,
            alpha: 83333333333333, // 0.005 per minute
            gap: 60,
            sigma0: sigma0,
            sigmaMin: sigma0 / 3,
            sigmaMax: sigma0 * 3,
            priorityFloor: 0.1 gwei,
            priorityRate: PRIORITY_RATE
        });
    }

    /// @notice BTC/USDC (WBTC/USDC), 5 bps class, sigma calibrated on Nov 2025 - Oct 2026 minute data (robust sigma
    ///         3.57 bps/min, `python3 model/calibrate.py BTCUSDT`).
    function btcUsdc5bps() internal pure returns (PawtomHook.Params memory p) {
        p = ethUsdc5bps();
        p.sigma0 = 46095495155518;
        p.sigmaMin = 15365165051839;
        p.sigmaMax = 138286485466554;
    }

    /// @notice UNI/USDC, 30 bps class (LP fee 27 bps): momentum cap 6 bps, sigma calibrated on Nov 2025 - Oct 2026
    ///         (robust sigma 8.49 bps/min, `python3 model/calibrate.py UNIUSDT`).
    function uniUsdc30bps() internal pure returns (PawtomHook.Params memory p) {
        p = ethUsdc5bps();
        p.capPips = 600;
        p.sigma0 = 109592237159299;
        p.sigmaMin = 36530745719766;
        p.sigmaMax = 328776711477897;
    }

    /// @notice A pool that competes for routed flow with a cheaper plain pool: the priority charge alone (momentum
    ///         off). In a two-pool replay of real order flow, the priority charge never lost LPs money, while the
    ///         momentum charge's effect swung by week (model/competition_sim.py).
    function priorityOnly(PawtomHook.Params memory p) internal pure returns (PawtomHook.Params memory) {
        p.capPips = 0;
        return p;
    }
}
