// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PawtomFixture} from "./utils/PawtomFixture.sol";

/// @notice The hook against the floating-point reference model, swap by swap. Expected values come from
///         `python3 model/pawtom_model.py` (PawtomV7Pool over V7_PARITY_SWAPS): a full-range pool of 1M liquidity at
///         price 1 with the ETH/USDC v7 defaults and the priority charge off (gas price = base fee here). The sequence
///         walks the dead-zone edge, the curved part of the kernel, the cap, a stale measurement and swaps against
///         the measured move.
contract PawtomParityTest is PawtomFixture {
    struct V {
        bool zeroForOne;
        uint256 amountIn;
        uint256 blockNumber;
        uint256 time;
        uint256 out; // after the charge
        uint256 charge;
    }

    V[] v;

    function setUp() public {
        setUpPawtom();
        v.push(V(false, 60e18, 2, 2, 59969403454873673728, 0));
        v.push(V(false, 40e18, 3, 3, 39973851210327588864, 1755331348057830));
        v.push(V(false, 25e18, 3, 3, 24982034002133495808, 1097010823186886));
        v.push(V(true, 30e18, 4, 5, 29993094219360473088, 0));
        v.push(V(true, 90e18, 5, 6, 89968398590725521408, 91358407132731));
        v.push(V(true, 70e18, 6, 7, 69956261899806121984, 8039969645662618));
        v.push(V(false, 2000e18, 7, 9, 1995370632245085995008, 0));
        v.push(V(false, 30e18, 8, 10, 29863972849699483648, 5973989367813459));
        v.push(V(false, 30e18, 9, 75, 29868159013735075840, 0));
        v.push(V(true, 20e18, 10, 76, 20070405205574459392, 0));
    }

    function test_parityWithPythonModel_v7() public {
        for (uint256 i; i < v.length; i++) {
            V memory x = v[i];
            vm.roll(x.blockNumber);
            vm.warp(x.time);
            (uint256 out, uint256 momentum, uint256 priority) = chargedSwapExactIn(x.zeroForOne, x.amountIn);
            assertEq(priority, 0, "no priority bid");
            assertApproxEqRel(out, x.out, 1e10, "output after the charge (1e-8)");
            if (x.charge == 0) {
                assertEq(momentum, 0, "uncharged swap");
            } else {
                // Charges round up by at most 1 wei; the model is floating point.
                assertApproxEqRel(momentum, x.charge, 1e12, "momentum charge (1e-6)");
            }
        }
    }
}
