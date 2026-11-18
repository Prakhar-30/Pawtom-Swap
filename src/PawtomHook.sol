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
        uint32 lastCollapse; // 0 = pool not initialised (seconds; fits until 2106)
        uint24 interval; // current window T, seconds (<= MAX_INTERVAL)
        uint8 flags; // CUSTOM_PARAMS | HAS_ACCRUED
        int80 muC; // reference log-price, 1e18
        uint104 sigma; // per-second volatility, 1e18 (sigma rather than sigma^2: swaps need sigma, a collapse both)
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
    /// @notice A charge the swap could not donate (it left no liquidity in range), held until the next collapse.
    /// @dev A donated charge emits no event of its own: the PoolManager's Donate(id, sender = this hook, amount0,
    ///      amount1) in the same swap carries it, and avgK = charge / (cap * |unspecified|), with |unspecified| from
    ///      the PoolManager's Swap event. Skipping a redundant event saves ~2.6k gas per charged swap.
    event ChargeHeld(PoolId indexed id, uint256 amount0, uint256 amount1);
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
    /// @dev Transient slot for the log-price at the start of the current swap. One slot serves every pool: a pool's
    ///      afterSwap always follows its own beforeSwap with no other swap in between.
    bytes32 internal constant U_START_SLOT = keccak256("pawtom.uStart");
    /// @dev State.flags: the pool has its own parameters in storage (else the immutable defaults apply); the pool
    ///      holds charges in `accrued` waiting for the next collapse.
    uint8 internal constant CUSTOM_PARAMS = 1;
    uint8 internal constant HAS_ACCRUED = 2;

    /// @notice May set a pool's parameters before it is initialised; has no other powers.
    address public immutable owner;

    // Default parameters, in bytecode so that pools using them never read parameters from storage.
    uint24 internal immutable D_CAP;
    uint64 internal immutable D_KW;
    uint64 internal immutable D_KZ;
    uint64 internal immutable D_ALPHA;
    uint32 internal immutable D_TMIN;
    uint32 internal immutable D_TMAX;
    uint64 internal immutable D_KT;
    uint64 internal immutable D_SIGMA0;
    uint64 internal immutable D_SMIN;
    uint64 internal immutable D_SMAX;
    /// @dev sqrt(T) of the default window (1e18), used while it is fixed (intervalMin == intervalMax).
    uint256 internal immutable D_SQRT_T;

    /// @notice A pool's parameters (written at initialisation for every pool, for reading; swaps of pools on the
    ///         defaults use the immutable copy instead).
    mapping(PoolId => Params) public params;
    mapping(PoolId => State) internal _state;
    mapping(PoolId => Accrued) public accrued;

    constructor(IPoolManager _poolManager, address _owner, Params memory p) BaseHook(_poolManager) {
        if (_owner == address(0)) revert NotOwner();
        _validate(p, 0);
        owner = _owner;
        (D_CAP, D_KW, D_KZ, D_ALPHA, D_TMIN) = (p.capPips, p.kW, p.kZ, p.alpha, p.intervalMin);
        (D_TMAX, D_KT, D_SIGMA0, D_SMIN, D_SMAX) = (p.intervalMax, p.kT, p.sigma0, p.sigmaMin, p.sigmaMax);
        D_SQRT_T = FixedPointMathLib.sqrt(uint256(p.intervalMin) * WAD * WAD);
    }

    /// @notice The parameters pools use unless the owner set their own before initialisation.
    function defaultParams() public view returns (Params memory) {
        return Params({
            capPips: D_CAP,
            kW: D_KW,
            kZ: D_KZ,
            alpha: D_ALPHA,
            intervalMin: D_TMIN,
            intervalMax: D_TMAX,
            kT: D_KT,
            sigma0: D_SIGMA0,
            sigmaMin: D_SMIN,
            sigmaMax: D_SMAX
        });
    }

    /// @notice A pool's measurement state.
    function state(PoolId id) external view returns (uint40 lastCollapse, uint32 interval, int80 muC, uint104 sigma2) {
        State memory s = _state[id];
        return (s.lastCollapse, s.interval, s.muC, uint104(uint256(s.sigma) * s.sigma / WAD));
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
        if (_state[id].lastCollapse != 0) revert PoolAlreadyInitialized();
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
        State memory s = _state[id];
        (, uint256 kW, uint256 kZ) = _chargeParams(id, s.flags);
        return _widths(kW, kZ, s, key.fee);
    }

    function _afterInitialize(address, PoolKey calldata key, uint160 sqrtPriceX96, int24)
        internal
        override
        returns (bytes4)
    {
        if (key.fee.isDynamicFee()) revert DynamicFeeNotSupported();
        PoolId id = key.toId();
        Params memory p = params[id];
        uint8 flags = CUSTOM_PARAMS;
        if (p.capPips == 0) {
            p = defaultParams();
            _validate(p, key.fee); // custom params were validated against this fee in setPoolParams
            params[id] = p;
            flags = 0;
        }
        // forge-lint: disable-next-line(unsafe-typecast)
        _state[id] = State({
            lastCollapse: uint32(block.timestamp),
            interval: uint24(_nextInterval(p, p.sigma0, key.fee)),
            flags: flags,
            muC: int80(logPrice(sqrtPriceX96)),
            sigma: p.sigma0
        });
        return BaseHook.afterInitialize.selector;
    }

    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = _id(key);
        bytes32 poolSlot = _poolSlot(id);
        int256 u = logPrice(_sqrtPrice(poolSlot));

        // A collapse takes the current price as the new reference, so it waits for a price with in-range liquidity
        // behind it: with none, any dust swap can move the price anywhere (to MIN/MAX_TICK after a drain), and a
        // reference taken there would charge the swap that restores the price. Until then mu_c keeps the last
        // backed price and sigma is not updated.
        State memory s = _state[id];
        if (block.timestamp >= uint256(s.lastCollapse) + s.interval && _liquidity(poolSlot) > 0) {
            bool held = s.flags & HAS_ACCRUED != 0;
            _collapse(id, key.fee, s, u);
            if (held) _donateAccrued(key, id);
        }

        bytes32 slot = U_START_SLOT;
        assembly ("memory-safe") {
            tstore(slot, u)
        }
        return (BaseHook.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    function _afterSwap(
        address,
        PoolKey calldata key,
        SwapParams calldata swapParams,
        BalanceDelta delta,
        bytes calldata
    ) internal override returns (bytes4, int128) {
        uint256 charge = _takeCharge(key, swapParams, delta);
        // forge-lint: disable-next-line(unsafe-typecast)
        return (BaseHook.afterSwap.selector, int128(int256(charge))); // charge <= |unspecified| <= type(int128).max
    }

    function _takeCharge(PoolKey calldata key, SwapParams calldata swapParams, BalanceDelta delta)
        internal
        returns (uint256 charge)
    {
        PoolId id = _id(key);
        uint256 avgK;
        uint256 cap;
        {
            int256 uStart;
            bytes32 slot = U_START_SLOT;
            assembly ("memory-safe") {
                uStart := tload(slot)
            }
            (avgK, cap) = _avgK(id, key.fee, uStart, logPrice(_sqrtPrice(_poolSlot(id))));
            if (avgK == 0) return 0;
        }

        // The unspecified side is the output of an exact-input swap and the input of an exact-output swap.
        bool specifiedIs0 = (swapParams.amountSpecified < 0) == swapParams.zeroForOne;
        int128 unspecified = specifiedIs0 ? delta.amount1() : delta.amount0();
        // |unspecified| < 2^128 and cap * avgK <= 1e6 * 1e18 < 2^70, so the product fits in 256 bits.
        charge = FixedPointMathLib.mulDivUp(FixedPointMathLib.abs(int256(unspecified)), cap * avgK, PIPS * WAD);
        if (charge == 0) return 0;

        // Donate to in-range LPs; the donation's negative delta offsets the positive delta returned to the
        // PoolManager. If the swap left no liquidity in range, donate reverts with NoLiquidityToReceiveFees: then
        // hold the charge as claims. Trying is cheaper than reading the liquidity first.
        (uint256 a0, uint256 a1) = specifiedIs0 ? (uint256(0), charge) : (charge, uint256(0));
        if (!_tryDonate(key, a0, a1)) {
            Currency currency = specifiedIs0 ? key.currency1 : key.currency0;
            emit ChargeHeld(id, a0, a1);
            Accrued storage acc = accrued[id];
            if (specifiedIs0) acc.amount1 += uint128(charge);
            else acc.amount0 += uint128(charge);
            _state[id].flags |= HAS_ACCRUED;
            poolManager.mint(address(this), currency.toId(), charge);
        }
    }

    function _avgK(PoolId id, uint24 fee, int256 uStart, int256 uEnd)
        internal
        view
        returns (uint256 avgK, uint256 cap)
    {
        if (uEnd == uStart) return (0, 0);
        State memory s = _state[id];
        uint256 kW;
        uint256 kZ;
        (cap, kW, kZ) = _chargeParams(id, s.flags);
        (int256 w, int256 z) = _widths(kW, kZ, s, fee);
        int256 a = PawtomMath.awayInt(uStart, uEnd, s.muC, w, z);
        if (a <= 0) return (0, cap);
        avgK = FixedPointMathLib.mulDivUp(uint256(a), WAD, FixedPointMathLib.dist(uEnd, uStart));
        if (avgK > WAD) avgK = WAD;
    }

    function _widths(uint256 kW, uint256 kZ, State memory s, uint24 fee) internal view returns (int256 w, int256 z) {
        uint256 sqrtT = s.flags & CUSTOM_PARAMS == 0 && D_TMIN == D_TMAX
            ? D_SQRT_T
            : FixedPointMathLib.sqrt(uint256(s.interval) * WAD * WAD);
        w = int256(kW * s.sigma * sqrtT / (WAD * WAD));
        if (w == 0) w = 1;
        z = _deadZone(kZ, fee);
    }

    /// @dev cap, kW and kZ: from the immutable defaults, or from storage (one slot) for a pool with its own.
    function _chargeParams(PoolId id, uint8 flags) internal view returns (uint256 cap, uint256 kW, uint256 kZ) {
        if (flags & CUSTOM_PARAMS == 0) return (D_CAP, D_KW, D_KZ);
        Params storage p = params[id]; // capPips, kW and kZ share the first slot
        return (p.capPips, p.kW, p.kZ);
    }

    function _paramsOf(PoolId id, uint8 flags) internal view returns (Params memory) {
        return flags & CUSTOM_PARAMS == 0 ? defaultParams() : params[id];
    }

    /// @dev PoolManager.donate(key, amount0, amount1, ""), encoded by hand from the calldata key. Returns false only
    ///      when the pool has no liquidity in range (Pool.NoLiquidityToReceiveFees); any other failure, out-of-gas
    ///      included, reverts the swap, so a tight gas limit cannot turn a donation into a held charge.
    function _tryDonate(PoolKey calldata key, uint256 amount0, uint256 amount1) internal returns (bool ok) {
        address pm = address(poolManager);
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, 0x234266d7) // donate((address,address,uint24,int24,address),uint256,uint256,bytes)
            calldatacopy(add(p, 0x20), key, 0xa0)
            mstore(add(p, 0xc0), amount0)
            mstore(add(p, 0xe0), amount1)
            mstore(add(p, 0x100), 0x100) // offset of hookData, after the 8 head words
            mstore(add(p, 0x120), 0) // empty hookData
            ok := call(gas(), pm, 0, add(p, 0x1c), 0x124, 0, 0)
            if iszero(ok) {
                returndatacopy(p, 0, returndatasize())
                // NoLiquidityToReceiveFees() = 0xa74f97ab
                if iszero(and(eq(returndatasize(), 4), eq(shr(224, mload(p)), 0xa74f97ab))) {
                    revert(p, returndatasize())
                }
            }
        }
    }

    /// @dev PoolId = keccak256(abi.encode(key)): the key's five static words, hashed straight from calldata.
    function _id(PoolKey calldata key) internal pure returns (PoolId id) {
        assembly ("memory-safe") {
            let p := mload(0x40)
            calldatacopy(p, key, 0xa0)
            id := keccak256(p, 0xa0)
        }
    }

    /// @dev The pool's Pool.State slot in the PoolManager (StateLibrary: keccak256(id, POOLS_SLOT = 6)).
    function _poolSlot(PoolId id) internal pure returns (bytes32 slot) {
        assembly ("memory-safe") {
            mstore(0, id)
            mstore(0x20, 6)
            slot := keccak256(0, 0x40)
        }
    }

    /// @dev One PoolManager.extsload(slot) call; reverts are impossible for a view of the PoolManager's own storage.
    function _extsload(bytes32 slot) internal view returns (uint256 value) {
        address pm = address(poolManager);
        assembly ("memory-safe") {
            mstore(0, 0x1e2eaeaf) // extsload(bytes32)
            mstore(0x20, slot)
            if iszero(staticcall(gas(), pm, 0x1c, 0x24, 0, 0x20)) { revert(0, 0) }
            value := mload(0)
        }
    }

    /// @dev slot0's low 160 bits.
    function _sqrtPrice(bytes32 poolSlot) internal view returns (uint160) {
        return uint160(_extsload(poolSlot));
    }

    /// @dev Pool.State.liquidity, at offset 3.
    function _liquidity(bytes32 poolSlot) internal view returns (uint128) {
        return uint128(_extsload(bytes32(uint256(poolSlot) + 3)));
    }

    function _deadZone(uint256 kZ, uint24 fee) internal pure returns (int256) {
        return int256(kZ * fee / PIPS);
    }

    /// @dev Fixed when intervalMin == intervalMax, else (kT * z / sigma)^2 seconds clamped to the bounds.
    function _nextInterval(Params memory p, uint256 sigma, uint24 fee) internal pure returns (uint256 t) {
        if (p.intervalMin == p.intervalMax) return p.intervalMin;
        uint256 r = FixedPointMathLib.fullMulDiv(p.kT, uint256(_deadZone(p.kZ, fee)), sigma); // sqrt(T), 1e18
        if (r > 1e6 * WAD) return p.intervalMax; // far beyond MAX_INTERVAL; also keeps r * r in range
        t = r * r / (WAD * WAD);
        if (t < p.intervalMin) t = p.intervalMin;
        else if (t > p.intervalMax) t = p.intervalMax;
    }

    /// @dev mu_c <- u, and the move since the last collapse (prices only move through swaps) is folded into the
    ///      per-second variance with weight 1 - (1 - alpha)^dt.
    function _collapse(PoolId id, uint24 fee, State memory s, int256 u) internal {
        Params memory p = _paramsOf(id, s.flags);
        uint256 dt = block.timestamp - s.lastCollapse;
        if (dt > MAX_GAP) dt = MAX_GAP;

        uint256 sigma2;
        {
            uint256 prev2 = uint256(s.sigma) * s.sigma / WAD;
            uint256 d = FixedPointMathLib.dist(u, int256(s.muC));
            uint256 sample = d * d / (WAD * dt);
            if (sample > MAX_SAMPLE_RATIO * prev2) sample = MAX_SAMPLE_RATIO * prev2;
            uint256 keep = FixedPointMathLib.rpow(WAD - p.alpha, dt, WAD);
            sigma2 = (keep * prev2 + (WAD - keep) * sample) / WAD;
        }

        uint256 min2 = uint256(p.sigmaMin) * p.sigmaMin / WAD;
        uint256 max2 = uint256(p.sigmaMax) * p.sigmaMax / WAD;
        if (sigma2 < min2) sigma2 = min2;
        else if (sigma2 > max2) sigma2 = max2;

        uint256 sigma = FixedPointMathLib.sqrt(sigma2 * WAD);
        uint256 interval = _nextInterval(p, sigma, fee);
        // Bounded: |u| < 2^79, sigma2 <= 1e18, interval <= MAX_INTERVAL.
        // forge-lint: disable-next-line(unsafe-typecast)
        // A collapse donates any held charges (see _beforeSwap), so HAS_ACCRUED clears.
        _state[id] = State({
            lastCollapse: uint32(block.timestamp),
            interval: uint24(interval),
            flags: s.flags & CUSTOM_PARAMS,
            muC: int80(u),
            sigma: uint104(sigma)
        });
        emit Collapse(id, u, sigma, interval);
    }

    /// @dev Donates held charges at a collapse, which only happens with in-range liquidity (donate reverts without).
    function _donateAccrued(PoolKey calldata key, PoolId id) internal {
        Accrued memory a = accrued[id];

        delete accrued[id];
        emit Donated(id, a.amount0, a.amount1);
        poolManager.donate(key, a.amount0, a.amount1, "");
        if (a.amount0 > 0) poolManager.burn(address(this), key.currency0.toId(), a.amount0);
        if (a.amount1 > 0) poolManager.burn(address(this), key.currency1.toId(), a.amount1);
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
