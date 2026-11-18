// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PawtomFixture} from "./utils/PawtomFixture.sol";

/// @notice Spec 4.7.9: a scripted swap sequence reproduces the Python model (model/pawtom_model.py) per swap
///         within 1e-4. Regenerate the expected values with `python3 model/pawtom_model.py`.
contract PawtomParityTest is PawtomFixture {
    struct Step {
        bool zeroForOne;
        uint256 amountIn;
        uint256 blockNumber;
        uint256 expectedOut; // trader output after the collapse charge
        uint256 expectedCharge;
    }

    function setUp() public {
        setUpPawtom(); // initialised at block 1, matching PARITY_POOL in the model
    }

    function _steps() internal pure returns (Step[7] memory s) {
        s[0] = Step(false, 2000e18, 2, 1989.7787285341e18, 5.3328439213e18);
        s[1] = Step(false, 2000e18, 2, 1979.2178181619e18, 7.9486652594e18);
        s[2] = Step(true, 500e18, 2, 503.5267337941e18, 0);
        s[3] = Step(true, 6000e18, 3, 5982.1901994574e18, 20.9716713941e18);
        s[4] = Step(false, 10e18, 3, 10.0457358547e18, 0);
        s[5] = Step(false, 3000e18, 5, 2996.5482690422e18, 8.1098027158e18);
        s[6] = Step(true, 100e18, 6, 100.0450063693e18, 0);
    }

    function test_parityWithPythonModel() public {
        assertEq(block.number, 1);
        Step[7] memory steps = _steps();
        for (uint256 i; i < steps.length; i++) {
            Step memory st = steps[i];
            vm.roll(st.blockNumber);
            (uint256 out, uint256 charge,) = chargedSwapExactIn(st.zeroForOne, st.amountIn);
            assertApproxEqRel(out, st.expectedOut, 1e14, "amountOut vs model"); // 1e-4
            if (st.expectedCharge == 0) {
                assertEq(charge, 0, "charge vs model");
            } else {
                assertApproxEqRel(charge, st.expectedCharge, 1e14, "charge vs model");
            }
        }
    }
}
