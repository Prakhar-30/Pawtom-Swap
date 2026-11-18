// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {LiquidityAmounts} from "@uniswap/v4-core/test/utils/LiquidityAmounts.sol";
import {Constants} from "@uniswap/v4-core/test/utils/Constants.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";

import {EasyPosm} from "./libraries/EasyPosm.sol";
import {BaseTest} from "./BaseTest.sol";

import {PawtomHook} from "../../src/PawtomHook.sol";

/// @notice Shared setup: a Pawtom hook pool and a plain v4 pool with the same fee, price and liquidity.
abstract contract PawtomFixture is BaseTest {
    using EasyPosm for IPositionManager;
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    // ETH/USDC 5 bps class (section 3.5) on L2 timing: f0 = 4.5 bps, c = 40 bps, k_w = k_z = 1, fixed 60 s window.
    // sigma0 = 7 bps per minute (the backtest's per-block sigma) = 0.0007 / sqrt(60) per second.
    // Must match BASE_POOL in model/pawtom_model.py.
    uint24 constant FEE = 450;
    int24 constant TICK_SPACING = 10;
    uint64 constant SIGMA0 = 90369611411506; // 0.0007 / sqrt(60), 1e18
    uint32 constant WINDOW = 60;
    uint64 constant ALPHA = 83333333333333; // 0.005 per minute, per second

    bytes32 constant PM_DONATE_SIG = keccak256("Donate(bytes32,address,uint256,uint256)");

    Currency currency0;
    Currency currency1;

    PawtomHook hook;
    PoolKey hookKey;
    PoolKey plainKey;
    PoolId hookId;
    PoolId plainId;

    uint256 hookTokenId;
    uint256 plainTokenId;
    uint128 constant LIQUIDITY = 1_000_000e18; // ~1M of each token at price 1

    address hookOwner = makeAddr("hookOwner");

    function defaultParams() internal pure returns (PawtomHook.Params memory) {
        return PawtomHook.Params({
            capPips: 4000,
            kW: 1e18,
            kZ: 1e18,
            alpha: ALPHA,
            intervalMin: WINDOW,
            intervalMax: WINDOW,
            kT: 1.5e18,
            sigma0: SIGMA0,
            sigmaMin: SIGMA0 / 3,
            sigmaMax: SIGMA0 * 3
        });
    }

    /// @dev Same as defaultParams() but with an adaptive 12..300 s window (ADAPTIVE_POOL in the model).
    function adaptiveParams() internal pure returns (PawtomHook.Params memory p) {
        p = defaultParams();
        p.intervalMin = 12;
        p.intervalMax = 300;
    }

    /// @dev Move to the next block and past the current collapse window.
    function nextWindow() internal {
        vm.roll(block.number + 1);
        vm.warp(block.timestamp + WINDOW);
    }

    function hookFlags() internal pure returns (uint160) {
        return uint160(
            Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
    }

    function setUpPawtom() internal {
        deployArtifactsAndLabel();
        (currency0, currency1) = deployCurrencyPair();

        address hookAddr = address(hookFlags() ^ (0x4444 << 144));
        deployCodeTo("PawtomHook.sol:PawtomHook", abi.encode(poolManager, hookOwner, defaultParams()), hookAddr);
        hook = PawtomHook(hookAddr);
        vm.label(hookAddr, "PawtomHook");

        hookKey = PoolKey(currency0, currency1, FEE, TICK_SPACING, IHooks(hookAddr));
        plainKey = PoolKey(currency0, currency1, FEE, TICK_SPACING, IHooks(address(0)));
        hookId = hookKey.toId();
        plainId = plainKey.toId();

        poolManager.initialize(hookKey, Constants.SQRT_PRICE_1_1);
        poolManager.initialize(plainKey, Constants.SQRT_PRICE_1_1);

        hookTokenId = addFullRange(hookKey, LIQUIDITY, address(this));
        plainTokenId = addFullRange(plainKey, LIQUIDITY, address(this));
    }

    function addFullRange(PoolKey memory key, uint128 liquidity, address recipient) internal returns (uint256 tokenId) {
        int24 lo = TickMath.minUsableTick(key.tickSpacing);
        int24 hi = TickMath.maxUsableTick(key.tickSpacing);
        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        (uint256 a0, uint256 a1) = LiquidityAmounts.getAmountsForLiquidity(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), liquidity
        );
        (tokenId,) = positionManager.mint(
            key, lo, hi, liquidity, a0 + 1, a1 + 1, recipient, block.timestamp, Constants.ZERO_BYTES
        );
    }

    // ---------------------------------------------------------------------
    // Swaps (amounts are always positive; returns what the trader paid / received)
    // ---------------------------------------------------------------------

    function swapExactIn(PoolKey memory key, bool zeroForOne, uint256 amountIn)
        internal
        returns (uint256 paid, uint256 received)
    {
        BalanceDelta d = swapRouter.swapExactTokensForTokens({
            amountIn: amountIn,
            amountOutMin: 0,
            zeroForOne: zeroForOne,
            poolKey: key,
            hookData: Constants.ZERO_BYTES,
            receiver: address(this),
            deadline: block.timestamp + 1
        });
        (paid, received) = _split(d, zeroForOne);
    }

    function swapExactOut(PoolKey memory key, bool zeroForOne, uint256 amountOut)
        internal
        returns (uint256 paid, uint256 received)
    {
        BalanceDelta d = swapRouter.swapTokensForExactTokens({
            amountOut: amountOut,
            amountInMax: type(uint256).max,
            zeroForOne: zeroForOne,
            poolKey: key,
            hookData: Constants.ZERO_BYTES,
            receiver: address(this),
            deadline: block.timestamp + 1
        });
        (paid, received) = _split(d, zeroForOne);
    }

    function _split(BalanceDelta d, bool zeroForOne) private pure returns (uint256 paid, uint256 received) {
        int128 a0 = d.amount0();
        int128 a1 = d.amount1();
        if (zeroForOne) {
            paid = uint256(int256(-a0));
            received = uint256(int256(a1));
        } else {
            paid = uint256(int256(-a1));
            received = uint256(int256(a0));
        }
    }

    /// @dev Exact-in swap on the hook pool, returning the collapse charge parsed from the hook's event.
    function chargedSwapExactIn(bool zeroForOne, uint256 amountIn)
        internal
        returns (uint256 received, uint256 surcharge, uint256 avgK)
    {
        vm.recordLogs();
        (, received) = swapExactIn(hookKey, zeroForOne, amountIn);
        (surcharge, avgK) = _parseCharge(vm.getRecordedLogs());
    }

    function chargedSwapExactOut(bool zeroForOne, uint256 amountOut)
        internal
        returns (uint256 paid, uint256 surcharge, uint256 avgK)
    {
        vm.recordLogs();
        (paid,) = swapExactOut(hookKey, zeroForOne, amountOut);
        (surcharge, avgK) = _parseCharge(vm.getRecordedLogs());
    }

    /// @dev The charge as an indexer sees it: the PoolManager's Donate events sent by the hook, plus charges held
    ///      (ChargeHeld), minus donations of previously held charges (the hook's Donated). avgK is recovered from the
    ///      charge and the unspecified amount in the PoolManager's Swap event: charge = ceil(cap * avgK * |unspec|).
    function _parseCharge(Vm.Log[] memory logs) internal view returns (uint256 surcharge, uint256 avgK) {
        uint256 heldDonated;
        int256 swap0;
        int256 swap1;
        bool in0;
        bytes32 id;
        for (uint256 i; i < logs.length; i++) {
            Vm.Log memory l = logs[i];
            if (l.emitter == address(poolManager) && l.topics[0] == PM_DONATE_SIG) {
                if (address(uint160(uint256(l.topics[2]))) != address(hook)) continue;
                (uint256 a0, uint256 a1) = abi.decode(l.data, (uint256, uint256));
                surcharge += a0 + a1;
                in0 = a0 > 0;
                id = l.topics[1];
            } else if (l.emitter == address(hook) && l.topics[0] == PawtomHook.ChargeHeld.selector) {
                (uint256 a0, uint256 a1) = abi.decode(l.data, (uint256, uint256));
                surcharge += a0 + a1;
                in0 = a0 > 0;
                id = l.topics[1];
            } else if (l.emitter == address(hook) && l.topics[0] == PawtomHook.Donated.selector) {
                (uint256 a0, uint256 a1) = abi.decode(l.data, (uint256, uint256));
                heldDonated += a0 + a1;
            } else if (l.emitter == address(poolManager) && l.topics[0] == IPoolManager.Swap.selector) {
                (swap0, swap1) = abi.decode(l.data, (int128, int128));
            }
        }
        surcharge -= heldDonated;
        if (surcharge == 0) return (0, 0);
        uint256 unspec = uint256(in0 ? (swap0 < 0 ? -swap0 : swap0) : (swap1 < 0 ? -swap1 : swap1));
        (uint24 cap,,,,,,,,,) = hook.params(PoolId.wrap(id));
        avgK = surcharge * 1e24 / (uint256(cap) * unspec);
        if (avgK > 1e18) avgK = 1e18;
    }

    function hookState() internal view returns (uint40 lastCollapse, uint32 interval, int80 muC, uint104 sigma2) {
        (lastCollapse, interval, muC, sigma2) = hook.state(hookId);
    }

    function currentU(PoolId id) internal view returns (int256) {
        (uint160 sqrtP,,,) = poolManager.getSlot0(id);
        return hook.logPrice(sqrtP);
    }
}
