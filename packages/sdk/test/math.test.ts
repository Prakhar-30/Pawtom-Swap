import { describe, expect, it } from "vitest";
import { decodeFunctionData } from "viem";
import {
  UNICHAIN_SEPOLIA,
  abis,
  amountsForLiquidity,
  chargeOf,
  decodePositionInfo,
  decreaseTx,
  displayPrice,
  formatAmount,
  kernel,
  liquidityForAmounts,
  mintTx,
  parseAmount,
  poolId,
  priorityBid,
  priorityRateWad,
  sqrtAtTick,
} from "../src/index.js";

const V8 = UNICHAIN_SEPOLIA.pools[0]!;
const P = { priorityFloor: 100_000_000n, priorityRate: 1_000_000n, priorityCapPips: 1000n }; // v8 defaults
const GWEI = 1_000_000_000n;

describe("pool id", () => {
  it("matches the deployed v8 pool", () => {
    expect(poolId(V8.key)).toBe("0xa44025b9aae971eb76839a3f87af584d9d8b447ad23924bfbd95c6b4a6044862");
  });
});

// The same cases as test/PawtomHook.t.sol (test_priorityRateFor_matchesSettlement, test_priority_capped,
// test_priority_noOverflowAtTheLargestRate): the SDK's priority rate is the hook's, to the wei.
describe("priority rate (exact, as PawtomHook._priorityRate)", () => {
  it("is zero at or below the floor", () => {
    expect(priorityRateWad(0n, P)).toBe(0n);
    expect(priorityRateWad(P.priorityFloor, P)).toBe(0n);
  });
  it("is 10 bps per gwei above the floor", () => {
    expect(priorityRateWad(P.priorityFloor + GWEI / 2n, P)).toBe(500_000_000_000_000n); // 5 bps
    expect(priorityRateWad(P.priorityFloor + (7n * GWEI) / 10n, P)).toBe(700_000_000_000_000n); // 7 bps
  });
  it("is capped at 0.1%", () => {
    expect(priorityRateWad(1_000_000n * GWEI, P)).toBe(10n ** 15n);
  });
  it("never overflows at the largest rate", () => {
    expect(priorityRateWad(10n ** 18n, { ...P, priorityRate: 2n ** 64n - 1n })).toBe(10n ** 15n);
  });
  it("is off at rate 0", () => {
    expect(priorityRateWad(100n * GWEI, { ...P, priorityRate: 0n })).toBe(0n);
  });
  it("reads a bid below the base fee as no bid", () => {
    expect(priorityBid(0n, GWEI)).toBe(0n);
    expect(priorityBid(GWEI + 5n, GWEI)).toBe(5n);
  });
  it("rounds charges up, like the hook", () => {
    expect(chargeOf(1000n, 5n * 10n ** 14n)).toBe(1n); // 0.5 wei -> 1
    expect(chargeOf(10n ** 18n, 5n * 10n ** 14n)).toBe(5n * 10n ** 14n);
    expect(chargeOf(0n, 10n ** 15n)).toBe(0n);
  });
});

// test/PawtomMath.t.sol test_kernel_knownValues
describe("momentum kernel", () => {
  it("matches the hook's known values", () => {
    expect(kernel(0, 1e-4)).toBe(0);
    expect(kernel(1e-4, 1e-4)).toBeCloseTo(0.393469340287366576, 15);
    expect(kernel(2e-4, 1e-4)).toBeCloseTo(0.864664716763387308, 15);
    expect(kernel(0.5e-4, 1e-4)).toBeCloseTo(0.117503097415404, 14);
    expect(kernel(20e-4, 1e-4)).toBe(1);
    expect(kernel(1e-18, 0)).toBe(1);
  });
});

describe("amounts and prices", () => {
  it("parses and formats exactly", () => {
    expect(parseAmount("1.5", 6)).toBe(1_500_000n);
    expect(parseAmount("0.000001", 6)).toBe(1n);
    expect(parseAmount("1.0000001", 6)).toBeNull();
    expect(parseAmount("abc", 6)).toBeNull();
    expect(formatAmount(1_500_000n, 6)).toBe("1.5");
    expect(formatAmount(396397629106812n, 18, 8)).toBe("0.00039639");
  });
  it("shows USDC per WETH", () => {
    // sqrtPriceX96 the v8 pool started at: 3,017.11 USDC per WETH
    const u = 2 * Math.log(1442393826847264242271574482589939 / 2 ** 96);
    expect(displayPrice(u, V8)).toBeCloseTo(3017.11, 1);
  });
  it("liquidity and amounts are inverse", () => {
    const sp = sqrtAtTick(196199);
    const L = liquidityForAmounts(sp, 188680, 203680, 9.0145e11, 2.994e20);
    const a = amountsForLiquidity(sp, 188680, 203680, L);
    expect(L / 5.248e16).toBeCloseTo(1, 1);
    expect(a.amount0 <= 9.0145e11 * 1.000001 && a.amount1 <= 2.994e20 * 1.000001).toBe(true);
  });
});

describe("transaction builders", () => {
  it("encode modifyLiquidities for the PositionManager", () => {
    const owner = "0x2A87506f791FBB0FcFbcCEaAB6BE6A2F26b06238";
    const mint = mintTx(UNICHAIN_SEPOLIA, { key: V8.key, tickLower: 188680, tickUpper: 203680, liquidity: 10n ** 15n, amount0Max: 1n, amount1Max: 1n, owner });
    expect(mint.to).toBe(UNICHAIN_SEPOLIA.positionManager);
    expect(decodeFunctionData({ abi: abis.positionManagerAbi, data: mint.data }).functionName).toBe("modifyLiquidities");
    const collect = decreaseTx(UNICHAIN_SEPOLIA, { key: V8.key, tokenId: 7n, liquidity: 0n, amount0Min: 0n, amount1Min: 0n, owner });
    expect(collect.description).toMatch(/Collect fees/);
  });
  it("decodes PositionInfo ticks", () => {
    const info = (BigInt(203680 & 0xffffff) << 32n) | (BigInt(188680 & 0xffffff) << 8n);
    expect(decodePositionInfo(info)).toEqual({ tickLower: 188680, tickUpper: 203680 });
    const neg = (BigInt(-100 & 0xffffff) << 32n) | (BigInt(-300 & 0xffffff) << 8n);
    expect(decodePositionInfo(neg)).toEqual({ tickLower: -300, tickUpper: -100 });
  });
});
