import { encodeAbiParameters, encodeFunctionData, encodePacked, parseAbi, type Address, type Hex } from "viem";
import { MAIN_POOL, type PoolKey } from "./contracts";

// Liquidity through the Uniswap v4 PositionManager, as script/base/LiquidityHelpers.sol does it on chain:
// ERC-20 approve to Permit2, Permit2 allowance to the PositionManager, then modifyLiquidities(actions, params).

export const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as const;
export const POSITION_MANAGER = "0xf969Aee60879C54bAAed9F3eD26147Db216Fd664" as const;

const A = {
  INCREASE_LIQUIDITY: 0x00,
  DECREASE_LIQUIDITY: 0x01,
  MINT_POSITION: 0x02,
  BURN_POSITION: 0x03,
  SETTLE_PAIR: 0x0d,
  TAKE_PAIR: 0x11,
  SWEEP: 0x14,
} as const;

export const positionManagerAbi = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  "function nextTokenId() view returns (uint256)",
]);
export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

const KEY = {
  type: "tuple",
  components: [
    { name: "currency0", type: "address" },
    { name: "currency1", type: "address" },
    { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" },
    { name: "hooks", type: "address" },
  ],
} as const;

const Q96 = 2 ** 96;
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;

export const sqrtAtTick = (tick: number) => Math.pow(1.0001, tick / 2); // √P, raw (not X96)
export const tickAtPrice = (rawPrice: number) => Math.log(rawPrice) / Math.log(1.0001);
export const alignTick = (tick: number, spacing: number, mode: "down" | "up" = "down") => {
  const t = mode === "down" ? Math.floor(tick / spacing) * spacing : Math.ceil(tick / spacing) * spacing;
  const lo = Math.ceil(MIN_TICK / spacing) * spacing;
  const hi = Math.floor(MAX_TICK / spacing) * spacing;
  return Math.min(hi, Math.max(lo, t));
};
export const fullRange = (spacing: number) => ({
  lower: Math.ceil(MIN_TICK / spacing) * spacing,
  upper: Math.floor(MAX_TICK / spacing) * spacing,
});

/** Liquidity for given token amounts in a range (LiquidityAmounts.getLiquidityForAmounts), as a float. */
export function liquidityForAmounts(sqrtP: number, lower: number, upper: number, amount0: number, amount1: number): number {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sqrtP <= sa) return (amount0 * sa * sb) / (sb - sa);
  if (sqrtP >= sb) return amount1 / (sb - sa);
  const l0 = (amount0 * sqrtP * sb) / (sb - sqrtP);
  const l1 = amount1 / (sqrtP - sa);
  return Math.min(l0, l1);
}

/** Token amounts a liquidity amount holds in a range at the current price (raw units, floats). */
export function amountsForLiquidity(sqrtP: number, lower: number, upper: number, L: number): { amount0: number; amount1: number } {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sqrtP <= sa) return { amount0: (L * (sb - sa)) / (sa * sb), amount1: 0 };
  if (sqrtP >= sb) return { amount0: 0, amount1: L * (sb - sa) };
  return { amount0: (L * (sb - sqrtP)) / (sqrtP * sb), amount1: L * (sqrtP - sa) };
}

/** Given one side's amount, the other side needed for the range at the current price (the deposit ratio). */
export function pairedAmount(sqrtP: number, lower: number, upper: number, side: 0 | 1, amount: number): number {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sqrtP <= sa || sqrtP >= sb) return 0; // out of range: single-sided
  if (side === 0) {
    const L = (amount * sqrtP * sb) / (sb - sqrtP);
    return L * (sqrtP - sa);
  }
  const L = amount / (sqrtP - sa);
  return (L * (sb - sqrtP)) / (sqrtP * sb);
}

export const sqrtFromX96 = (x: bigint) => Number(x) / Q96;

const params = {
  mint: (key: PoolKey, lower: number, upper: number, liquidity: bigint, a0Max: bigint, a1Max: bigint, owner: Address) =>
    encodeAbiParameters(
      [KEY, { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" }],
      [key, lower, upper, liquidity, a0Max, a1Max, owner, "0x"],
    ),
  modify: (tokenId: bigint, liquidity: bigint, a0: bigint, a1: bigint) =>
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }],
      [tokenId, liquidity, a0, a1, "0x"],
    ),
  pair: (key: PoolKey) => encodeAbiParameters([{ type: "address" }, { type: "address" }], [key.currency0, key.currency1]),
  take: (key: PoolKey, to: Address) =>
    encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [key.currency0, key.currency1, to]),
  sweep: (currency: Address, to: Address) => encodeAbiParameters([{ type: "address" }, { type: "address" }], [currency, to]),
  burn: (tokenId: bigint, a0Min: bigint, a1Min: bigint) =>
    encodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, a0Min, a1Min, "0x"]),
};

const unlock = (actions: number[], p: Hex[]) =>
  encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(actions.map(() => "uint8"), actions), p]);

const call = (unlockData: Hex, deadline: bigint) =>
  encodeFunctionData({ abi: positionManagerAbi, functionName: "modifyLiquidities", args: [unlockData, deadline] });

export const deadlineIn = (seconds = 600) => BigInt(Math.floor(Date.now() / 1000) + seconds);

/** New position: MINT_POSITION, SETTLE_PAIR, then SWEEP both currencies back (the unused slack). */
export function mintCalldata(o: { lower: number; upper: number; liquidity: bigint; amount0Max: bigint; amount1Max: bigint; owner: Address; key?: PoolKey }) {
  const key = o.key ?? MAIN_POOL.key;
  return call(
    unlock(
      [A.MINT_POSITION, A.SETTLE_PAIR, A.SWEEP, A.SWEEP],
      [params.mint(key, o.lower, o.upper, o.liquidity, o.amount0Max, o.amount1Max, o.owner), params.pair(key), params.sweep(key.currency0, o.owner), params.sweep(key.currency1, o.owner)],
    ),
    deadlineIn(),
  );
}

/** Add to an existing position: INCREASE_LIQUIDITY, SETTLE_PAIR, SWEEP both. */
export function increaseCalldata(o: { tokenId: bigint; liquidity: bigint; amount0Max: bigint; amount1Max: bigint; owner: Address; key?: PoolKey }) {
  const key = o.key ?? MAIN_POOL.key;
  return call(
    unlock(
      [A.INCREASE_LIQUIDITY, A.SETTLE_PAIR, A.SWEEP, A.SWEEP],
      [params.modify(o.tokenId, o.liquidity, o.amount0Max, o.amount1Max), params.pair(key), params.sweep(key.currency0, o.owner), params.sweep(key.currency1, o.owner)],
    ),
    deadlineIn(),
  );
}

/** Remove liquidity (and collect fees): DECREASE_LIQUIDITY then TAKE_PAIR to the owner. liquidity = 0 collects only. */
export function decreaseCalldata(o: { tokenId: bigint; liquidity: bigint; amount0Min: bigint; amount1Min: bigint; owner: Address; key?: PoolKey }) {
  const key = o.key ?? MAIN_POOL.key;
  return call(
    unlock([A.DECREASE_LIQUIDITY, A.TAKE_PAIR], [params.modify(o.tokenId, o.liquidity, o.amount0Min, o.amount1Min), params.take(key, o.owner)]),
    deadlineIn(),
  );
}

/** Close a position completely: BURN_POSITION (removes all liquidity and fees) then TAKE_PAIR. */
export function burnCalldata(o: { tokenId: bigint; amount0Min: bigint; amount1Min: bigint; owner: Address; key?: PoolKey }) {
  const key = o.key ?? MAIN_POOL.key;
  return call(unlock([A.BURN_POSITION, A.TAKE_PAIR], [params.burn(o.tokenId, o.amount0Min, o.amount1Min), params.take(key, o.owner)]), deadlineIn());
}
