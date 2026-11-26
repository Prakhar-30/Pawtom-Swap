// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Constants} from "@uniswap/v4-core/test/utils/Constants.sol";

import {PawtomFixture} from "./utils/PawtomFixture.sol";
import {PawtomHook} from "../src/PawtomHook.sol";
import {PawtomConfig} from "../script/base/PawtomConfig.sol";

/// @notice Every parameter set in PawtomConfig is accepted by the hook for its fee tier and runs a charged swap.
contract PawtomConfigTest is PawtomFixture {
    using PoolIdLibrary for PoolKey;

    function setUp() public {
        setUpPawtom();
    }

    function _check(PawtomHook.Params memory p, uint24 fee, int24 spacing) internal {
        PoolKey memory k = PoolKey(currency0, currency1, fee, spacing, IHooks(address(hook)));
        vm.prank(hookOwner);
        hook.setPoolParams(k, p);
        poolManager.initialize(k, Constants.SQRT_PRICE_1_1);
        addFullRange(k, LIQUIDITY, address(this));
        (uint24 cap,,,,,, uint64 sigma0,,,,) = hook.params(k.toId());
        assertEq(cap, p.capPips);
        assertEq(sigma0, p.sigma0);
        nextBlock(1);
        swapExactIn(k, false, 20_000e18); // a large move
        nextBlock(1);
        vm.recordLogs();
        swapExactIn(k, false, 1e18); // continues it: charged
        (uint256 m,) = _parseCharge(vm.getRecordedLogs());
        if (p.capPips > 0) assertGt(m, 0);
        else assertEq(m, 0, "momentum off");
    }

    function test_config_ethUsdc5bps() public {
        _check(PawtomConfig.ethUsdc5bps(), PawtomConfig.LP_FEE, 12);
    }

    function test_config_priorityOnly() public {
        _check(PawtomConfig.priorityOnly(PawtomConfig.ethUsdc5bps()), PawtomConfig.LP_FEE, 14);
    }

    function test_config_btcUsdc5bps() public {
        _check(PawtomConfig.btcUsdc5bps(), PawtomConfig.LP_FEE, 16);
    }

    function test_config_uniUsdc30bps() public {
        _check(PawtomConfig.uniUsdc30bps(), 2700, 60);
    }
}
