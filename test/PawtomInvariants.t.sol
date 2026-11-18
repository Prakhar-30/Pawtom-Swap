// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PawtomFixture} from "./utils/PawtomFixture.sol";

/// @notice Property tests: split invariance, bounds, toward-mu_c = base fee.
contract PawtomInvariantsTest is PawtomFixture {
    uint256 constant CAP = 4000;

    function setUp() public {
        setUpPawtom();
        nextWindow();
    }

    // ------------------------------------------------------------------
    // Split invariance: one swap vs n sub-swaps in the same block
    // ------------------------------------------------------------------

    /// @dev Charge for one swap of `total` vs the same total split into `n` equal sub-swaps in the same block.
    function _splitCharges(uint256 total, uint8 n, bool zeroForOne, uint256 preMove)
        internal
        returns (uint256 whole, uint256 parts)
    {
        // Optionally start the block with an unrelated swap so mu_c sits away from the starting price.
        if (preMove > 0) swapExactIn(hookKey, !zeroForOne, preMove);

        uint256 snap = vm.snapshotState();
        (, whole,) = chargedSwapExactIn(zeroForOne, total);
        vm.revertToState(snap);

        uint256 chunk = total / n;
        for (uint256 i; i < n; i++) {
            uint256 amt = i == n - 1 ? total - chunk * (n - 1) : chunk;
            (, uint256 s,) = chargedSwapExactIn(zeroForOne, amt);
            parts += s;
        }
    }

    /// @notice Spec 4.7.2: realistic per-block moves (<= ~40 bps, cf. the 35.5 bps worked example) split-invariant
    ///         within 0.1%. The residual grows ~linearly with move size (~0.0025% per bp of move).
    function testFuzz_splitInvariance(uint256 total, uint8 n, bool zeroForOne, uint256 preMove) public {
        total = bound(total, 500e18, 2_000e18); // 10 .. 40 bps moves: beyond the dead zone
        n = uint8(bound(n, 2, 10));
        preMove = bound(preMove, 0, 2_000e18);
        (uint256 whole, uint256 parts) = _splitCharges(total, n, zeroForOne, preMove);
        if (whole == 0) {
            assertLe(parts, n); // at most one wei of round-up per piece
        } else {
            assertApproxEqRel(parts, whole, 0.001e18, "split charge differs > 0.1%");
        }
    }

    /// @notice L2 case: the pieces land in different blocks (1-5 s apart) but inside one collapse window, so they
    ///         share mu_c and the split still pays the same as one swap (within 0.1%).
    function testFuzz_splitInvarianceAcrossBlocksInWindow(uint256 total, uint8 n, bool zeroForOne, uint256 seed)
        public
    {
        total = bound(total, 500e18, 2_000e18);
        n = uint8(bound(n, 2, 10)); // at most 10 blocks x 5 s = 50 s < 60 s window

        uint256 snap = vm.snapshotState();
        (, uint256 whole,) = chargedSwapExactIn(zeroForOne, total);
        vm.revertToState(snap);

        uint256 parts;
        uint256 chunk = total / n;
        for (uint256 i; i < n; i++) {
            if (i > 0) {
                vm.roll(block.number + 1);
                vm.warp(block.timestamp + 1 + uint256(keccak256(abi.encode(seed, i))) % 5);
            }
            uint256 amt = i == n - 1 ? total - chunk * (n - 1) : chunk;
            (, uint256 s,) = chargedSwapExactIn(zeroForOne, amt);
            parts += s;
        }
        assertApproxEqRel(parts, whole, 0.001e18, "cross-block split charge differs > 0.1%");
    }

    /// @notice Large moves (up to ~150 bps): the residual is the volume-vs-log-price curvature the spec
    ///         acknowledges (section 2.6). It stays second order: < 0.5%.
    function testFuzz_splitInvarianceLargeMoves(uint256 total, uint8 n, bool zeroForOne, uint256 preMove) public {
        total = bound(total, 2_500e18, 7_500e18);
        n = uint8(bound(n, 2, 10));
        preMove = bound(preMove, 0, 5_000e18);
        (uint256 whole, uint256 parts) = _splitCharges(total, n, zeroForOne, preMove);
        if (whole == 0) {
            assertLe(parts, n);
        } else {
            assertApproxEqRel(parts, whole, 0.005e18, "split charge differs > 0.5%");
        }
    }

    // ------------------------------------------------------------------
    // Bounds: 0 <= charge <= cap * |amount|, never reverts
    // ------------------------------------------------------------------

    function testFuzz_boundsExactIn(uint256 amount, bool zeroForOne, uint256 preMove) public {
        amount = bound(amount, 1, 5_000_000e18);
        preMove = bound(preMove, 0, 10_000e18);
        if (preMove > 0) swapExactIn(hookKey, zeroForOne, preMove);

        (uint256 out, uint256 surcharge, uint256 avgK) = chargedSwapExactIn(zeroForOne, amount);
        uint256 gross = out + surcharge; // unspecified amount before the charge
        assertLe(avgK, 1e18);
        assertLe(surcharge, (gross * CAP + 1e6 - 1) / 1e6, "charge above cap");
    }

    function testFuzz_boundsExactOut(uint256 amountOut, bool zeroForOne, uint256 preMove) public {
        amountOut = bound(amountOut, 1, 500_000e18); // < 50% of reserves
        preMove = bound(preMove, 0, 10_000e18);
        if (preMove > 0) swapExactIn(hookKey, zeroForOne, preMove);

        (uint256 paid, uint256 surcharge,) = chargedSwapExactOut(zeroForOne, amountOut);
        uint256 gross = paid - surcharge;
        assertLe(surcharge, (gross * CAP + 1e6 - 1) / 1e6, "charge above cap");
    }

    function testFuzz_randomSequenceNeverReverts(uint256 seed) public {
        for (uint256 i; i < 25; i++) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            bool zfo = r & 1 == 1;
            if ((r >> 1) & 3 == 0) {
                vm.roll(block.number + 1);
                vm.warp(block.timestamp + 1 + ((r >> 8) % 120)); // sometimes inside the window, sometimes past it
            }
            if ((r >> 3) & 1 == 0) {
                chargedSwapExactIn(zfo, bound(r >> 16, 1, 20_000e18));
            } else {
                chargedSwapExactOut(zfo, bound(r >> 16, 1, 20_000e18));
            }
        }
    }

    function testFuzz_tinyTradesPayNoCharge(uint256 amount, bool zeroForOne) public {
        // Anything that keeps the price inside the Heisenberg band (+-4.5 bps) pays only the LP fee.
        amount = bound(amount, 1, 200e18); // <= ~4 bps
        (, uint256 surcharge,) = chargedSwapExactIn(zeroForOne, amount);
        assertEq(surcharge, 0);
    }

    // ------------------------------------------------------------------
    // Toward mu_c = base fee
    // ------------------------------------------------------------------

    function testFuzz_towardMuPaysBaseFee(uint256 away, uint256 backFrac, bool up) public {
        away = bound(away, 100e18, 20_000e18);
        backFrac = bound(backFrac, 1, 90);
        swapExactIn(hookKey, !up, away); // move away from mu_c (up == false means price falls)
        // Come back part of the way (never crossing mu_c): input of the opposite token, sized below the move.
        uint256 back = away * backFrac / 100;
        (uint256 out, uint256 surcharge,) = chargedSwapExactIn(up, back);
        assertGt(out, 0);
        assertEq(surcharge, 0);
    }

    function test_crossingMuChargesOnlyTheFarSide() public {
        swapExactIn(hookKey, false, 1_000e18); // price up ~20 bps
        (,, int80 muC,) = hookState();
        int256 u0 = currentU(hookId);
        (,, uint256 avgK) = chargedSwapExactIn(true, 2_000e18); // back down through mu_c to ~-20 bps
        int256 u1 = currentU(hookId);
        assertGt(u0, muC);
        assertLt(u1, muC);
        // Only the part below mu_c - z is charged, so the average K is well below the one-sided move's.
        assertGt(avgK, 0);
        assertLt(avgK, 0.4e18);
    }
}
