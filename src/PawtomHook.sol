// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BaseHook} from "@openzeppelin/uniswap-hooks/src/base/BaseHook.sol";

import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPoolManager, SwapParams} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

import {PawtomMath} from "./libraries/PawtomMath.sol";

/// @title PawtomHook — a Schrödinger/Heisenberg collapse charge for Uniswap v4
/// @notice Every swap pays the pool's static LP fee f0 plus a "collapse charge" for the quantum overlap it destroys:
///   - The first swap after the collapse window T has elapsed is a measurement: mu_c collapses to the current
///     log-price. All swaps inside one window (across any number of blocks) share the same mu_c.
///   - During a window the price state is a Gaussian packet of width w = k_w * sigma_s * sqrt(T), where sigma_s is
///     an EWMA of per-second log-price volatility (Schrödinger free spreading: w^2 = sigma^2 * t).
///   - Moves within z = k_z * f0 of mu_c are inside the Heisenberg floor and are never charged.
///   - Beyond it, the trade pays cap * avg(K) on its unspecified amount, where K = 1 - exp(-d^2 / 2w^2) is the lost
///     Born fidelity, averaged over the part of the trade's own price path that moves away from mu_c.
///     The path integral is additive, so splitting a trade inside one window (even across blocks) does not reduce it.
///   - T is either fixed (intervalMin == intervalMax) or adaptive: T = clamp((k_t * z / sigma_s)^2, min, max),
///     the time the free packet needs to spread k_t dead-zones wide. This keeps the per-window volatility, and so
///     the arbitrage regime the parameters were calibrated in, the same whatever the volatility or block time.
/// @dev The charge is taken in the unspecified currency via `afterSwapReturnDelta` and donated in the same swap to the
///      LPs in range for it. Holding charges for a later donation would let a JIT position added just before the
///      donation (triggered by any dust swap) take nearly all of them in one risk-free transaction; donating
///      immediately means a JIT LP must be in range during the charged trade and bear its price move.
///      Only if a swap leaves no in-range liquidity is the charge held as ERC-6909 claims until the next collapse.
///      The contract is non-upgradeable, needs no hookData, and the Quoter result equals settlement.
contract PawtomHook is BaseHook {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;
    using LPFeeLibrary for uint24;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    /// @notice Per-pool parameters. Non-pip, non-second values are 1e18 fixed point (log-price units for sigmas).
    struct Params {
        uint24 capPips; // c, max collapse charge in pips (1e6 = 100%), e.g. 4000 = 40 bps
        uint64 kW; // packet width multiplier: w = kW * sigma_s * sqrt(T)
        uint64 kZ; // dead-zone multiplier: z = kZ * f0
        uint64 alpha; // EWMA weight per second for sigma_s^2 (backtest: 0.005 per minute = 0.005e18 / 60)
        uint32 intervalMin; // shortest collapse window, seconds
        uint32 intervalMax; // longest collapse window, seconds (== intervalMin for a fixed window)
        uint64 kT; // adaptive window: T = (kT * z / sigma_s)^2 (unused when the window is fixed)
        uint64 sigma0; // initial per-second log-price volatility
        uint64 sigmaMin; // lower clamp for sigma_s
        uint64 sigmaMax; // upper clamp for sigma_s
    }

    /// @notice Per-pool measurement state (one storage slot).
    struct State {
        uint40 lastCollapse; // timestamp of the last collapse (0 = pool not initialised)
        uint32 interval; // current collapse window T, seconds
        int80 muC; // collapse point mu_c, log-price * 1e18
        uint104 sigma2; // EWMA of per-second squared log-price move, 1e18 fixed point
    }

    /// @notice Collapse charges held as ERC-6909 claims, waiting to be donated.
    struct Accrued {
        uint128 amount0;
        uint128 amount1;
    }

    // ---------------------------------------------------------------------
    // Errors / events
    // ---------------------------------------------------------------------

    error NotOwner();
    error PoolAlreadyInitialized();
    error DynamicFeeNotSupported();
    error InvalidParams();

    event PoolParamsSet(PoolId indexed id, Params params);
    event Collapse(PoolId indexed id, int256 muC, uint256 sigmaPerSecond, uint256 interval);
    event CollapseCharge(PoolId indexed id, address indexed sender, Currency currency, uint256 amount, uint256 avgK);
    event Donated(PoolId indexed id, uint256 amount0, uint256 amount1);

    // ---------------------------------------------------------------------
    // Constants / storage
    // ---------------------------------------------------------------------

    uint256 internal constant WAD = 1e18;
    uint256 internal constant PIPS = 1e6;
    /// @dev 96 * ln(2) * 1e18 — removes the Q96 scaling from sqrtPriceX96.
    int256 internal constant LN_2_POW_96 = 66542129333754749704;
    /// @dev Cap on seconds-since-last-collapse used by the sigma update (bounds rpow work, avoids dust variance).
    uint256 internal constant MAX_GAP = 7 days;
    /// @dev Longest allowed collapse window.
    uint256 internal constant MAX_INTERVAL = 1 days;
    /// @dev Transient-storage namespace for the pre-swap log-price.
    bytes32 internal constant U_START_SLOT = keccak256("pawtom.uStart");

    /// @notice Address allowed to configure pools before initialisation. Has no power over live pools or funds.
    address public immutable owner;

    Params public defaultParams;
    mapping(PoolId => Params) public params;
    mapping(PoolId => State) public state;
    mapping(PoolId => Accrued) public accrued;

    constructor(IPoolManager _poolManager, address _owner, Params memory _defaultParams) BaseHook(_poolManager) {
        _validate(_defaultParams, 0);
        owner = _owner;
        defaultParams = _defaultParams;
    }

    function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: false,
            afterInitialize: true, // store per-pool params, initial sigma and window
            beforeAddLiquidity: false,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: false,
            afterRemoveLiquidity: false,
            beforeSwap: true, // collapse + snapshot
            afterSwap: true, // charge
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: false,
            afterSwapReturnDelta: true, // take the collapse charge
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    // ---------------------------------------------------------------------
    // Configuration (pre-initialisation only)
    // ---------------------------------------------------------------------

    /// @notice Set custom parameters for a pool before it is initialised. Pools without custom params use defaults.
    function setPoolParams(PoolKey calldata key, Params calldata p) external {
        if (msg.sender != owner) revert NotOwner();
        PoolId id = key.toId();
        if (state[id].lastCollapse != 0) revert PoolAlreadyInitialized();
        _validate(p, key.fee);
        params[id] = p;
        emit PoolParamsSet(id, p);
    }

    // ---------------------------------------------------------------------
    // Hook callbacks
    // ---------------------------------------------------------------------

    function _afterInitialize(address, PoolKey calldata key, uint160 sqrtPriceX96, int24)
        internal
        override
        returns (bytes4)
    {
        if (key.fee.isDynamicFee()) revert DynamicFeeNotSupported();
        PoolId id = key.toId();
        Params memory p = params[id];
        if (p.capPips == 0) {
            p = defaultParams;
            params[id] = p;
        }
        _validate(p, key.fee);
        uint256 sigma2 = uint256(p.sigma0) * p.sigma0 / WAD;
        state[id] = State({
            lastCollapse: uint40(block.timestamp),
            interval: uint32(_nextInterval(p, sigma2, key.fee)),
            muC: int80(logPrice(sqrtPriceX96)),
            sigma2: uint104(sigma2)
        });
        return BaseHook.afterInitialize.selector;
    }

    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = key.toId();
        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(id);
        int256 u = logPrice(sqrtPriceX96);

        State memory s = state[id];
        if (block.timestamp >= uint256(s.lastCollapse) + s.interval) {
            _donateAccrued(key, id);
            _collapse(id, key.fee, s, u);
        }

        bytes32 slot = _uStartSlot(id);
        assembly ("memory-safe") {
            tstore(slot, u)
        }
        return (BaseHook.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    function _afterSwap(
        address sender,
        PoolKey calldata key,
        SwapParams calldata swapParams,
        BalanceDelta delta,
        bytes calldata
    ) internal override returns (bytes4, int128) {
        uint256 surcharge = _takeCharge(sender, key, swapParams, delta);
        // forge-lint: disable-next-line(unsafe-typecast)
        return (BaseHook.afterSwap.selector, int128(int256(surcharge)));
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice u = ln(P) = 2 * ln(sqrtPriceX96 / 2^96), 1e18 fixed point.
    function logPrice(uint160 sqrtPriceX96) public pure returns (int256) {
        return 2 * (FixedPointMathLib.lnWad(int256(uint256(sqrtPriceX96)) * 1e18) - LN_2_POW_96);
    }

    /// @notice Current packet width w = kW * sigma_s * sqrt(T) and dead zone z = kZ * f0 (1e18 log units).
    function widths(PoolKey calldata key) external view returns (int256 w, int256 z) {
        PoolId id = key.toId();
        Params storage p = params[id];
        return _widths(p.kW, p.kZ, state[id], key.fee);
    }

    /// @notice Collapse charge (in pips) a move from the current price to `uEnd` would pay right now.
    /// @dev Assumes the current window's mu_c; informational only — the Quoter is the source of truth.
    function previewChargePips(PoolKey calldata key, int256 uEnd) external view returns (uint256) {
        PoolId id = key.toId();
        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(id);
        uint256 avgK = _avgK(id, key.fee, logPrice(sqrtPriceX96), uEnd);
        return uint256(params[id].capPips) * avgK / WAD;
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    /// @dev surcharge = cap * avgK * |unspecified amount|, rounded up in favour of LPs, donated to in-range LPs.
    function _takeCharge(address sender, PoolKey calldata key, SwapParams calldata swapParams, BalanceDelta delta)
        internal
        returns (uint256 surcharge)
    {
        PoolId id = key.toId();
        uint256 avgK;
        {
            int256 uStart;
            bytes32 slot = _uStartSlot(id);
            assembly ("memory-safe") {
                uStart := tload(slot)
            }
            (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(id);
            avgK = _avgK(id, key.fee, uStart, logPrice(sqrtPriceX96));
            if (avgK == 0) return 0;
        }

        // Unspecified side: output for exact-input, input for exact-output.
        bool specifiedIs0 = (swapParams.amountSpecified < 0) == swapParams.zeroForOne;
        int128 unspecified = specifiedIs0 ? delta.amount1() : delta.amount0();
        surcharge = FixedPointMathLib.fullMulDivUp(
            FixedPointMathLib.abs(int256(unspecified)), uint256(params[id].capPips) * avgK, PIPS * WAD
        );
        if (surcharge == 0) return 0;

        Currency currency = specifiedIs0 ? key.currency1 : key.currency0;
        emit CollapseCharge(id, sender, currency, surcharge, avgK);

        if (poolManager.getLiquidity(id) > 0) {
            // Donate now, to the LPs in range for this very swap. The donation's negative delta cancels the
            // positive delta returned to the PoolManager, so nothing is held and nothing can be sniped later.
            (uint256 a0, uint256 a1) = specifiedIs0 ? (uint256(0), surcharge) : (surcharge, uint256(0));
            poolManager.donate(key, a0, a1, "");
        } else {
            // The swap left the price outside every position: hold the charge as ERC-6909 claims and donate it at
            // the next collapse that finds in-range liquidity.
            poolManager.mint(address(this), currency.toId(), surcharge);
            Accrued storage acc = accrued[id];
            if (specifiedIs0) acc.amount1 += uint128(surcharge);
            else acc.amount0 += uint128(surcharge);
        }
    }

    function _avgK(PoolId id, uint24 fee, int256 uStart, int256 uEnd) internal view returns (uint256 avgK) {
        if (uEnd == uStart) return 0;
        State memory s = state[id];
        Params storage p = params[id]; // kW and kZ share the first slot: one cold read, not three
        (int256 w, int256 z) = _widths(p.kW, p.kZ, s, fee);
        int256 a = PawtomMath.awayInt(uStart, uEnd, s.muC, w, z);
        if (a <= 0) return 0;
        avgK = FixedPointMathLib.mulDivUp(uint256(a), WAD, FixedPointMathLib.dist(uEnd, uStart));
        if (avgK > WAD) avgK = WAD;
    }

    function _widths(uint256 kW, uint256 kZ, State memory s, uint24 fee) internal pure returns (int256 w, int256 z) {
        uint256 sigma = FixedPointMathLib.sqrt(uint256(s.sigma2) * WAD); // per second
        uint256 sqrtT = FixedPointMathLib.sqrt(uint256(s.interval) * WAD * WAD); // sqrt(seconds), 1e18
        w = int256(kW * sigma / WAD * sqrtT / WAD);
        if (w == 0) w = 1; // sigma >= sigmaMin > 0 and T >= 1 by validation; guard the division anyway
        z = _deadZone(kZ, fee);
    }

    function _deadZone(uint256 kZ, uint24 fee) internal pure returns (int256) {
        return int256(kZ * uint256(fee) * (WAD / PIPS) / WAD);
    }

    /// @dev Collapse window for the next measurement. Fixed when intervalMin == intervalMax, otherwise
    ///      T = (kT * z / sigma_s)^2 seconds (rounded down), clamped to [intervalMin, intervalMax].
    function _nextInterval(Params memory p, uint256 sigma2, uint24 fee) internal pure returns (uint256 t) {
        if (p.intervalMin == p.intervalMax) return p.intervalMin;
        uint256 sigma = FixedPointMathLib.sqrt(sigma2 * WAD);
        // r = kT * z / sigma = sqrt(T), 1e18 fixed point
        uint256 r = FixedPointMathLib.fullMulDiv(p.kT, uint256(_deadZone(p.kZ, fee)), sigma);
        // sqrt(MAX_INTERVAL) < 1e3, so anything above 1e6 is far past intervalMax; this also keeps r * r in range.
        if (r > 1e6 * WAD) return p.intervalMax;
        t = r * r / (WAD * WAD);
        if (t < p.intervalMin) t = p.intervalMin;
        else if (t > p.intervalMax) t = p.intervalMax;
    }

    /// @dev Measurement: mu_c <- u, and fold the elapsed time into the per-second sigma EWMA.
    ///      Pool prices only move through swaps, so the move since the previous collapse (u - mu_c) is exactly the
    ///      price change over the elapsed `dt` seconds. Its per-second variance d^2/dt is blended with weight
    ///      1 - (1 - alpha)^dt. With a fixed 60 s window and alpha = 0.005/60 this is the backtest's per-minute EWMA.
    function _collapse(PoolId id, uint24 fee, State memory s, int256 u) internal {
        Params memory p = params[id];
        uint256 dt = block.timestamp - s.lastCollapse;
        if (dt > MAX_GAP) dt = MAX_GAP;

        uint256 d = FixedPointMathLib.dist(u, int256(s.muC));
        uint256 d2PerSecond = d * d / WAD / dt;
        uint256 keep = FixedPointMathLib.rpow(WAD - p.alpha, dt, WAD);
        uint256 sigma2 = (keep * s.sigma2 + (WAD - keep) * d2PerSecond) / WAD;

        uint256 min2 = uint256(p.sigmaMin) * p.sigmaMin / WAD;
        uint256 max2 = uint256(p.sigmaMax) * p.sigmaMax / WAD;
        if (sigma2 < min2) sigma2 = min2;
        else if (sigma2 > max2) sigma2 = max2;

        uint256 interval = _nextInterval(p, sigma2, fee);
        // forge-lint: disable-next-line(unsafe-typecast)
        state[id] = State({
            lastCollapse: uint40(block.timestamp), interval: uint32(interval), muC: int80(u), sigma2: uint104(sigma2)
        });
        emit Collapse(id, u, FixedPointMathLib.sqrt(sigma2 * WAD), interval);
    }

    /// @dev Donate charges that were held because a swap left no in-range liquidity. Skipped while there is still
    ///      none (donate would revert); the balance simply carries over.
    function _donateAccrued(PoolKey calldata key, PoolId id) internal {
        Accrued memory a = accrued[id];
        if (a.amount0 == 0 && a.amount1 == 0) return;
        if (poolManager.getLiquidity(id) == 0) return;

        delete accrued[id];
        poolManager.donate(key, a.amount0, a.amount1, "");
        if (a.amount0 > 0) poolManager.burn(address(this), key.currency0.toId(), a.amount0);
        if (a.amount1 > 0) poolManager.burn(address(this), key.currency1.toId(), a.amount1);
        emit Donated(id, a.amount0, a.amount1);
    }

    function _uStartSlot(PoolId id) internal pure returns (bytes32 slot) {
        slot = keccak256(abi.encode(id, U_START_SLOT));
    }

    function _validate(Params memory p, uint24 fee) internal pure {
        if (
            p.capPips == 0 || uint256(p.capPips) + fee >= PIPS // f0 + c < 100%
                || p.kW == 0 || p.kW > 100e18 || p.kZ > 100e18 || p.alpha > WAD || p.sigmaMin == 0
                || p.sigmaMin > p.sigma0 || p.sigma0 > p.sigmaMax || p.sigmaMax > WAD || p.intervalMin == 0
                || p.intervalMin > p.intervalMax || p.intervalMax > MAX_INTERVAL
                || (p.intervalMin != p.intervalMax && (p.kT == 0 || p.kT > 100e18))
        ) {
            revert InvalidParams();
        }
    }
}
