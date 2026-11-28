import { describe, expect, it } from "vitest";
import { decodeFunctionData } from "viem";
import { PawtomClient, TOKENS, abis, chargeOf, poolId, priorityRateWad } from "../src/index.js";

// Against the live v8 deployment on Unichain Sepolia. Run with PAWTOM_LIVE=1 (npm run test:live).
const live = process.env.PAWTOM_LIVE === "1";
const d = live ? describe : describe.skip;
const pawtom = new PawtomClient();
const GWEI = 1_000_000_000n;
const ME = "0x2A87506f791FBB0FcFbcCEaAB6BE6A2F26b06238" as const;

// The four live checks of the v8 deployment (deployments/unichain-sepolia/logs/v8/live_checks.txt).
const TX = {
  A: "0x4381292ef69a21a99b8ee285238d1adb84d78580844f26af3bdfe7fdb2e969f6",
  B: "0x93c6bea5de0501f7a8a68ec9ad1aac485bda7bfe4f05fe1f5ed4a01be82a14f8",
  C: "0xb9b340f6bf9b1d746f0ea02b8ea00bfde198956b789e7657afad380f2a5e238c",
  D: "0x7df4177a9573189f61f69abff7e80cec8caa2147dcba990460054b541ff46e13",
} as const;

d("live: Unichain Sepolia v8", () => {
  it("reads the pool", async () => {
    const st = await pawtom.getPool();
    expect(st.poolId).toBe(poolId(pawtom.pool().key));
    expect(st.liquidity > 0n).toBe(true);
    expect(st.price > 100 && st.price < 100_000).toBe(true);
    expect(st.params).toMatchObject({ capPips: 200, priorityCapPips: 1000, gap: 60, priorityFloor: 100_000_000n, priorityRate: 1_000_000n });
    expect(st.momentumOn && st.priorityOn).toBe(true);
  }, 60_000);

  it("reads the priority rate exactly as the SDK computes it", async () => {
    const st = await pawtom.getPool();
    const p = { priorityFloor: st.params.priorityFloor, priorityRate: st.params.priorityRate, priorityCapPips: BigInt(st.params.priorityCapPips) };
    for (const tip of [0n, 100_000_000n, 600_000_000n, 3n * GWEI]) {
      expect(await pawtom.priorityRate(tip)).toBe(priorityRateWad(tip, p));
    }
  }, 60_000);

  it("quotes at the sender's tip: the priority charge is exactly the difference", async () => {
    const amount = 1_000_000_000n; // 1,000 USDC in
    const [safe, tipped] = await Promise.all([
      pawtom.quote({ tokenIn: TOKENS.USDC.address, amount }),
      pawtom.quote({ tokenIn: TOKENS.USDC.address, amount, priorityFeePerGas: 800_000_000n }), // 0.7 gwei above the floor
    ]);
    if (safe.block !== tipped.block) return; // a new block between the two quotes: nothing to compare
    expect(safe.priority.amount).toBe(0n);
    expect(tipped.priority.bps).toBeCloseTo(7, 6);
    const gross = safe.amountOut + safe.momentum.amount; // same block, same momentum
    expect(safe.amountOut - tipped.amountOut).toBe(chargeOf(gross, tipped.priority.rateWad));
    expect(tipped.explanation.join(" ")).toMatch(/Priority charge: 7\.00 bps/);
  }, 60_000);

  it("explains the four live checks exactly", async () => {
    const [a, b, c, dd] = await Promise.all([TX.A, TX.B, TX.C, TX.D].map((h) => pawtom.explainTx(h)));
    expect(a![0]!.momentum + a![0]!.priority).toBe(0n);
    expect(b![0]).toMatchObject({ momentum: 33054818824126n, priority: 0n, direction: "with", zeroForOne: true });
    expect(b![0]!.chargedToken?.symbol).toBe("WETH");
    expect(b![0]!.measuredMoveBps!).toBeCloseTo(20.794, 2); // USDC per WETH fell: raw price rose... shown per display
    expect(c![0]).toMatchObject({ momentum: 0n, priority: 0n, direction: "against", zeroForOne: false });
    expect(dd![0]).toMatchObject({ momentum: 0n, priority: 396397629106812n, direction: "against", priorityFeePerGas: 700_000_000n });
  }, 120_000);

  it("builds an unsigned swap with an approval when the allowance is short", async () => {
    const owner = "0x000000000000000000000000000000000000dEaD" as const;
    const { quote, transactions } = await pawtom.buildSwap({ tokenIn: TOKENS.USDC.address, amount: 50_000_000n, recipient: owner, owner });
    expect(transactions).toHaveLength(2);
    expect(decodeFunctionData({ abi: abis.erc20Abi, data: transactions[0]!.data }).functionName).toBe("approve");
    const swap = decodeFunctionData({ abi: abis.routerAbi, data: transactions[1]!.data });
    expect(swap.functionName).toBe("swapExactTokensForTokens");
    expect(swap.args![1]).toBe(quote.limit);
    expect(transactions[1]!.maxPriorityFeePerGas).toBe(1_000_000n);
  }, 60_000);

  it("lists recent swaps", async () => {
    const rows = await pawtom.recentSwaps({ blocks: 2000 });
    expect(Array.isArray(rows)).toBe(true);
  }, 120_000);

  it("reads a position and builds the transactions around it", async () => {
    const st = await pawtom.getPool();
    const { transactions, liquidity, tickLower, tickUpper } = await pawtom.buildAddLiquidity({
      owner: ME,
      amount0Max: 1_000_000_000n,
      amount1Max: 10n ** 18n,
    });
    expect(transactions).toHaveLength(5);
    expect(liquidity > 0n).toBe(true);
    expect(tickLower < st.tick && st.tick < tickUpper).toBe(true);
  }, 60_000);
});
