// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";

import {PawtomHook} from "../../src/PawtomHook.sol";

/// @notice Recommended Pawtom parameters (product overview, section 3.5) for L2 timing.
library PawtomConfig {
    /// @dev ETH/USDC 5 bps class: the pool's static LP fee f0 = 4.5 bps; tick spacing of the 5 bps tier.
    uint24 internal constant LP_FEE = 450;
    int24 internal constant TICK_SPACING = 10;

    /// @dev Hook permissions encoded in the hook address.
    uint160 internal constant FLAGS = uint160(
        Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
    );

    /// @notice ETH/USDC 5 bps class with a fixed 60 s collapse window (the backtest's one-minute measurement).
    /// @dev c = 40 bps, k_w = k_z = 1, sigma0 = 7 bps per minute = 0.0007 / sqrt(60) per second, sigma bounds
    ///      sigma0/3 .. 3*sigma0, EWMA weight 0.005 per minute. Recalibrate sigma0 for the pair you deploy.
    function ethUsdc5bps() internal pure returns (PawtomHook.Params memory) {
        uint64 sigma0 = 90369611411506;
        return PawtomHook.Params({
            capPips: 4000,
            kW: 1e18,
            kZ: 1e18,
            alpha: 83333333333333,
            intervalMin: 60,
            intervalMax: 60,
            kT: 1.5e18,
            sigma0: sigma0,
            sigmaMin: sigma0 / 3,
            sigmaMax: sigma0 * 3
        });
    }

    /// @notice ETH/USDC with the adaptive window, T = clamp((k_T z / sigma)^2, 12 s, 300 s): about 56 s at sigma0,
    ///         shorter when volatility rises, longer when it falls. In the six-year backtest (run with 1-5 minute
    ///         windows) it cut LP loss by 0.4-2.1 points more than the fixed window, for a market retail price
    ///         improvement 0.7-1.1 points smaller; on real Unichain flow it made no difference. See the README.
    function ethUsdc5bpsAdaptive() internal pure returns (PawtomHook.Params memory p) {
        p = ethUsdc5bps();
        p.intervalMin = 12;
        p.intervalMax = 300;
    }

    // ---------------------------------------------------------------------
    // History replay (model/history.py, test/PawtomHistory.t.sol, script/04_ReplayHistory.s.sol)
    // ---------------------------------------------------------------------

    /// @dev The replay pool differs from a production pool by tick spacing, so both can exist for one pair.
    int24 internal constant REPLAY_TICK_SPACING = 60;
    /// @dev Full-range liquidity of the replay pool (both tokens 18 decimals).
    uint128 internal constant REPLAY_LIQUIDITY = 1e24;

    /// @notice Time-compressed parameters for replaying daily history: one day of history = one 1 s window, so
    ///         sigma is the daily ETH volatility (3.5%) and the EWMA weight is per day. Must match REPLAY_PARAMS in
    ///         model/history.py.
    function replayParams() internal pure returns (PawtomHook.Params memory) {
        uint64 sigma0 = 0.035e18;
        return PawtomHook.Params({
            capPips: 4000,
            kW: 1e18,
            kZ: 1e18,
            alpha: 0.005e18,
            intervalMin: 1,
            intervalMax: 1,
            kT: 1.5e18,
            sigma0: sigma0,
            sigmaMin: sigma0 / 3,
            sigmaMax: 0.105e18
        });
    }
}
