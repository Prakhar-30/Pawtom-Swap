// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Constants} from "@uniswap/v4-core/test/utils/Constants.sol";

import {PawtomFixture} from "./utils/PawtomFixture.sol";

/// @notice Spec 4.7.9: a scripted swap sequence reproduces the Python model (model/pawtom_model.py) per swap
///         within 1e-4, for both a fixed 60 s window and an adaptive 12..300 s window.
///         Regenerate the expected values with `python3 model/pawtom_model.py`.
contract PawtomParityTest is PawtomFixture {
    struct Step {
        bool zeroForOne;
        uint256 amountIn;
        uint256 timestamp;
        uint256 expectedOut; // trader output after the collapse charge
        uint256 expectedCharge;
    }

    PoolKey adaptiveKey;

    function setUp() public {
        setUpPawtom(); // initialised at timestamp 1, matching the model's pools
        adaptiveKey = PoolKey(currency0, currency1, FEE, 60, IHooks(address(hook)));
        vm.prank(hookOwner);
        hook.setPoolParams(adaptiveKey, adaptiveParams());
        poolManager.initialize(adaptiveKey, Constants.SQRT_PRICE_1_1);
        addFullRange(adaptiveKey, LIQUIDITY, address(this));
    }

    function _fixedSteps() internal pure returns (Step[7] memory s) {
        s[0] = Step(false, 2000e18, 61, 1989.7787393183e18, 5.3328331371e18);
        s[1] = Step(false, 2000e18, 63, 1979.217818162e18, 7.9486652593e18);
        s[2] = Step(true, 500e18, 65, 503.5267337941e18, 0);
        s[3] = Step(true, 6000e18, 125, 5981.8693012334e18, 21.292569618e18);
        s[4] = Step(false, 10e18, 127, 10.0457358547e18, 0);
        s[5] = Step(false, 3000e18, 250, 2995.497298697e18, 9.160773061e18);
        s[6] = Step(true, 100e18, 400, 100.0450063693e18, 0);
    }

    function _adaptiveSteps() internal pure returns (Step[7] memory s) {
        s[0] = Step(false, 2000e18, 61, 1989.7194508204e18, 5.392121635e18);
        s[1] = Step(false, 2000e18, 63, 1979.2178177391e18, 7.9486656823e18);
        s[2] = Step(true, 500e18, 65, 503.5267337941e18, 0);
        s[3] = Step(true, 6000e18, 125, 5981.7272866721e18, 21.4345841794e18);
        s[4] = Step(false, 10e18, 127, 10.0457358547e18, 0);
        s[5] = Step(false, 3000e18, 250, 2995.2161794473e18, 9.4418923107e18);
        s[6] = Step(true, 100e18, 400, 100.0450063693e18, 0);
    }

    function _run(PoolKey memory key, Step[7] memory steps) internal {
        assertEq(block.timestamp, 1);
        for (uint256 i; i < steps.length; i++) {
            Step memory st = steps[i];
            vm.roll(block.number + 1);
            vm.warp(st.timestamp);
            vm.recordLogs();
            (, uint256 out) = swapExactIn(key, st.zeroForOne, st.amountIn);
            (uint256 charge,) = _parseCharge(vm.getRecordedLogs());
            assertApproxEqRel(out, st.expectedOut, 1e14, "amountOut vs model"); // 1e-4
            if (st.expectedCharge == 0) {
                assertEq(charge, 0, "charge vs model");
            } else {
                assertApproxEqRel(charge, st.expectedCharge, 1e14, "charge vs model");
            }
        }
    }

    function test_parityWithPythonModel_fixedWindow() public {
        _run(hookKey, _fixedSteps());
    }

    function test_parityWithPythonModel_adaptiveWindow() public {
        _run(adaptiveKey, _adaptiveSteps());
    }
}
