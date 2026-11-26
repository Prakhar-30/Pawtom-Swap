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
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

import {PawtomMath} from "./libraries/PawtomMath.sol";

/// @title PawtomHook (v7: measured momentum)
/// @notice Every swap pays the pool's static LP fee. On top of it the hook charges, and donates to in-range LPs in the
///         same swap, two oracle-free charges aimed at informed flow:
///         - Momentum: at the first swap of each block the hook measures the last active block's net log-price move
///           delta. A swap that continues delta while it is at most `gap` seconds old pays
///           cap * K(|delta| - z) of its unspecified amount, with K(x) = 1 - exp(-x^2 / 2w^2), w = kW * sigma, z = kZ
///           * fee and sigma an EWMA of per-second volatility measured from the same block moves. Swaps against
///           the move, swaps in a quiet market and swaps after the pool has been idle pay only the LP fee.
///         - Priority: a transaction that bids a priority fee above `priorityFloor` (Unichain's builder orders by it)
///           pays priorityK * (priority fee - floor) wei of ETH, once per pool and transaction, in the unspecified
///           currency at the pool's price, capped at priorityCapPips of the unspecified amount.
/// @dev Measured on 30,562 real Unichain ETH/USDC swaps against Binance's one-second price (model/flow_eval.py), these
///      charge informed flow more per dollar than uninformed flow, the reverse of v6's fixed-window reference. A
///      measurement needs in-range liquidity: a move made while the pool had none is never charged.
contract PawtomHook is BaseHook {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using LPFeeLibrary for uint24;

    /// @notice Per-pool parameters. Values other than pips, seconds, wei and the currency index are 1e18 fixed point.
    struct Params {
        uint24 capPips; // momentum charge cap, pips (1e6 = 100%)
        uint24 priorityCapPips; // priority charge cap, pips of the unspecified amount
        uint64 kW; // kernel width: w = kW * sigma (sigma per second)
        uint64 kZ; // dead zone: z = kZ * fee
        uint64 alpha; // EWMA weight per second for sigma^2
        uint32 gap; // seconds a block's move stays a measurement
        uint64 sigma0; // initial per-second volatility
        uint64 sigmaMin;
        uint64 sigmaMax;
        uint64 priorityFloor; // priority fee per gas, wei, that is never charged
        uint64 priorityK; // ETH charged per wei of priority fee per gas above the floor
        uint8 ethCurrency; // 0 or 1: the pool's ETH (or WETH) currency; NO_ETH: priority charge off
    }

    /// @notice Per-pool measurement state (one slot).
    struct State {
        uint32 blockNumber; // block of the current measurement (0 = pool not initialised)
        uint32 blockTime; // its timestamp
        uint32 prevTime; // timestamp of the block whose move `delta` is
        int80 uStart; // log-price at the start of the current block, 1e18
        int64 delta; // the last active block's net log-price move, 1e18 (0 if it is not a measurement)
        uint8 flags; // CUSTOM_PARAMS | HAS_ACCRUED | UNBACKED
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
    /// @notice A block's move was measured at the first swap of the next active block.
    event Measured(PoolId indexed id, int256 delta, uint256 sigmaPerSecond);
    /// @notice A swap paid a charge: its momentum and priority parts, in the unspecified currency.
    /// @dev The PoolManager's Donate (sender = this hook) in the same swap carries the donated total.
    event Charged(PoolId indexed id, bool inCurrency0, uint256 momentum, uint256 priority);
    /// @notice A charge the swap could not donate (it left no liquidity in range), held until the next measurement.
    event ChargeHeld(PoolId indexed id, uint256 amount0, uint256 amount1);
    event Donated(PoolId indexed id, uint256 amount0, uint256 amount1);

    uint256 internal constant WAD = 1e18;
    uint256 internal constant PIPS = 1e6;
    uint8 internal constant NO_ETH = 2;
    int256 internal constant LN_2_POW_96 = 66542129333754749704; // 96 * ln(2), 1e18
    uint256 internal constant MAX_GAP = 7 days; // bounds the elapsed time folded into sigma
    uint256 internal constant MAX_MEASURE_GAP = 1 days;
    uint256 internal constant MIN_SIGMA = 1e9; // keeps sigma^2 (1e18 fixed point) non-zero
    /// @dev A block's move counts at most 4 sigma in the volatility sample, so one push cannot spike sigma (PWT-13).
    uint256 internal constant MAX_SAMPLE_RATIO = 16;
    /// @dev ETH amounts above this are clamped before conversion, so the conversion can never overflow.
    uint256 internal constant MAX_ETH = 1 << 120;
    /// @dev Transient set of pools whose priority charge this transaction has paid: slot = keccak(id, salt).
    bytes32 internal constant PRIORITY_SALT = keccak256("pawtom.priorityPaid");
    uint8 internal constant CUSTOM_PARAMS = 1;
    uint8 internal constant HAS_ACCRUED = 2;
    /// @dev The current block started without liquidity in range: its move will not be a measurement.
    uint8 internal constant UNBACKED = 4;

    /// @notice May set a pool's parameters before it is initialised; has no other powers.
    address public immutable owner;

    // Default parameters, in bytecode so that pools using them never read parameters from storage.
    uint24 internal immutable D_CAP;
    uint24 internal immutable D_PCAP;
    uint64 internal immutable D_KW;
    uint64 internal immutable D_KZ;
    uint64 internal immutable D_ALPHA;
    uint32 internal immutable D_GAP;
    uint64 internal immutable D_SIGMA0;
    uint64 internal immutable D_SMIN;
    uint64 internal immutable D_SMAX;
    uint64 internal immutable D_PFLOOR;
    uint64 internal immutable D_PK;
    uint8 internal immutable D_ETH;

    /// @notice A pool's parameters (written at initialisation for every pool, for reading).
    mapping(PoolId => Params) public params;
    mapping(PoolId => State) internal _state;
    /// @notice A pool's per-second volatility, 1e18.
    mapping(PoolId => uint256) public sigma;
    mapping(PoolId => Accrued) public accrued;

    constructor(IPoolManager _poolManager, address _owner, Params memory p) BaseHook(_poolManager) {
        if (_owner == address(0)) revert NotOwner();
        _validate(p, 0);
        owner = _owner;
        (D_CAP, D_PCAP, D_KW, D_KZ, D_ALPHA, D_GAP) = (p.capPips, p.priorityCapPips, p.kW, p.kZ, p.alpha, p.gap);
        (D_SIGMA0, D_SMIN, D_SMAX) = (p.sigma0, p.sigmaMin, p.sigmaMax);
        (D_PFLOOR, D_PK, D_ETH) = (p.priorityFloor, p.priorityK, p.ethCurrency);
    }

    /// @notice The parameters pools use unless the owner set their own before initialisation.
    function defaultParams() public view returns (Params memory) {
        return Params({
            capPips: D_CAP,
            priorityCapPips: D_PCAP,
            kW: D_KW,
            kZ: D_KZ,
            alpha: D_ALPHA,
            gap: D_GAP,
            sigma0: D_SIGMA0,
            sigmaMin: D_SMIN,
            sigmaMax: D_SMAX,
            priorityFloor: D_PFLOOR,
            priorityK: D_PK,
            ethCurrency: D_ETH
        });
    }

    /// @notice A pool's measurement state.
    function state(PoolId id)
        external
        view
        returns (
            uint32 blockNumber,
            uint32 blockTime,
            uint32 prevTime,
            int80 uStart,
            int64 delta,
            uint256 sigmaPerSecond
        )
    {
        State memory s = _state[id];
        return (s.blockNumber, s.blockTime, s.prevTime, s.uStart, s.delta, sigma[id]);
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
        if (_state[id].blockNumber != 0) revert PoolAlreadyInitialized();
        _validate(p, key.fee);
        params[id] = p;
        emit PoolParamsSet(id, p);
    }

    /// @notice u = ln(P) = 2 * ln(sqrtPriceX96 / 2^96), 1e18 fixed point.
    function logPrice(uint160 sqrtPriceX96) public pure returns (int256) {
        return 2 * (FixedPointMathLib.lnWad(int256(uint256(sqrtPriceX96)) * 1e18) - LN_2_POW_96);
    }

    /// @notice The momentum charge rate (1e18 = 100% of the unspecified amount) a swap in each direction would pay
    ///         if it executed now, in the current block: what a frontend shows before the trader signs. A swap that
    ///         lands in a later block is measured against that block's state instead.
    /// @return upRate rate for a swap that raises the price (oneForZero); downRate for one that lowers it.
    function momentumRates(PoolKey calldata key) external view returns (uint256 upRate, uint256 downRate) {
        PoolId id = key.toId();
        State memory s = _state[id];
        if (s.blockNumber == 0) return (0, 0);
        bytes32 poolSlot = _poolSlot(id);
        int256 delta = s.delta;
        uint256 prevTime = s.prevTime;
        uint256 sig = sigma[id];
        Params memory p = _paramsOf(id, s.flags);
        if (block.number != s.blockNumber) {
            // the next swap measures the block that started at uStart, if it started and ends backed
            if (_liquidity(poolSlot) == 0 || s.flags & UNBACKED != 0) return (0, 0);
            delta = _clampDelta(logPrice(_sqrtPrice(poolSlot)) - s.uStart);
            prevTime = s.blockTime;
            sig = _nextSigma(p, sig, delta, block.timestamp - s.blockTime);
        }
        if (delta == 0 || block.timestamp > prevTime + p.gap) return (0, 0);
        uint256 rate = _kernelRate(p, key.fee, sig, delta);
        return delta > 0 ? (rate, uint256(0)) : (uint256(0), rate);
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
        // Bounded: block numbers and times fit 32 bits until 2106; |u| < 2^79.
        // forge-lint: disable-next-line(unsafe-typecast)
        _state[id] = State({
            blockNumber: uint32(block.number),
            blockTime: uint32(block.timestamp),
            prevTime: uint32(block.timestamp),
            // forge-lint: disable-next-line(unsafe-typecast)
            uStart: int80(logPrice(sqrtPriceX96)),
            delta: 0,
            flags: flags
        });
        sigma[id] = p.sigma0;
        return BaseHook.afterInitialize.selector;
    }

    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = _id(key);
        State memory s = _state[id];
        // Only the first swap of a block measures; later swaps in the block share its measurement.
        // forge-lint: disable-next-line(unsafe-typecast)
        if (uint32(block.number) != s.blockNumber) {
            bytes32 poolSlot = _poolSlot(id);
            _measure(key, id, s, logPrice(_sqrtPrice(poolSlot)), _liquidity(poolSlot) > 0);
        }
        return (BaseHook.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    /// @dev First swap of a new block: the move since the last block's start (prices move only through swaps) is
    ///      the last active block's measurement. It counts only if that block started with liquidity in range and
    ///      the pool still has some: without, any dust swap can move the price anywhere (to MIN/MAX_TICK after a
    ///      drain), so a move into, out of or across an empty range is not information (PWT-11).
    function _measure(PoolKey calldata key, PoolId id, State memory s, int256 u, bool liquid) internal {
        int64 delta = 0; // unless the closing block is a measurement
        if (liquid && s.flags & UNBACKED == 0) {
            Params memory p = _paramsOf(id, s.flags);
            delta = _clampDelta(u - s.uStart);
            uint256 sig = _nextSigma(p, sigma[id], delta, block.timestamp - s.blockTime);
            sigma[id] = sig;
            emit Measured(id, delta, sig);
        }
        // Held charges go to LPs at the first block that starts with liquidity in range.
        bool donateHeld = liquid && s.flags & HAS_ACCRUED != 0;
        uint8 flags = s.flags & CUSTOM_PARAMS;
        if (!liquid) flags |= UNBACKED | (s.flags & HAS_ACCRUED);
        // Effects before interactions (PWT-17): the state is final before the PoolManager is called.
        // forge-lint: disable-next-line(unsafe-typecast)
        _state[id] = State({
            blockNumber: uint32(block.number),
            blockTime: uint32(block.timestamp),
            prevTime: s.blockTime,
            // forge-lint: disable-next-line(unsafe-typecast)
            uStart: int80(u),
            delta: delta,
            flags: flags
        });
        if (donateHeld) _donateAccrued(key, id);
    }

    /// @dev sigma^2 <- clamp(keep * sigma^2 + (1 - keep) * min(delta^2 / dt, 16 sigma^2)), keep = (1 - alpha)^dt.
    function _nextSigma(Params memory p, uint256 sig, int256 delta, uint256 dt) internal pure returns (uint256) {
        if (dt == 0) dt = 1; // two blocks with one timestamp
        if (dt > MAX_GAP) dt = MAX_GAP;
        uint256 prev2 = sig * sig / WAD;
        uint256 d = FixedPointMathLib.abs(delta);
        uint256 sample = d * d / (WAD * dt);
        if (sample > MAX_SAMPLE_RATIO * prev2) sample = MAX_SAMPLE_RATIO * prev2;
        uint256 keep = FixedPointMathLib.rpow(WAD - p.alpha, dt, WAD);
        uint256 s2 = (keep * prev2 + (WAD - keep) * sample) / WAD;
        uint256 min2 = uint256(p.sigmaMin) * p.sigmaMin / WAD;
        uint256 max2 = uint256(p.sigmaMax) * p.sigmaMax / WAD;
        if (s2 < min2) s2 = min2;
        else if (s2 > max2) s2 = max2;
        return FixedPointMathLib.sqrt(s2 * WAD);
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
        return (BaseHook.afterSwap.selector, int128(int256(charge))); // charge < |unspecified| <= type(int128).max
    }

    function _takeCharge(PoolKey calldata key, SwapParams calldata swapParams, BalanceDelta delta)
        internal
        returns (uint256 charge)
    {
        PoolId id = _id(key);
        // The unspecified side is the output of an exact-input swap and the input of an exact-output swap.
        bool specifiedIs0 = (swapParams.amountSpecified < 0) == swapParams.zeroForOne;
        uint256 unspecified = FixedPointMathLib.abs(int256(specifiedIs0 ? delta.amount1() : delta.amount0()));
        if (unspecified == 0) return 0;

        State memory s = _state[id];
        Params memory p = _paramsOf(id, s.flags);
        // A zeroForOne swap lowers the price, a oneForZero swap raises it.
        uint256 momentum = _momentumCharge(id, key.fee, s, p, !swapParams.zeroForOne, unspecified);
        uint256 priority = _priorityCharge(id, p, specifiedIs0, unspecified);
        charge = momentum + priority;
        if (charge == 0) return 0;
        emit Charged(id, !specifiedIs0, momentum, priority);
        _settle(key, id, specifiedIs0, charge);
    }

    /// @dev cap * K(|delta| - z) of the unspecified amount, rounded up, for a swap that continues the measured move
    ///      while the measurement is fresh; else 0.
    function _momentumCharge(PoolId id, uint24 fee, State memory s, Params memory p, bool up, uint256 unspecified)
        internal
        view
        returns (uint256)
    {
        if (s.delta == 0 || up != (s.delta > 0) || block.timestamp > uint256(s.prevTime) + p.gap) return 0;
        // |unspecified| < 2^128 and the rate <= 1e18: the product fits in 256 bits.
        return FixedPointMathLib.mulDivUp(unspecified, _kernelRate(p, fee, sigma[id], s.delta), WAD);
    }

    /// @dev Donate the charge to in-range LPs; the donation's negative delta offsets the positive delta returned to
    ///      the PoolManager. If the swap left no liquidity in range, donate reverts with NoLiquidityToReceiveFees:
    ///      then hold the charge as claims. Trying is cheaper than reading the liquidity first.
    function _settle(PoolKey calldata key, PoolId id, bool specifiedIs0, uint256 charge) internal {
        (uint256 a0, uint256 a1) = specifiedIs0 ? (uint256(0), charge) : (charge, uint256(0));
        if (_tryDonate(key, a0, a1)) return;
        Currency currency = specifiedIs0 ? key.currency1 : key.currency0;
        emit ChargeHeld(id, a0, a1);
        Accrued storage acc = accrued[id];
        // forge-lint: disable-next-line(unsafe-typecast)
        if (specifiedIs0) acc.amount1 += uint128(charge);
        // forge-lint: disable-next-line(unsafe-typecast)
        else acc.amount0 += uint128(charge);
        _state[id].flags |= HAS_ACCRUED;
        poolManager.mint(address(this), currency.toId(), charge);
    }

    /// @dev cap * K(|delta| - z) with w = kW * sigma, as a 1e18 fraction of the unspecified amount.
    function _kernelRate(Params memory p, uint24 fee, uint256 sig, int256 delta) internal pure returns (uint256) {
        uint256 d = FixedPointMathLib.abs(delta);
        uint256 z = uint256(p.kZ) * fee / PIPS;
        if (d <= z) return 0;
        uint256 w = uint256(p.kW) * sig / WAD;
        if (w == 0) w = 1;
        return uint256(p.capPips) * PawtomMath.kernel(d - z, w) / PIPS;
    }

    /// @dev priorityK * (priority fee per gas - floor) wei of ETH, once per pool and transaction, in the unspecified
    ///      currency at the pool's price after the swap, capped at priorityCapPips of the unspecified amount. A
    ///      gas price at or below the base fee (L1 deposits run at 0) is no priority bid.
    function _priorityCharge(PoolId id, Params memory p, bool specifiedIs0, uint256 unspecified)
        internal
        returns (uint256 charge)
    {
        if (p.ethCurrency == NO_ETH || p.priorityK == 0) return 0;
        uint256 eth = _priorityEth(p);
        if (eth == 0 || !_firstPriorityInTx(id)) return 0;
        // The unspecified currency is currency1 when the specified one is currency0.
        if ((p.ethCurrency == 1) == specifiedIs0) charge = eth;
        else charge = PawtomMath.ethTo(eth, _sqrtPrice(_poolSlot(id)), p.ethCurrency == 0);
        uint256 cap = unspecified * p.priorityCapPips / PIPS;
        if (charge > cap) charge = cap;
    }

    /// @dev priorityK * (tx.gasprice - block.basefee - floor) wei, or 0 if the bid is at or below the floor (a gas
    ///      price at or below the base fee, as for L1 deposits at 0, is no bid), clamped to MAX_ETH.
    function _priorityEth(Params memory p) internal view returns (uint256) {
        uint256 threshold = block.basefee + p.priorityFloor;
        if (tx.gasprice <= threshold) return 0;
        uint256 over = tx.gasprice - threshold;
        return over > MAX_ETH / p.priorityK ? MAX_ETH : over * p.priorityK;
    }

    /// @dev True the first time it is called for a pool in a transaction (transient storage), false after.
    function _firstPriorityInTx(PoolId id) internal returns (bool first) {
        bytes32 salt = PRIORITY_SALT;
        assembly ("memory-safe") {
            mstore(0, id)
            mstore(0x20, salt)
            let slot := keccak256(0, 0x40)
            first := iszero(tload(slot))
            if first { tstore(slot, 1) }
        }
    }

    function _clampDelta(int256 d) internal pure returns (int64) {
        if (d > type(int64).max) return type(int64).max;
        if (d < -type(int64).max) return -type(int64).max;
        // forge-lint: disable-next-line(unsafe-typecast)
        return int64(d);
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

    /// @dev Donates held charges at a measurement, which only happens with in-range liquidity.
    function _donateAccrued(PoolKey calldata key, PoolId id) internal {
        Accrued memory a = accrued[id];
        delete accrued[id];
        emit Donated(id, a.amount0, a.amount1);
        poolManager.donate(key, a.amount0, a.amount1, "");
        if (a.amount0 > 0) poolManager.burn(address(this), key.currency0.toId(), a.amount0);
        if (a.amount1 > 0) poolManager.burn(address(this), key.currency1.toId(), a.amount1);
    }

    /// @dev kW and kZ are uint64, so at most ~18.4 (1e18 fixed point).
    function _validate(Params memory p, uint24 fee) internal pure {
        if (
            p.capPips == 0 || uint256(p.capPips) + p.priorityCapPips + fee >= PIPS || p.kW == 0 || p.alpha > WAD
                || p.sigmaMin < MIN_SIGMA || p.sigmaMin > p.sigma0 || p.sigma0 > p.sigmaMax || p.sigmaMax > WAD
                || p.gap == 0 || p.gap > MAX_MEASURE_GAP || p.ethCurrency > NO_ETH
        ) {
            revert InvalidParams();
        }
    }
}
