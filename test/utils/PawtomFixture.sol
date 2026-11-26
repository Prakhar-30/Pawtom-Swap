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
import {PawtomMath} from "../../src/libraries/PawtomMath.sol";

/// @notice Shared setup: a Pawtom hook pool and a plain v4 pool with the same fee, price and liquidity.
abstract contract PawtomFixture is BaseTest {
    using EasyPosm for IPositionManager;
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    // ETH/USDC 5 bps class on L2 timing (script/base/PawtomConfig.sol ethUsdc5bps): f0 = 4.5 bps, momentum cap 2
    // bps, w = 1.1 sigma, z = 0.111 f0, 60 s measurement lifetime; priority 300,000 x (bid - 0.1 gwei), cap 0.1%.
    // Currency1 plays ETH for the priority charge. Must match V7_DEFAULTS in model/pawtom_model.py.
    uint24 constant FEE = 450;
    int24 constant TICK_SPACING = 10;
    uint64 constant SIGMA0 = 90369611411506; // 0.0007 / sqrt(60), 1e18
    uint32 constant GAP = 60;
    uint64 constant ALPHA = 83333333333333; // 0.005 per minute, per second
    uint24 constant CAP = 200;
    uint24 constant PCAP = 1000;
    uint64 constant FLOOR = 0.1 gwei;
    uint64 constant PK = 300_000;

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
            capPips: CAP,
            priorityCapPips: PCAP,
            kW: 1.1e18,
            kZ: 0.111e18,
            alpha: ALPHA,
            gap: GAP,
            sigma0: SIGMA0,
            sigmaMin: SIGMA0 / 3,
            sigmaMax: SIGMA0 * 3,
            priorityFloor: FLOOR,
            priorityK: PK,
            ethCurrency: 1
        });
    }

    /// @dev Move to the next block, `dt` seconds later.
    function nextBlock(uint256 dt) internal {
        vm.roll(block.number + 1);
        vm.warp(block.timestamp + dt);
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
        (int24 lo, int24 hi, uint256 a0, uint256 a1) = _fullRangeAmounts(key, liquidity);
        (tokenId,) =
            positionManager.mint(key, lo, hi, liquidity, a0, a1, recipient, block.timestamp, Constants.ZERO_BYTES);
    }

    /// @dev Split out of addFullRange to keep its stack shallow under the coverage build (--ir-minimum).
    function _fullRangeAmounts(PoolKey memory key, uint128 liquidity)
        internal
        view
        returns (int24 lo, int24 hi, uint256 a0, uint256 a1)
    {
        lo = TickMath.minUsableTick(key.tickSpacing);
        hi = TickMath.maxUsableTick(key.tickSpacing);
        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        (a0, a1) = LiquidityAmounts.getAmountsForLiquidity(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), liquidity
        );
        (a0, a1) = (a0 + 1, a1 + 1);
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

    /// @dev Exact-in swap on the hook pool, returning the charge as the hook's Charged event reports it.
    function chargedSwapExactIn(bool zeroForOne, uint256 amountIn)
        internal
        returns (uint256 received, uint256 momentum, uint256 priority)
    {
        vm.recordLogs();
        (, received) = swapExactIn(hookKey, zeroForOne, amountIn);
        (momentum, priority) = _parseCharge(vm.getRecordedLogs());
    }

    function chargedSwapExactOut(bool zeroForOne, uint256 amountOut)
        internal
        returns (uint256 paid, uint256 momentum, uint256 priority)
    {
        vm.recordLogs();
        (paid,) = swapExactOut(hookKey, zeroForOne, amountOut);
        (momentum, priority) = _parseCharge(vm.getRecordedLogs());
    }

    /// @dev The charge from the hook's Charged event, checked against what an indexer sees: the PoolManager's Donate
    ///      sent by the hook (or the hook's ChargeHeld when the swap left no liquidity in range).
    function _parseCharge(Vm.Log[] memory logs) internal view returns (uint256 momentum, uint256 priority) {
        uint256 donated;
        uint256 heldDonated;
        for (uint256 i; i < logs.length; i++) {
            Vm.Log memory l = logs[i];
            if (l.emitter == address(poolManager) && l.topics[0] == PM_DONATE_SIG) {
                if (address(uint160(uint256(l.topics[2]))) != address(hook)) continue;
                (uint256 a0, uint256 a1) = abi.decode(l.data, (uint256, uint256));
                donated += a0 + a1;
            } else if (l.emitter == address(hook) && l.topics[0] == PawtomHook.ChargeHeld.selector) {
                (uint256 a0, uint256 a1) = abi.decode(l.data, (uint256, uint256));
                donated += a0 + a1;
            } else if (l.emitter == address(hook) && l.topics[0] == PawtomHook.Donated.selector) {
                (uint256 a0, uint256 a1) = abi.decode(l.data, (uint256, uint256));
                heldDonated += a0 + a1;
            } else if (l.emitter == address(hook) && l.topics[0] == PawtomHook.Charged.selector) {
                (, uint256 m, uint256 p) = abi.decode(l.data, (bool, uint256, uint256));
                momentum += m;
                priority += p;
            }
        }
        require(donated - heldDonated == momentum + priority, "fixture: Charged != donated");
    }

    function hookState()
        internal
        view
        returns (uint32 blockNumber, uint32 blockTime, uint32 prevTime, int80 uStart, int64 delta, uint256 sig)
    {
        return hook.state(hookId);
    }

    function currentU(PoolId id) internal view returns (int256) {
        (uint160 sqrtP,,,) = poolManager.getSlot0(id);
        return hook.logPrice(sqrtP);
    }

    /// @dev The momentum rate (1e18) the hook applies for a measured move `delta`, computed independently here.
    function expectedRate(int256 delta, uint256 sig) internal pure returns (uint256) {
        uint256 d = delta < 0 ? uint256(-delta) : uint256(delta);
        uint256 z = uint256(0.111e18) * FEE / 1e6;
        if (d <= z) return 0;
        uint256 w = uint256(1.1e18) * sig / 1e18;
        return uint256(CAP) * PawtomMath.kernel(d - z, w) / 1e6;
    }
}
