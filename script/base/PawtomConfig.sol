// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";

import {PawtomHook} from "../../src/PawtomHook.sol";

/// @notice Recommended Pawtom v7 parameters for L2 timing (1 s blocks).
library PawtomConfig {
    /// @dev ETH/USDC 5 bps class: the pool's static LP fee f0 = 4.5 bps; tick spacing of the 5 bps tier.
    uint24 internal constant LP_FEE = 450;
    int24 internal constant TICK_SPACING = 10;

    /// @dev Hook permissions encoded in the hook address.
    uint160 internal constant FLAGS = uint160(
        Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
    );

    /// @dev Pools without an ETH side: the priority charge is off.
    uint8 internal constant NO_ETH = 2;

    /// @notice ETH/USDC 5 bps class, chosen on 30,562 real Unichain ETH/USDC swaps against Binance's one-second
    ///         price (model/flow_eval.py): momentum cap 2 bps, w = 1.1 sigma, dead zone 0.111 x fee (0.5 bps), a
    ///         block's move counts for 60 s; priority charge 300,000 x (priority fee - 0.1 gwei) wei, capped at 0.1%.
    /// @param ethCurrency the pool's ETH or WETH currency: 0 or 1 (native ETH is always currency0).
    function ethUsdc5bps(uint8 ethCurrency) internal pure returns (PawtomHook.Params memory) {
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
            priorityK: 300_000,
            ethCurrency: ethCurrency
        });
    }

    /// @notice BTC/USDC (WBTC/USDC), 5 bps class, sigma calibrated on Nov 2025 - Oct 2026 minute data (robust sigma
    ///         3.57 bps/min, `python3 model/calibrate.py BTCUSDT`). No ETH side, so no priority charge.
    function btcUsdc5bps() internal pure returns (PawtomHook.Params memory p) {
        p = ethUsdc5bps(NO_ETH);
        p.priorityK = 0;
        p.sigma0 = 46095495155518;
        p.sigmaMin = 15365165051839;
        p.sigmaMax = 138286485466554;
    }

    /// @notice UNI/USDC, 30 bps class (LP fee 27 bps): momentum cap 6 bps, sigma calibrated on Nov 2025 - Oct 2026
    ///         (robust sigma 8.49 bps/min, `python3 model/calibrate.py UNIUSDT`). No ETH side.
    function uniUsdc30bps() internal pure returns (PawtomHook.Params memory p) {
        p = ethUsdc5bps(NO_ETH);
        p.capPips = 600;
        p.priorityK = 0;
        p.sigma0 = 109592237159299;
        p.sigmaMin = 36530745719766;
        p.sigmaMax = 328776711477897;
    }
}
