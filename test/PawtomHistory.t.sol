// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {SwapParams} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

import {PawtomFixture} from "./utils/PawtomFixture.sol";
import {PawtomConfig} from "../script/base/PawtomConfig.sol";

/// @notice Six years of daily ETH/USDC closes (Nov 2020 - Oct 2026) replayed through the real hook: one swap per
///         day moves the pool to that day's Binance close, with one day compressed into one 1 s collapse window.
///         Every step's output and collapse charge must match the Python model (model/history.py) within 1e-6.
contract PawtomHistoryTest is PawtomFixture {
    string constant CSV = "model/history/eth_usdc_daily.csv";

    PoolSwapTest swapper;
    PoolKey replayKey;

    function setUp() public {
        setUpPawtom();
        MockERC20(Currency.unwrap(currency0)).mint(address(this), 1e30);
        MockERC20(Currency.unwrap(currency1)).mint(address(this), 1e30);
        swapper = new PoolSwapTest(poolManager);
        MockERC20(Currency.unwrap(currency0)).approve(address(swapper), type(uint256).max);
        MockERC20(Currency.unwrap(currency1)).approve(address(swapper), type(uint256).max);
    }

    function _fields(string memory line) internal pure returns (string[] memory) {
        return vm.split(line, ",");
    }

    uint256 t0;
    uint256 steps;
    uint256 charged;
    uint256 totalOut;
    uint256 totalCharge;

    function test_replaySixYearsOfDailyEthUsdc() public {
        // Header, then day 0: initialise the replay pool at the first close.
        vm.readLine(CSV);
        string[] memory f = _fields(vm.readLine(CSV));

        replayKey = PoolKey(currency0, currency1, FEE, PawtomConfig.REPLAY_TICK_SPACING, IHooks(address(hook)));
        vm.prank(hookOwner);
        hook.setPoolParams(replayKey, PawtomConfig.replayParams());
        t0 = block.timestamp;
        poolManager.initialize(replayKey, uint160(vm.parseUint(f[2])));
        addFullRange(replayKey, PawtomConfig.REPLAY_LIQUIDITY, address(this));

        for (string memory line = vm.readLine(CSV); bytes(line).length > 0; line = vm.readLine(CSV)) {
            _step(_fields(line));
        }
        vm.closeFile(CSV);

        assertEq(steps, 2190, "six years of daily closes");
        emit log_named_uint("days replayed", steps);
        emit log_named_uint("days charged", charged);
        emit log_named_decimal_uint("collapse charge, bps of arbitrage output", totalCharge * 1e6 / totalOut, 2);
    }

    /// @dev One day: a swap that moves the pool to the day's close, checked against the model.
    function _step(string[] memory f) internal {
        steps++;
        vm.roll(block.number + 1);
        vm.warp(t0 + steps); // one window per day of history

        bool zeroForOne = vm.parseUint(f[3]) == 1;
        vm.recordLogs();
        BalanceDelta d = swapper.swap(
            replayKey,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -1e36, // exact input, stopped by the price limit
                sqrtPriceLimitX96: uint160(vm.parseUint(f[2]))
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        (uint256 charge,) = _parseCharge(vm.getRecordedLogs());
        uint256 grossOut = uint256(int256(zeroForOne ? d.amount1() : d.amount0())) + charge;

        assertApproxEqRel(grossOut, vm.parseUint(f[4]), 1e12, string.concat("output, day ", f[0]));
        uint256 wantCharge = vm.parseUint(f[5]);
        if (wantCharge == 0) assertEq(charge, 0, string.concat("charge, day ", f[0]));
        else assertApproxEqRel(charge, wantCharge, 1e12, string.concat("charge, day ", f[0]));

        if (charge > 0) charged++;
        totalOut += grossOut;
        totalCharge += charge;
    }
}
