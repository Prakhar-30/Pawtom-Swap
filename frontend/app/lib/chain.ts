import { createPublicClient, http, type Hex } from "viem";
import { ADDR, MAIN_POOL, hookAbi, poolId, poolManagerAbi, poolStateSlots, unichainSepolia } from "./contracts";

const chain = {
  ...unichainSepolia,
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as const } },
};

export const publicClient = createPublicClient({
  chain,
  transport: http(undefined, { batch: true, retryCount: 3 }),
  batch: { multicall: true },
});

export type PoolSnapshot = {
  /** Block the snapshot was read at, and that block's timestamp (seconds). */
  block: bigint;
  blockTime: number;
  /** Log-price now, u = ln(raw price token1/token0). */
  u: number;
  sqrtPriceX96: bigint;
  tick: number;
  liquidity: bigint;
  /** The measured move a swap made now faces: the last active block's net log-price move (0 = none), and when that
   *  block started (s). It counts while it is at most `gap` seconds old. */
  delta: number;
  measuredAt: number;
  gap: number;
  /** Per-second volatility sigma, kernel width w = kW*sigma and dead zone z (log-price units). */
  sigma: number;
  w: number;
  z: number;
  /** Momentum charge cap, as a fraction (0.0002 = 2 bps), and the LP fee. */
  cap: number;
  fee: number;
  /** The hook's own rates for a swap now: raising the price (oneForZero) or lowering it (zeroForOne). */
  upRate: number;
  downRate: number;
  /** Priority charge: fraction of the swap per wei of priority fee above the floor (wei per gas), capped. */
  priorityRate: number;
  priorityFloor: bigint;
  priorityCap: number;
};

const WAD = 1e18;
const Q96 = 2 ** 96;

export function logPriceFromSqrt(sqrtPriceX96: bigint): number {
  return 2 * Math.log(Number(sqrtPriceX96) / Q96);
}

export async function readPool(pool = MAIN_POOL): Promise<PoolSnapshot> {
  const id = poolId(pool.key);
  const slots = poolStateSlots(id);
  const block = await publicClient.getBlock({ blockTag: "latest" });
  const at = { blockNumber: block.number };
  const [slot0, liq, st, prm, rates] = await Promise.all([
    publicClient.readContract({ address: ADDR.poolManager, abi: poolManagerAbi, functionName: "extsload", args: [slots.slot0], ...at }),
    publicClient.readContract({ address: ADDR.poolManager, abi: poolManagerAbi, functionName: "extsload", args: [slots.liquidity], ...at }),
    publicClient.readContract({ address: ADDR.hook, abi: hookAbi, functionName: "state", args: [id], ...at }),
    publicClient.readContract({ address: ADDR.hook, abi: hookAbi, functionName: "params", args: [id], ...at }),
    publicClient.readContract({ address: ADDR.hook, abi: hookAbi, functionName: "momentumRates", args: [pool.key], ...at }),
  ]);
  const s0 = BigInt(slot0 as Hex);
  const sqrtPriceX96 = s0 & ((1n << 160n) - 1n);
  const rawTick = Number((s0 >> 160n) & 0xffffffn);
  const tick = rawTick >= 0x800000 ? rawTick - 0x1000000 : rawTick;
  const liquidity = BigInt(liq as Hex) & ((1n << 128n) - 1n);
  const [blockNumber, blockTime, prevTime, uStart, delta, sigmaPs] = st;
  const [capPips, priorityCapPips, kW, kZ, , gap, , , , priorityFloor, priorityRate] = prm;
  const u = logPriceFromSqrt(sqrtPriceX96);
  // The measurement a swap now faces, as the hook's momentumRates() sees it: a swap in a new block measures the
  // block that started at uStart.
  const sameBlock = BigInt(blockNumber) === block.number;
  const sigma = Number(sigmaPs) / WAD;
  return {
    block: block.number,
    blockTime: Number(block.timestamp),
    u,
    sqrtPriceX96,
    tick,
    liquidity,
    delta: sameBlock ? Number(delta) / WAD : liquidity > 0n ? u - Number(uStart) / WAD : 0,
    measuredAt: sameBlock ? Number(prevTime) : Number(blockTime),
    gap: Number(gap),
    sigma,
    w: (Number(kW) / WAD) * sigma,
    z: ((Number(kZ) / WAD) * pool.key.fee) / 1e6,
    cap: Number(capPips) / 1e6,
    fee: pool.key.fee / 1e6,
    upRate: Number(rates[0]) / WAD,
    downRate: Number(rates[1]) / WAD,
    priorityRate: Number(priorityRate) / WAD,
    priorityFloor: BigInt(priorityFloor),
    priorityCap: Number(priorityCapPips) / 1e6,
  };
}

/** Display price: quote per base (USDC per WETH), from a log-price u = ln(raw token1/token0). */
export function displayPrice(u: number, pool = MAIN_POOL): number {
  const raw = Math.exp(u); // token1 raw per token0 raw
  const t1PerT0 = raw * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return pool.base.address === pool.token1.address ? 1 / t1PerT0 : t1PerT0;
}

/** A raw log-price move in bps of the displayed price (USDC per WETH rises when raw WETH-per-USDC falls). */
export const displayMoveBps = (delta: number, pool = MAIN_POOL) => (pool.base.address === pool.token1.address ? -delta : delta) / 1e-4;

/** The measurement a swap now faces: its age and whether it still counts. */
export function measurementStatus(p: PoolSnapshot, now: number) {
  const age = Math.max(0, now - p.measuredAt);
  const fresh = p.delta !== 0 && age <= p.gap;
  return { age, fresh, expiresIn: Math.max(0, p.gap - age) };
}
