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

/// @title PawtomHook
/// @notice Charges each swap the pool's static LP fee plus a collapse charge: `cap * avgK * |unspecified amount|`,
///         where avgK is the mean of K = 1 - exp(-d^2 / 2w^2) over the part of the swap's price path that moves away
///         from the reference price mu_c beyond a dead zone z. mu_c resets at the first swap after each collapse
///         window T; w = kW * sigma * sqrt(T) with sigma an EWMA of per-second log-price volatility; z = kZ * fee.
/// @dev The charge is donated in the same swap to in-range LPs. It is held as ERC-6909 claims only when the swap
///      leaves no in-range liquidity, and donated at the next collapse. A collapse needs in-range liquidity: while
///      the pool has none, mu_c keeps the last price that had liquidity behind it.
contract PawtomHook is BaseHook {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;
    using LPFeeLibrary for uint24;

    /// @notice Per-pool parameters. Values other than pips and seconds are 1e18 fixed point.
    struct Params {
        uint24 capPips; // max collapse charge, pips (1e6 = 100%)
        uint64 kW; // packet width: w = kW * sigma * sqrt(T)
        uint64 kZ; // dead zone: z = kZ * fee
        uint64 alpha; // EWMA weight per second for sigma^2
        uint32 intervalMin; // collapse window bounds, seconds; equal for a fixed window
        uint32 intervalMax;
        uint64 kT; // adaptive window: T = (kT * z / sigma)^2
        uint64 sigma0; // initial per-second volatility
        uint64 sigmaMin;
        uint64 sigmaMax;
    }

    /// @notice Per-pool measurement state (one slot).
    struct State {
        uint40 lastCollapse; // 0 = pool not initialised
        uint32 interval; // current window T, seconds
        int80 muC; // reference log-price, 1e18
        uint104 sigma2; // per-second variance, 1e18
    }

    /// @notice Charges held because a swap left no in-range liquidity.
    struct Accrued {
        uint128 amount0;
        uint128 amount1;
    }

    error NotOwner();
    error PoolAlreadyInitialized();
    error DynamicFeeNotSupported();
    error InvalidParams();

    event PoolParamsSet(PoolId indexed id, Params params);
    event Collapse(PoolId indexed id, int256 muC, uint256 sigmaPerSecond, uint256 interval);
    event CollapseCharge(PoolId indexed id, address indexed sender, Currency currency, uint256 amount, uint256 avgK);
    event Donated(PoolId indexed id, uint256 amount0, uint256 amount1);

    uint256 internal constant WAD = 1e18;
    uint256 internal constant PIPS = 1e6;
    int256 internal constant LN_2_POW_96 = 66542129333754749704; // 96 * ln(2), 1e18
    uint256 internal constant MAX_GAP = 7 days; // bounds the elapsed time folded into sigma
    uint256 internal constant MAX_INTERVAL = 1 days;
    uint256 internal constant MIN_SIGMA = 1e9; // keeps sigma^2 (1e18 fixed point) non-zero
    /// @dev A window's move counts at most 4 sigma (its variance sample at most 16 sigma^2), so one window can raise
    ///      sigma^2 by at most ~7.5% (alpha = 0.005/min, 60 s): a single push across a window boundary cannot spike
    ///      sigma (PWT-13), while a sustained rise in volatility still doubles it within about ten windows.
    uint256 internal constant MAX_SAMPLE_RATIO = 16;
    bytes32 internal constant U_START_SLOT = keccak256("pawtom.uStart");

    /// @notice May set a pool's parameters before it is initialised; has no other powers.
    address public immutable owner;

    Params public defaultParams;
    mapping(PoolId => Params) public params;
    mapping(PoolId => State) public state;
    mapping(PoolId => Accrued) public accrued;

    constructor(IPoolManager _poolManager, address _owner, Params memory _defaultParams) BaseHook(_poolManager) {
        if (_owner == address(0)) revert NotOwner();
        _validate(_defaultParams, 0);
        owner = _owner;
        defaultParams = _defaultParams;
    }

    function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: false,
            afterInitialize: true,
            beforeAddLiquidity: false,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: false,
            afterRemoveLiquidity: false,
            beforeSwap: true,
            afterSwap: true,
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: false,
            afterSwapReturnDelta: true,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    /// @notice Set a pool's parameters before it is initialised; pools without them use the defaults.
    function setPoolParams(PoolKey calldata key, Params calldata p) external {
        if (msg.sender != owner) revert NotOwner();
        PoolId id = key.toId();
        if (state[id].lastCollapse != 0) revert PoolAlreadyInitialized();
        _validate(p, key.fee);
        params[id] = p;
        emit PoolParamsSet(id, p);
    }

    /// @notice u = ln(P) = 2 * ln(sqrtPriceX96 / 2^96), 1e18 fixed point.
    function logPrice(uint160 sqrtPriceX96) public pure returns (int256) {
        return 2 * (FixedPointMathLib.lnWad(int256(uint256(sqrtPriceX96)) * 1e18) - LN_2_POW_96);
    }

    /// @notice Current packet width w and dead zone z of a pool (1e18 log units).
    function widths(PoolKey calldata key) external view returns (int256 w, int256 z) {
        PoolId id = key.toId();
        Params storage p = params[id];
        return _widths(p.kW, p.kZ, state[id], key.fee);
    }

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
            _validate(p, key.fee); // custom params were validated against this fee in setPoolParams
            params[id] = p;
        }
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

        // A collapse takes the current price as the new reference, so it waits for a price with in-range liquidity
        // behind it: with none, any dust swap can move the price anywhere (to MIN/MAX_TICK after a drain), and a
        // reference taken there would charge the swap that restores the price. Until then mu_c keeps the last
        // backed price and sigma is not updated.
        State memory s = state[id];
        if (block.timestamp >= uint256(s.lastCollapse) + s.interval && poolManager.getLiquidity(id) > 0) {
            _collapse(id, key.fee, s, u);
            _donateAccrued(key, id);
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
        uint256 charge = _takeCharge(sender, key, swapParams, delta);
        // forge-lint: disable-next-line(unsafe-typecast)
        return (BaseHook.afterSwap.selector, int128(int256(charge))); // charge <= |unspecified| <= type(int128).max
    }

    function _takeCharge(address sender, PoolKey calldata key, SwapParams calldata swapParams, BalanceDelta delta)
        internal
        returns (uint256 charge)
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

        // The unspecified side is the output of an exact-input swap and the input of an exact-output swap.
        bool specifiedIs0 = (swapParams.amountSpecified < 0) == swapParams.zeroForOne;
        int128 unspecified = specifiedIs0 ? delta.amount1() : delta.amount0();
        charge = FixedPointMathLib.fullMulDivUp(
            FixedPointMathLib.abs(int256(unspecified)), uint256(params[id].capPips) * avgK, PIPS * WAD
        );
        if (charge == 0) return 0;

        Currency currency = specifiedIs0 ? key.currency1 : key.currency0;
        emit CollapseCharge(id, sender, currency, charge, avgK);

        if (poolManager.getLiquidity(id) > 0) {
            // The donation's negative delta offsets the positive delta returned to the PoolManager.
            (uint256 a0, uint256 a1) = specifiedIs0 ? (uint256(0), charge) : (charge, uint256(0));
            poolManager.donate(key, a0, a1, "");
        } else {
            Accrued storage acc = accrued[id];
            if (specifiedIs0) acc.amount1 += uint128(charge);
            else acc.amount0 += uint128(charge);
            poolManager.mint(address(this), currency.toId(), charge);
        }
    }

    function _avgK(PoolId id, uint24 fee, int256 uStart, int256 uEnd) internal view returns (uint256 avgK) {
        if (uEnd == uStart) return 0;
        State memory s = state[id];
        Params storage p = params[id]; // kW and kZ share the first slot
        (int256 w, int256 z) = _widths(p.kW, p.kZ, s, fee);
        int256 a = PawtomMath.awayInt(uStart, uEnd, s.muC, w, z);
        if (a <= 0) return 0;
        avgK = FixedPointMathLib.mulDivUp(uint256(a), WAD, FixedPointMathLib.dist(uEnd, uStart));
        if (avgK > WAD) avgK = WAD;
    }

    function _widths(uint256 kW, uint256 kZ, State memory s, uint24 fee) internal pure returns (int256 w, int256 z) {
        uint256 sigma = FixedPointMathLib.sqrt(uint256(s.sigma2) * WAD);
        uint256 sqrtT = FixedPointMathLib.sqrt(uint256(s.interval) * WAD * WAD);
        w = int256(kW * sigma * sqrtT / (WAD * WAD));
        if (w == 0) w = 1;
        z = _deadZone(kZ, fee);
    }

    function _deadZone(uint256 kZ, uint24 fee) internal pure returns (int256) {
        return int256(kZ * fee / PIPS);
    }

    /// @dev Fixed when intervalMin == intervalMax, else (kT * z / sigma)^2 seconds clamped to the bounds.
    function _nextInterval(Params memory p, uint256 sigma2, uint24 fee) internal pure returns (uint256 t) {
        if (p.intervalMin == p.intervalMax) return p.intervalMin;
        uint256 sigma = FixedPointMathLib.sqrt(sigma2 * WAD);
        uint256 r = FixedPointMathLib.fullMulDiv(p.kT, uint256(_deadZone(p.kZ, fee)), sigma); // sqrt(T), 1e18
        if (r > 1e6 * WAD) return p.intervalMax; // far beyond MAX_INTERVAL; also keeps r * r in range
        t = r * r / (WAD * WAD);
        if (t < p.intervalMin) t = p.intervalMin;
        else if (t > p.intervalMax) t = p.intervalMax;
    }

    /// @dev mu_c <- u, and the move since the last collapse (prices only move through swaps) is folded into the
    ///      per-second variance with weight 1 - (1 - alpha)^dt.
    function _collapse(PoolId id, uint24 fee, State memory s, int256 u) internal {
        Params memory p = params[id];
        uint256 dt = block.timestamp - s.lastCollapse;
        if (dt > MAX_GAP) dt = MAX_GAP;

        uint256 sigma2;
        {
            uint256 d = FixedPointMathLib.dist(u, int256(s.muC));
            uint256 sample = d * d / (WAD * dt);
            if (sample > MAX_SAMPLE_RATIO * s.sigma2) sample = MAX_SAMPLE_RATIO * s.sigma2;
            uint256 keep = FixedPointMathLib.rpow(WAD - p.alpha, dt, WAD);
            sigma2 = (keep * s.sigma2 + (WAD - keep) * sample) / WAD;
        }

        uint256 min2 = uint256(p.sigmaMin) * p.sigmaMin / WAD;
        uint256 max2 = uint256(p.sigmaMax) * p.sigmaMax / WAD;
        if (sigma2 < min2) sigma2 = min2;
        else if (sigma2 > max2) sigma2 = max2;

        uint256 interval = _nextInterval(p, sigma2, fee);
        // Bounded: |u| < 2^79, sigma2 <= 1e18, interval <= MAX_INTERVAL.
        // forge-lint: disable-next-line(unsafe-typecast)
        state[id] = State({
            lastCollapse: uint40(block.timestamp), interval: uint32(interval), muC: int80(u), sigma2: uint104(sigma2)
        });
        emit Collapse(id, u, FixedPointMathLib.sqrt(sigma2 * WAD), interval);
    }

    /// @dev Donates held charges at a collapse, which only happens with in-range liquidity (donate reverts without).
    function _donateAccrued(PoolKey calldata key, PoolId id) internal {
        Accrued memory a = accrued[id];
        if (a.amount0 == 0 && a.amount1 == 0) return;

        delete accrued[id];
        emit Donated(id, a.amount0, a.amount1);
        poolManager.donate(key, a.amount0, a.amount1, "");
        if (a.amount0 > 0) poolManager.burn(address(this), key.currency0.toId(), a.amount0);
        if (a.amount1 > 0) poolManager.burn(address(this), key.currency1.toId(), a.amount1);
    }

    function _uStartSlot(PoolId id) internal pure returns (bytes32) {
        return keccak256(abi.encode(id, U_START_SLOT));
    }

    /// @dev kW, kZ and kT are uint64, so at most ~18.4 (1e18 fixed point).
    function _validate(Params memory p, uint24 fee) internal pure {
        if (
            p.capPips == 0 || uint256(p.capPips) + fee >= PIPS || p.kW == 0 || p.alpha > WAD || p.sigmaMin < MIN_SIGMA
                || p.sigmaMin > p.sigma0 || p.sigma0 > p.sigmaMax || p.sigmaMax > WAD || p.intervalMin == 0
                || p.intervalMin > p.intervalMax || p.intervalMax > MAX_INTERVAL
                || (p.intervalMin != p.intervalMax && p.kT == 0)
        ) {
            revert InvalidParams();
        }
    }
}
