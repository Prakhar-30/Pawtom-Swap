import { encodeAbiParameters, keccak256, type Hex } from "viem";
import type { PawtomPool, PoolKey } from "./deployments.js";

export const WAD = 10n ** 18n;
export const PIPS = 1_000_000n;
export const BPS = 1e-4;

/** PoolId = keccak256(abi.encode(key)). */
export function poolId(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

/** The pool's slot0 and liquidity slots in the PoolManager (pools mapping at slot 6). */
export function poolStateSlots(id: Hex): { slot0: Hex; liquidity: Hex } {
  const base = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [id, 6n])));
  const hex = (n: bigint) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
  return { slot0: hex(base), liquidity: hex(base + 3n) };
}

// ------------------------------------------------------------------------------------------------- momentum

/** K(x) = 1 - exp(-x^2 / 2w^2) for x > 0, else 0: the share of the cap a measured move beyond the dead zone earns.
 *  Floating point, for previews and "what if" questions; the hook's momentumRates() view is the exact rate. */
export function kernel(x: number, w: number): number {
  if (x <= 0) return 0;
  if (w <= 0) return 1;
  return 1 - Math.exp(-(x * x) / (2 * w * w));
}

/** The momentum charge rate (fraction of the unspecified amount) for a swap continuing a measured move `delta`
 *  (log-price), with kernel width w, dead zone z and cap (fractions). */
export function momentumRate(delta: number, w: number, z: number, cap: number): number {
  return cap * kernel(Math.abs(delta) - z, w);
}

// ------------------------------------------------------------------------------------------------- priority

/** v8's priority rate (1e18 = 100%), exactly as PawtomHook._priorityRate computes it:
 *  min(priorityCapPips, priorityRate * (bid - floor)), 0 at or below the floor, cap taken before multiplying. */
export function priorityRateWad(bid: bigint, p: { priorityFloor: bigint; priorityRate: bigint; priorityCapPips: bigint }): bigint {
  if (p.priorityRate === 0n || bid <= p.priorityFloor) return 0n;
  const over = bid - p.priorityFloor;
  const cap = p.priorityCapPips * (WAD / PIPS);
  return over >= cap / p.priorityRate ? cap : over * p.priorityRate;
}

/** ceil(amount * rate / 1e18): how the hook rounds each charge (in LPs' favour). */
export function chargeOf(amount: bigint, rateWad: bigint): bigint {
  if (rateWad === 0n || amount === 0n) return 0n;
  return (amount * rateWad + WAD - 1n) / WAD;
}

/** The priority fee a transaction bids: tx.gasprice - block.basefee, 0 at or below the base fee. */
export function priorityBid(gasPrice: bigint, baseFee: bigint): bigint {
  return gasPrice > baseFee ? gasPrice - baseFee : 0n;
}

// ------------------------------------------------------------------------------------------------- prices

const Q96 = 2 ** 96;

/** u = ln(raw token1 per raw token0) from sqrtPriceX96. */
export function logPriceFromSqrt(sqrtPriceX96: bigint): number {
  return 2 * Math.log(Number(sqrtPriceX96) / Q96);
}

/** Price as people read it: quote per base, whole tokens (USDC per WETH), from u. */
export function displayPrice(u: number, pool: PawtomPool): number {
  const t1PerT0 = Math.exp(u) * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return pool.base.address.toLowerCase() === pool.token1.address.toLowerCase() ? 1 / t1PerT0 : t1PerT0;
}

/** A raw log-price move in bps of the displayed price (USDC per WETH rises when raw WETH-per-USDC falls). */
export function displayMoveBps(delta: number, pool: PawtomPool): number {
  const sign = pool.base.address.toLowerCase() === pool.token1.address.toLowerCase() ? -1 : 1;
  return (sign * delta) / BPS;
}

// ------------------------------------------------------------------------------------------------- amounts

/** "1.5" with 6 decimals -> 1500000n. Returns null for anything that is not a plain non-negative decimal. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [i = "", f = ""] = t.split(".");
  if (f.length > decimals) return null;
  return BigInt(i || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** 1500000n with 6 decimals -> "1.5". Exact, no rounding beyond `maxFrac` truncation. */
export function formatAmount(raw: bigint, decimals: number, maxFrac = decimals): string {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const i = v / base;
  const f = (v % base).toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  return `${neg ? "-" : ""}${i.toString()}${f ? "." + f : ""}`;
}

/** A 1e18 rate in basis points, as a number (5e14 -> 5). */
export const rateBps = (rateWad: bigint) => Number(rateWad) / 1e14;
