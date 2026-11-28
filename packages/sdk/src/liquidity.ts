import { encodeAbiParameters, encodeFunctionData, encodePacked, type Address, type Hex } from "viem";
import { erc20Abi, permit2Abi, positionManagerAbi } from "./abis.js";
import type { Deployment, PoolKey } from "./deployments.js";
import type { UnsignedTx } from "./client.js";

// Liquidity through the Uniswap v4 PositionManager: ERC-20 approve to Permit2, Permit2 allowance to the
// PositionManager, then modifyLiquidities(actions, params). Every builder returns unsigned transactions.

const A = {
  INCREASE_LIQUIDITY: 0x00,
  DECREASE_LIQUIDITY: 0x01,
  MINT_POSITION: 0x02,
  BURN_POSITION: 0x03,
  SETTLE_PAIR: 0x0d,
  TAKE_PAIR: 0x11,
  SWEEP: 0x14,
} as const;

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

export const MIN_TICK = -887272;
export const MAX_TICK = 887272;

/** √P (raw, not X96) at a tick. */
export const sqrtAtTick = (tick: number) => Math.pow(1.0001, tick / 2);

/** A tick aligned to the pool's spacing, inside the usable range. */
export function alignTick(tick: number, spacing: number, mode: "down" | "up" = "down"): number {
  const t = mode === "down" ? Math.floor(tick / spacing) * spacing : Math.ceil(tick / spacing) * spacing;
  return Math.min(Math.floor(MAX_TICK / spacing) * spacing, Math.max(Math.ceil(MIN_TICK / spacing) * spacing, t));
}

/** Liquidity for token amounts in a range at √P (LiquidityAmounts.getLiquidityForAmounts, in floating point). */
export function liquidityForAmounts(sqrtP: number, lower: number, upper: number, amount0: number, amount1: number): number {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sqrtP <= sa) return (amount0 * sa * sb) / (sb - sa);
  if (sqrtP >= sb) return amount1 / (sb - sa);
  return Math.min((amount0 * sqrtP * sb) / (sb - sqrtP), amount1 / (sqrtP - sa));
}

/** Token amounts a liquidity amount holds in a range at √P (raw units, floating point). */
export function amountsForLiquidity(sqrtP: number, lower: number, upper: number, L: number): { amount0: number; amount1: number } {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sqrtP <= sa) return { amount0: (L * (sb - sa)) / (sa * sb), amount1: 0 };
  if (sqrtP >= sb) return { amount0: 0, amount1: L * (sb - sa) };
  return { amount0: (L * (sb - sqrtP)) / (sqrtP * sb), amount1: L * (sqrtP - sa) };
}

const enc = {
  mint: (key: PoolKey, lower: number, upper: number, liquidity: bigint, a0Max: bigint, a1Max: bigint, owner: Address) =>
    encodeAbiParameters(
      [KEY, { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" }],
      [key, lower, upper, liquidity, a0Max, a1Max, owner, "0x"],
    ),
  modify: (tokenId: bigint, liquidity: bigint, a0: bigint, a1: bigint) =>
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, liquidity, a0, a1, "0x"]),
  pair: (key: PoolKey) => encodeAbiParameters([{ type: "address" }, { type: "address" }], [key.currency0, key.currency1]),
  take: (key: PoolKey, to: Address) =>
    encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [key.currency0, key.currency1, to]),
  sweep: (currency: Address, to: Address) => encodeAbiParameters([{ type: "address" }, { type: "address" }], [currency, to]),
  burn: (tokenId: bigint, a0Min: bigint, a1Min: bigint) =>
    encodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, a0Min, a1Min, "0x"]),
};

const unlock = (actions: number[], p: Hex[]) =>
  encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(actions.map(() => "uint8"), actions), p]);

const modify = (unlockData: Hex, deadline: bigint) =>
  encodeFunctionData({ abi: positionManagerAbi, functionName: "modifyLiquidities", args: [unlockData, deadline] });

export const deadlineIn = (seconds = 600) => BigInt(Math.floor(Date.now() / 1000) + seconds);

/** The two approvals the PositionManager needs to pull a token: ERC-20 approve to Permit2, then a Permit2 allowance. */
export function permit2Approvals(d: Deployment, token: Address, amount: bigint, symbol = "token"): UnsignedTx[] {
  const expiration = Math.floor(Date.now() / 1000) + 30 * 86400;
  return [
    {
      to: token,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [d.permit2, amount] }),
      value: 0n,
      chainId: d.chain.id,
      description: `Approve Permit2 to move ${symbol}`,
    },
    {
      to: d.permit2,
      data: encodeFunctionData({ abi: permit2Abi, functionName: "approve", args: [token, d.positionManager, amount, expiration] }),
      value: 0n,
      chainId: d.chain.id,
      description: `Let the PositionManager use ${symbol} through Permit2 for 30 days`,
    },
  ];
}

/** New position: MINT_POSITION, SETTLE_PAIR, then SWEEP both currencies back (the unused slack). */
export function mintTx(d: Deployment, o: { key: PoolKey; tickLower: number; tickUpper: number; liquidity: bigint; amount0Max: bigint; amount1Max: bigint; owner: Address; deadline?: bigint }): UnsignedTx {
  const { key } = o;
  return {
    to: d.positionManager,
    data: modify(
      unlock(
        [A.MINT_POSITION, A.SETTLE_PAIR, A.SWEEP, A.SWEEP],
        [enc.mint(key, o.tickLower, o.tickUpper, o.liquidity, o.amount0Max, o.amount1Max, o.owner), enc.pair(key), enc.sweep(key.currency0, o.owner), enc.sweep(key.currency1, o.owner)],
      ),
      o.deadline ?? deadlineIn(),
    ),
    value: 0n,
    chainId: d.chain.id,
    description: `Mint a position on ticks ${o.tickLower} to ${o.tickUpper} with liquidity ${o.liquidity}`,
  };
}

/** Add to an existing position: INCREASE_LIQUIDITY, SETTLE_PAIR, SWEEP both. */
export function increaseTx(d: Deployment, o: { key: PoolKey; tokenId: bigint; liquidity: bigint; amount0Max: bigint; amount1Max: bigint; owner: Address; deadline?: bigint }): UnsignedTx {
  const { key } = o;
  return {
    to: d.positionManager,
    data: modify(
      unlock(
        [A.INCREASE_LIQUIDITY, A.SETTLE_PAIR, A.SWEEP, A.SWEEP],
        [enc.modify(o.tokenId, o.liquidity, o.amount0Max, o.amount1Max), enc.pair(key), enc.sweep(key.currency0, o.owner), enc.sweep(key.currency1, o.owner)],
      ),
      o.deadline ?? deadlineIn(),
    ),
    value: 0n,
    chainId: d.chain.id,
    description: `Add liquidity ${o.liquidity} to position ${o.tokenId}`,
  };
}

/** Remove liquidity and collect fees (and Pawtom's donated charges): DECREASE_LIQUIDITY, TAKE_PAIR. liquidity 0
 *  collects only. */
export function decreaseTx(d: Deployment, o: { key: PoolKey; tokenId: bigint; liquidity: bigint; amount0Min: bigint; amount1Min: bigint; owner: Address; deadline?: bigint }): UnsignedTx {
  return {
    to: d.positionManager,
    data: modify(unlock([A.DECREASE_LIQUIDITY, A.TAKE_PAIR], [enc.modify(o.tokenId, o.liquidity, o.amount0Min, o.amount1Min), enc.take(o.key, o.owner)]), o.deadline ?? deadlineIn()),
    value: 0n,
    chainId: d.chain.id,
    description: o.liquidity === 0n ? `Collect fees of position ${o.tokenId}` : `Remove liquidity ${o.liquidity} from position ${o.tokenId}`,
  };
}

/** Close a position: BURN_POSITION (all liquidity and fees), TAKE_PAIR. */
export function burnTx(d: Deployment, o: { key: PoolKey; tokenId: bigint; amount0Min: bigint; amount1Min: bigint; owner: Address; deadline?: bigint }): UnsignedTx {
  return {
    to: d.positionManager,
    data: modify(unlock([A.BURN_POSITION, A.TAKE_PAIR], [enc.burn(o.tokenId, o.amount0Min, o.amount1Min), enc.take(o.key, o.owner)]), o.deadline ?? deadlineIn()),
    value: 0n,
    chainId: d.chain.id,
    description: `Close position ${o.tokenId} and withdraw everything`,
  };
}

/** PositionInfo packs, from the top: poolId (200 bits) | tickUpper (24) | tickLower (24) | hasSubscriber (8). */
export function decodePositionInfo(info: bigint): { tickLower: number; tickUpper: number } {
  const s24 = (v: bigint) => {
    const n = Number(v & 0xffffffn);
    return n >= 0x800000 ? n - 0x1000000 : n;
  };
  return { tickLower: s24(info >> 8n), tickUpper: s24(info >> 32n) };
}
