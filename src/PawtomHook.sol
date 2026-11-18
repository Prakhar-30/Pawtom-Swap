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
///   - The first swap of each block is a measurement: the reference mu_c collapses to the current log-price.
///   - Between measurements the price state is a Gaussian packet of width w = k_w * sigma_block, where sigma_block
///     is an EWMA of per-block log-price moves (Schrödinger free spreading).
///   - Moves within z = k_z * f0 of mu_c are inside the Heisenberg floor and are never charged.
///   - Beyond it, the trade pays cap * avg(K) on its unspecified amount, where K = 1 - exp(-d^2 / 2w^2) is the lost
///     Born fidelity, averaged over the part of the trade's own price path that moves away from mu_c.
///     The path integral makes the charge additive, so splitting a trade inside one block does not reduce it.
/// @dev The charge is taken in the unspecified currency via `afterSwapReturnDelta`, held as ERC-6909 claims on the
///      PoolManager, and donated to in-range LPs at the first swap of the next block.
///      The contract is non-upgradeable, needs no hookData, and the Quoter result equals settlement.
contract PawtomHook is BaseHook {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;
    using LPFeeLibrary for uint24;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    /// @notice Per-pool parameters. All non-pip values are 1e18 fixed point (log-price units for sigmas).
    struct Params {
        uint24 capPips; // c, max collapse charge in pips (1e6 = 100%), e.g. 4000 = 40 bps
        uint64 kW; // packet width multiplier: w = kW * sigma
        uint64 kZ; // dead-zone multiplier: z = kZ * f0
        uint64 alpha; // EWMA weight per block for sigma^2 (backtest: 0.005e18)
        uint64 sigma0; // initial per-block log-price volatility
        uint64 sigmaMin; // lower clamp for sigma
        uint64 sigmaMax; // upper clamp for sigma
    }

    /// @notice Per-pool measurement state (one storage slot).
    struct State {
        uint64 lastBlock; // block of the last collapse (0 = pool not initialised)
        int96 muC; // collapse point mu_c, log-price * 1e18
        uint96 sigma2; // EWMA of per-block squared log-price move, 1e18 fixed point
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
    event Collapse(PoolId indexed id, uint256 blockNumber, int256 muC, uint256 sigma);
    event CollapseCharge(PoolId indexed id, address indexed sender, Currency currency, uint256 amount, uint256 avgK);
    event Donated(PoolId indexed id, uint256 amount0, uint256 amount1);

    // ---------------------------------------------------------------------
    // Constants / storage
    // ---------------------------------------------------------------------

    uint256 internal constant WAD = 1e18;
    uint256 internal constant PIPS = 1e6;
    /// @dev 96 * ln(2) * 1e18 — removes the Q96 scaling from sqrtPriceX96.
    int256 internal constant LN_2_POW_96 = 66542129333754749704;
    /// @dev Cap on blocks-since-last-collapse used by the sigma update (bounds rpow work, avoids dust variance).
    uint256 internal constant MAX_BLOCK_GAP = 100_000;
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
            afterInitialize: true, // store per-pool params, initial sigma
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
        if (state[id].lastBlock != 0) revert PoolAlreadyInitialized();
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
            _validate(p, key.fee);
            params[id] = p;
        } else {
            _validate(p, key.fee);
        }
        state[id] = State({
            lastBlock: uint64(block.number),
            muC: int96(logPrice(sqrtPriceX96)),
            sigma2: uint96(uint256(p.sigma0) * p.sigma0 / WAD)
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
        if (block.number != s.lastBlock) {
            _donateAccrued(key, id);
            _collapse(id, s, u);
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

    /// @dev surcharge = cap * avgK * |unspecified amount|, rounded up in favour of LPs, held as ERC-6909 claims.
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
        // Resolve the hook's positive delta by minting claims (no token transfer needed).
        poolManager.mint(address(this), currency.toId(), surcharge);

        Accrued storage acc = accrued[id];
        if (specifiedIs0) acc.amount1 += uint128(surcharge);
        else acc.amount0 += uint128(surcharge);

        emit CollapseCharge(id, sender, currency, surcharge, avgK);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice u = ln(P) = 2 * ln(sqrtPriceX96 / 2^96), 1e18 fixed point.
    function logPrice(uint160 sqrtPriceX96) public pure returns (int256) {
        return 2 * (FixedPointMathLib.lnWad(int256(uint256(sqrtPriceX96)) * 1e18) - LN_2_POW_96);
    }

    /// @notice Current packet width w = kW * sigma and dead zone z = kZ * f0 for a pool (1e18 log units).
    function widths(PoolKey calldata key) external view returns (int256 w, int256 z) {
        PoolId id = key.toId();
        return _widths(params[id], state[id], key.fee);
    }

    /// @notice Collapse charge (in pips) a move from the current price to `uEnd` would pay right now.
    /// @dev Assumes the current block's mu_c; informational only — the Quoter is the source of truth.
    function previewChargePips(PoolKey calldata key, int256 uEnd) external view returns (uint256) {
        PoolId id = key.toId();
        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(id);
        uint256 avgK = _avgK(id, key.fee, logPrice(sqrtPriceX96), uEnd);
        return uint256(params[id].capPips) * avgK / WAD;
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _avgK(PoolId id, uint24 fee, int256 uStart, int256 uEnd) internal view returns (uint256 avgK) {
        if (uEnd == uStart) return 0;
        State memory s = state[id];
        (int256 w, int256 z) = _widths(params[id], s, fee);
        int256 a = PawtomMath.awayInt(uStart, uEnd, s.muC, w, z);
        if (a <= 0) return 0;
        avgK = FixedPointMathLib.mulDivUp(uint256(a), WAD, FixedPointMathLib.dist(uEnd, uStart));
        if (avgK > WAD) avgK = WAD;
    }

    function _widths(Params memory p, State memory s, uint24 fee) internal pure returns (int256 w, int256 z) {
        uint256 sigma = FixedPointMathLib.sqrt(uint256(s.sigma2) * WAD);
        w = int256(uint256(p.kW) * sigma / WAD);
        if (w == 0) w = 1; // sigma >= sigmaMin > 0 by validation; guard the division anyway
        z = int256(uint256(p.kZ) * uint256(fee) * (WAD / PIPS) / WAD);
    }

    /// @dev Measurement: mu_c <- u, and fold the last measurement interval into the sigma EWMA.
    ///      Pool prices only move through swaps, so the move since the previous collapse (u - mu_c) is exactly the
    ///      price change over the last `gap` blocks. Its per-block variance d^2/gap is blended with weight
    ///      1 - (1 - alpha)^gap, which reduces to the spec's (1 - alpha) * sigma2 + alpha * d^2 when gap = 1.
    function _collapse(PoolId id, State memory s, int256 u) internal {
        Params memory p = params[id];
        uint256 gap = block.number - s.lastBlock;
        if (gap > MAX_BLOCK_GAP) gap = MAX_BLOCK_GAP;

        uint256 d = FixedPointMathLib.dist(u, int256(s.muC));
        uint256 d2PerBlock = d * d / WAD / gap;
        uint256 keep = FixedPointMathLib.rpow(WAD - p.alpha, gap, WAD);
        uint256 sigma2 = (keep * s.sigma2 + (WAD - keep) * d2PerBlock) / WAD;

        uint256 min2 = uint256(p.sigmaMin) * p.sigmaMin / WAD;
        uint256 max2 = uint256(p.sigmaMax) * p.sigmaMax / WAD;
        if (sigma2 < min2) sigma2 = min2;
        else if (sigma2 > max2) sigma2 = max2;

        // forge-lint: disable-next-line(unsafe-typecast)
        state[id] = State({lastBlock: uint64(block.number), muC: int96(u), sigma2: uint96(sigma2)});
        emit Collapse(id, block.number, u, FixedPointMathLib.sqrt(sigma2 * WAD));
    }

    /// @dev Donate last block(s)' collapse charges to in-range LPs. Skipped while the pool has no in-range liquidity
    ///      (donate would revert); the balance simply carries over.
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
                || p.sigmaMin > p.sigma0 || p.sigma0 > p.sigmaMax || p.sigmaMax > WAD
        ) revert InvalidParams();
    }
}
