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
  /** Log-price now and the reference μ, both u = ln(raw price token1/token0). */
  u: number;
  mu: number;
  sqrtPriceX96: bigint;
  tick: number;
  liquidity: bigint;
  /** Window: last re-measure (s), length T (s). */
  lastCollapse: number;
  interval: number;
  /** Per-second volatility σ, packet width w and dead zone z (log-price units). */
  sigma: number;
  w: number;
  z: number;
  /** Charge cap as a fraction (0.004 = 40 bps) and the LP fee as a fraction. */
  cap: number;
  fee: number;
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
  const [slot0, liq, st, prm, wid] = await Promise.all([
    publicClient.readContract({ address: ADDR.poolManager, abi: poolManagerAbi, functionName: "extsload", args: [slots.slot0], ...at }),
    publicClient.readContract({ address: ADDR.poolManager, abi: poolManagerAbi, functionName: "extsload", args: [slots.liquidity], ...at }),
    publicClient.readContract({ address: ADDR.hook, abi: hookAbi, functionName: "state", args: [id], ...at }),
    publicClient.readContract({ address: ADDR.hook, abi: hookAbi, functionName: "params", args: [id], ...at }),
    publicClient.readContract({ address: ADDR.hook, abi: hookAbi, functionName: "widths", args: [pool.key], ...at }),
  ]);
  const s0 = BigInt(slot0 as Hex);
  const sqrtPriceX96 = s0 & ((1n << 160n) - 1n);
  const rawTick = Number((s0 >> 160n) & 0xffffffn);
  const tick = rawTick >= 0x800000 ? rawTick - 0x1000000 : rawTick;
  const [lastCollapse, interval, muC, sigma2] = st;
  const [w, z] = wid;
  return {
    block: block.number,
    blockTime: Number(block.timestamp),
    u: logPriceFromSqrt(sqrtPriceX96),
    mu: Number(muC) / WAD,
    sqrtPriceX96,
    tick,
    liquidity: BigInt(liq as Hex) & ((1n << 128n) - 1n),
    lastCollapse: Number(lastCollapse),
    interval: Number(interval),
    sigma: Math.sqrt(Number(sigma2) / WAD),
    w: Number(w) / WAD,
    z: Number(z) / WAD,
    cap: Number(prm[0]) / 1e6,
    fee: pool.key.fee / 1e6,
  };
}

/** Display price: quote per base (USDC per WETH), from a log-price u = ln(raw token1/token0). */
export function displayPrice(u: number, pool = MAIN_POOL): number {
  const raw = Math.exp(u); // token1 raw per token0 raw
  const t1PerT0 = raw * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return pool.base.address === pool.token1.address ? 1 / t1PerT0 : t1PerT0;
}

/** Window status, truthfully: re-measures happen at the first swap after T, not on a timer. */
export function windowStatus(p: PoolSnapshot, now: number) {
  const elapsed = Math.max(0, now - p.lastCollapse);
  return { elapsed, due: elapsed >= p.interval, closesIn: Math.max(0, p.interval - elapsed) };
}
