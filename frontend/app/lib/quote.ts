import { ADDR, MAIN_POOL, quoterAbi, type Token } from "./contracts";
import { publicClient, type PoolSnapshot } from "./chain";
import { BPS } from "./pawtom-math";

export type QuoteInput = {
  tokenIn: Token;
  tokenOut: Token;
  /** Raw amount the user typed: exact input when exactIn, else exact output. */
  amount: bigint;
  exactIn: boolean;
};

export type Quote = QuoteInput & {
  amountIn: bigint;
  amountOut: bigint;
  /** Charge share of the unspecified amount (output for exact-in, input for exact-out), as a fraction. */
  rate: number;
  /** Charge in the unspecified token's raw units. */
  charge: bigint;
  /** Log-price before and after the swap. */
  u0: number;
  u1: number;
  /** The measured move the swap faces (log units, 0 = none) and whether the swap continues it while it is fresh. */
  delta: number;
  withMove: boolean;
  /** Price impact on the pool price, as a fraction (positive). */
  impact: number;
  block: bigint;
};

const pool = MAIN_POOL;

/** Exact quote from the on-chain V4Quoter (includes the hook's charge), plus the charge's share from the hook's own
 *  momentumRates() view. The app bids a priority fee below the hook's floor, so no priority charge applies. */
export async function getQuote(q: QuoteInput, p: PoolSnapshot): Promise<Quote> {
  const zeroForOne = q.tokenIn.address.toLowerCase() === pool.key.currency0.toLowerCase();
  const fn = q.exactIn ? "quoteExactInputSingle" : "quoteExactOutputSingle";
  const { result } = await publicClient.simulateContract({
    address: ADDR.quoter,
    abi: quoterAbi,
    functionName: fn,
    args: [{ poolKey: pool.key, zeroForOne, exactAmount: q.amount, hookData: "0x" }],
  });
  const [other] = result as readonly [bigint, bigint];
  const amountIn = q.exactIn ? q.amount : other;
  const amountOut = q.exactIn ? other : q.amount;

  // Price path: within the active range, Δ(1/√P) = in0 / L (token0 in) or Δ√P = in1 / L (token1 in), after the LP fee.
  const L = Number(p.liquidity);
  const sp0 = Math.exp(p.u / 2);
  const inNet = Number(amountIn) * (1 - p.fee);
  const sp1 = zeroForOne ? 1 / (1 / sp0 + inNet / L) : sp0 + inNet / L;
  const u1 = 2 * Math.log(sp1);
  // zeroForOne lowers the raw price; a swap continuing the measured move pays the hook's rate for its direction.
  const rate = zeroForOne ? p.downRate : p.upRate;
  // Only a fresh measurement counts (the hook ignores one more than `gap` seconds old).
  const fresh = p.delta !== 0 && p.blockTime - p.measuredAt <= p.gap;
  const withMove = fresh && (zeroForOne ? p.delta < 0 : p.delta > 0);
  // The charge is taken from the unspecified side: out = raw·(1 − rate) for exact-in; in = raw·(1 + rate) for exact-out.
  const charge = q.exactIn
    ? BigInt(Math.round((Number(amountOut) * rate) / Math.max(1e-12, 1 - rate)))
    : BigInt(Math.round((Number(amountIn) * rate) / (1 + rate)));
  return {
    ...q,
    amountIn,
    amountOut,
    rate,
    charge,
    u0: p.u,
    u1,
    delta: p.delta,
    withMove,
    impact: Math.abs(1 - Math.exp(u1 - p.u)),
    block: p.block,
  };
}

export const rateBps = (r: number) => r / BPS;

export function parseAmount(text: string, decimals: number): bigint | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [i, f = ""] = t.split(".");
  if (f.length > decimals) return null;
  return BigInt(i || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export function formatAmount(raw: bigint, decimals: number, maxFrac = 6): string {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const i = v / base;
  let f = (v % base).toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  if (i === 0n && f === "" && v > 0n) f = "0".repeat(maxFrac - 1) + "1";
  return `${neg ? "−" : ""}${i.toLocaleString("en-US")}${f ? "." + f : ""}`;
}

/** A balance for display: exact below a billion, compact up to a quadrillion (1.404T), then a plain bound. */
export function formatBalance(raw: bigint, decimals: number): string {
  const v = Number(raw) / 10 ** decimals;
  if (v < 1e9) return formatAmount(raw, decimals, decimals === 6 ? 2 : 6);
  if (v < 1e15) return v.toLocaleString("en-US", { notation: "compact", maximumSignificantDigits: 4 });
  return "over 1 quadrillion";
}
