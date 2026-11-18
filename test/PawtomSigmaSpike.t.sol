// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {console2} from "forge-std/console2.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {Constants} from "@uniswap/v4-core/test/utils/Constants.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

import {PawtomFixture} from "./utils/PawtomFixture.sol";

/// @notice PWT-13: one large move across a window boundary used to drive sigma to sigmaMax (7 -> 21 bps/min) for
///         ~125 tokens of fees and charges on this 1M pool, saving arbitrageurs ~64 tokens of charges in the next 140
///         windows and more after, so an attacker who also does the arbitrage could profit. A window's move now counts
///         at most 4 sigma, so the same push barely moves sigma and saves almost nothing.
/// @dev Two identical hook pools run the same 140-window market path (a random walk of 2-30 bps moves, each traded
///      by an arbitrageur). On one of them an attacker first pushes the price 3% just before a window closes and
///      trades it back just after. The attacker's cost is compared with what every
///      arbitrageur together saves in charges on the attacked pool, as an upper bound on the attacker's gain.
contract PawtomSigmaSpikeTest is PawtomFixture {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    PoolKey twinKey;

    function setUp() public {
        setUpPawtom();
        twinKey = PoolKey(currency0, currency1, FEE, 20, IHooks(address(hook)));
        poolManager.initialize(twinKey, Constants.SQRT_PRICE_1_1);
        addFullRange(twinKey, LIQUIDITY, address(this));
        nextWindow();
    }

    /// @dev Exact-in swap moving the price by `tenthBps` tenths of a bp (up = token1 more expensive... price up).
    function _move(PoolKey memory k, bool up, uint256 tenthBps)
        internal
        returns (uint256 paid, uint256 recv, uint256 c)
    {
        (uint160 sqrtP,,,) = poolManager.getSlot0(k.toId());
        uint128 liq = poolManager.getLiquidity(k.toId());
        uint256 f = uint256(FixedPointMathLib.expWad(int256(tenthBps * 1e18 / 200_000)));
        uint256 net;
        bool zeroForOne = !up; // token0 in lowers the price (token1 per token0)
        if (zeroForOne) {
            net = SqrtPriceMath.getAmount0Delta(uint160(uint256(sqrtP) * 1e18 / f), sqrtP, liq, true);
        } else {
            net = SqrtPriceMath.getAmount1Delta(sqrtP, uint160(uint256(sqrtP) * f / 1e18), liq, true);
        }
        vm.recordLogs();
        (paid, recv) = swapExactIn(k, zeroForOne, net * 1e6 / (1e6 - FEE) + 1);
        (c,) = _parseCharge(vm.getRecordedLogs());
    }

    function _sigmaBpsPerMin(PoolKey memory k) internal view returns (uint256) {
        (,,, uint104 s2) = hook.state(k.toId());
        // sigma per second (1e18) * sqrt(60) * 1e4 bps * 100, i.e. in hundredths of a bp per minute
        return FixedPointMathLib.sqrt(uint256(s2) * 1e18) * 77459667 / 1e19;
    }

    function test_sigmaSpike_onePushCannotInflateSigma() public {
        // Attack on hookKey only: push the price down 3% just before the window closes, back just after.
        (uint256 paid1, uint256 recv1,) = _move(hookKey, false, 3000);
        nextWindow();
        (uint256 paid2, uint256 recv2,) = _move(hookKey, true, 3000);
        // Both tokens trade near 1:1 here, so the attacker's loss in token units is what they paid minus received.
        uint256 attackCost = (paid1 + paid2) - (recv1 + recv2);
        uint256 sigmaAttacked = _sigmaBpsPerMin(hookKey);
        uint256 sigmaControl = _sigmaBpsPerMin(twinKey);
        console2.log("attacker cost (tokens, 1e18)", attackCost);
        console2.log("sigma after attack, 0.01 bps/min", sigmaAttacked);
        console2.log("sigma control, 0.01 bps/min", sigmaControl);
        assertLe(sigmaAttacked, 728, "one push raises sigma^2 by at most ~7.5%: 7.00 -> at most 7.28 bps/min");

        // The same market on both pools: 140 windows (~2.3 h, sigma's half-life at alpha = 0.005/min).
        uint256 chargesAttacked;
        uint256 chargesControl;
        uint256 seed = 0x5eed;
        for (uint256 i; i < 140; i++) {
            nextWindow();
            seed = uint256(keccak256(abi.encode(seed)));
            bool up = seed & 1 == 1;
            uint256 size = 20 + (seed >> 8) % 281; // 2.0 .. 30.0 bps
            (,, uint256 cA) = _move(hookKey, up, size);
            (,, uint256 cC) = _move(twinKey, up, size);
            chargesAttacked += cA;
            chargesControl += cC;
        }
        uint256 saved = chargesControl > chargesAttacked ? chargesControl - chargesAttacked : 0;
        console2.log("arbitrage charges, control pool", chargesControl);
        console2.log("arbitrage charges, attacked pool", chargesAttacked);
        console2.log("saved by all arbitrageurs together", saved);
        console2.log("sigma at the end: attacked / control, 0.01 bps/min", _sigmaBpsPerMin(hookKey));
        console2.log("                                             ", _sigmaBpsPerMin(twinKey));
        assertGt(attackCost, saved * 20, "the attack costs over 20x what every arbitrageur together saves");
    }
}
