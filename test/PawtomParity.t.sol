// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PawtomFixture} from "./utils/PawtomFixture.sol";

/// @notice The hook against the floating-point reference model, swap by swap. Expected values come from
///         `python3 model/pawtom_model.py` (PawtomV7Pool over V7_PARITY_SWAPS with V8_PARITY_TIPS, V8_DEFAULTS): a
///         full-range pool of 1M liquidity at price 1 with the ETH/USDC v8 defaults. The sequence walks the dead-zone
///         edge, the curved part of the kernel, the cap, a stale measurement and swaps against the measured move, and
///         tips none, exactly at the floor (free), on the priority rate and above its cap.
contract PawtomParityTest is PawtomFixture {
    struct V {
        bool zeroForOne;
        uint256 amountIn;
        uint256 blockNumber;
        uint256 time;
        uint256 tip; // priority fee per gas, wei
        uint256 out; // after both charges
        uint256 momentum;
        uint256 priority;
    }

    V[] v;

    function setUp() public {
        setUpPawtom();
        v.push(V(false, 60e18, 2, 2, 0, 59969403454873673728, 0, 0));
        v.push(V(false, 40e18, 3, 3, 0, 39973851210327588864, 1755331348057830, 0));
        v.push(V(false, 25e18, 3, 3, 500000000, 24972040749728313344, 1097010823186885, 9993252405182672));
        v.push(V(true, 30e18, 4, 5, 100000000, 29993094219360473088, 0, 0));
        v.push(V(true, 90e18, 5, 6, 0, 89968398590725521408, 91358407132730, 0));
        v.push(V(true, 70e18, 6, 7, 1300000000, 69886297597936672768, 8039969645662618, 69964301869451792));
        v.push(V(false, 2000e18, 7, 9, 0, 1995370632245085995008, 0, 0));
        v.push(V(false, 30e18, 8, 10, 700000000, 29846050881596043264, 5973989367813459, 17921968103440378));
        v.push(V(false, 30e18, 9, 75, 200000000, 29865172197833699328, 0, 2986815901373507));
        v.push(V(true, 20e18, 10, 76, 0, 20070405205574459392, 0, 0));
    }

    function test_parityWithPythonModel_v8() public {
        vm.fee(1 gwei);
        for (uint256 i; i < v.length; i++) {
            V memory x = v[i];
            vm.roll(x.blockNumber);
            vm.warp(x.time);
            vm.txGasPrice(1 gwei + x.tip);
            (uint256 out, uint256 momentum, uint256 priority) = chargedSwapExactIn(x.zeroForOne, x.amountIn);
            assertApproxEqRel(out, x.out, 1e10, "output after the charges (1e-8)");
            // Charges round up by at most 1 wei each; the model is floating point.
            if (x.momentum == 0) assertEq(momentum, 0, "no momentum charge");
            else assertApproxEqRel(momentum, x.momentum, 1e12, "momentum charge (1e-6)");
            if (x.priority == 0) assertEq(priority, 0, "no priority charge");
            else assertApproxEqRel(priority, x.priority, 1e12, "priority charge (1e-6)");
        }
    }
}
