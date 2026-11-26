import { useQuery } from "@tanstack/react-query";
import { decodeEventLog, type Hex } from "viem";
import { ADDR, MAIN_POOL, hookAbi, poolId, poolManagerAbi } from "./contracts";
import { displayPrice, logPriceFromSqrt } from "./chain";
import { assertFresh, CHAIN_ID, getAll, readIndex, supabaseEnabled } from "./supabase";

// Platform analytics for the main Pawtom pool (hook v8). Read from the Supabase index when it is configured and
// current; else rebuilt in the browser from the pool's full on-chain history (Blockscout's getLogs has no 1,000-block
// cap). Both paths apply the indexer's rules: each swap's charge comes from the hook's Charged event that follows it
// in its transaction, and its direction is with or against the measurement made at its block's first swap.

const API = "https://unichain-sepolia.blockscout.com/api";
const ID = poolId(MAIN_POOL.key);

type RawLog = { blockNumber: string; data: Hex; topics: (Hex | null)[]; timeStamp: string; transactionHash: Hex; logIndex: string };

async function getLogs(address: string, topic0: Hex, topic1: Hex): Promise<RawLog[]> {
  const q = new URLSearchParams({
    module: "logs",
    action: "getLogs",
    address,
    topic0,
    topic1,
    topic0_1_opr: "and",
    fromBlock: "0",
    toBlock: "latest",
  });
  const r = await fetch(`${API}?${q}`);
  const j = (await r.json().catch(() => ({ result: null }))) as { result: RawLog[] | null; message?: string };
  // "No records found" comes back as an empty list; a rate limit comes back as result: null. Never show the second as zero.
  if (!r.ok || !Array.isArray(j.result)) throw new Error(j.message ?? `Blockscout ${r.status}`);
  return j.result;
}

// Event topics: Swap on the PoolManager; Measured and Charged on the hook.
const TOPIC = {
  Swap: "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f",
  Measured: "0x87cb053bed0f16f1e954362deaaf2bc957f805ec5de620a72bfcf52bcdaa46ba",
  Charged: "0xab470625da58cf90441e0b6ff441a368fdd82a5da8dca07f70abc6c3bef98ffa",
} as const;

export type Direction = "with" | "against" | "unknown";

export type PoolSwap = {
  tx: Hex;
  block: number;
  time: number;
  u: number; // log-price after the swap
  usdc: bigint; // pool-side deltas from the swapper's view
  weth: bigint;
  charge0: bigint;
  charge1: bigint;
  /** The charge's two parts, valued in USDC at the swap's price, and their total; and the swap's USDC volume. */
  momentumUsdc: number;
  priorityUsdc: number;
  chargeUsdc: number;
  volumeUsdc: number;
  /** With or against the move the hook measured at the start of the swap's block. */
  direction: Direction;
};

/** One measurement: the last active block's net log-price move and the volatility after folding it in. */
export type Measurement = { tx: Hex; time: number; delta: number; sigma: number };

export type Analytics = {
  swaps: PoolSwap[];
  measurements: Measurement[];
  totals: { swaps: number; charged: number; chargeUsdc: number; momentumUsdc: number; priorityUsdc: number; volumeUsdc: number };
  byDirection: Record<"with" | "against", { volumeUsdc: number; chargeUsdc: number; count: number }>;
  fetchedAt: number;
  /** Where the numbers came from: the Supabase index, or the chain via Blockscout. */
  source: "index" | "chain";
};

/** A charge in the unspecified currency, valued in USDC at the swap's log-price u (raw WETH per USDC). */
const usdcValue = (amount: bigint, inCurrency0: boolean, u: number) =>
  inCurrency0 ? Number(amount) / 1e6 : (Number(amount) / 1e18) * displayPrice(u);

export async function loadAnalyticsFromChain(): Promise<Analytics> {
  const [swapLogs, measuredLogs, chargedLogs] = await Promise.all([
    getLogs(ADDR.poolManager, TOPIC.Swap, ID),
    getLogs(ADDR.hook, TOPIC.Measured, ID),
    getLogs(ADDR.hook, TOPIC.Charged, ID),
  ]);
  const decode = (abi: readonly unknown[], l: RawLog) =>
    decodeEventLog({ abi: abi as never, data: l.data, topics: l.topics.filter(Boolean) as [Hex, ...Hex[]] }) as unknown as {
      eventName: string;
      args: Record<string, bigint | string | boolean>;
    };
  const all = [...swapLogs, ...measuredLogs, ...chargedLogs].sort(
    (a, b) => Number(a.blockNumber) - Number(b.blockNumber) || Number(a.logIndex) - Number(b.logIndex),
  );

  const swaps: PoolSwap[] = [];
  const measurements: Measurement[] = [];
  const lastSwapOf = new Map<string, PoolSwap>();
  let uPrev: number | null = null;
  let delta = 0;
  let measuredBlock = -1;
  let swapBlock = -1;
  for (const l of all) {
    const block = Number(l.blockNumber);
    const time = Number(l.timeStamp);
    const topic = l.topics[0];
    if (topic === TOPIC.Measured) {
      const { args } = decode(hookAbi, l);
      delta = Number(args.delta as bigint) / 1e18;
      measuredBlock = block;
      measurements.push({ tx: l.transactionHash, time, delta, sigma: Number(args.sigmaPerSecond as bigint) / 1e18 });
    } else if (topic === TOPIC.Swap) {
      const { args } = decode(poolManagerAbi, l);
      if (block !== swapBlock) {
        swapBlock = block;
        if (measuredBlock !== block) delta = 0; // a block without a measurement faces none
      }
      const u = logPriceFromSqrt(args.sqrtPriceX96 as bigint);
      const direction: Direction =
        delta !== 0 && uPrev !== null && u !== uPrev ? ((u > uPrev) === (delta > 0) ? "with" : "against") : "unknown";
      const s: PoolSwap = {
        tx: l.transactionHash,
        block,
        time,
        u,
        usdc: args.amount0 as bigint,
        weth: args.amount1 as bigint,
        charge0: 0n,
        charge1: 0n,
        momentumUsdc: 0,
        priorityUsdc: 0,
        chargeUsdc: 0,
        volumeUsdc: Math.abs(Number(args.amount0 as bigint) / 1e6),
        direction,
      };
      swaps.push(s);
      lastSwapOf.set(l.transactionHash, s);
      uPrev = u;
    } else if (topic === TOPIC.Charged) {
      const s = lastSwapOf.get(l.transactionHash);
      if (!s) continue;
      const { args } = decode(hookAbi, l);
      const in0 = args.inCurrency0 as boolean;
      const m = args.momentum as bigint;
      const p = args.priority as bigint;
      if (in0) s.charge0 = m + p;
      else s.charge1 = m + p;
      s.momentumUsdc = usdcValue(m, in0, s.u);
      s.priorityUsdc = usdcValue(p, in0, s.u);
      s.chargeUsdc = s.momentumUsdc + s.priorityUsdc;
    }
  }
  swaps.reverse();
  return { swaps, measurements: measurements.reverse(), ...summarize(swaps), fetchedAt: Date.now(), source: "chain" };
}

type SwapRow = {
  tx_hash: Hex;
  block_number: number;
  log_index: number;
  block_time: string;
  amount0: string;
  amount1: string;
  log_price: number;
  charge0: string;
  charge1: string;
  charge_momentum: string;
  charge_priority: string;
  charge_usdc: string;
  volume_usdc: string;
  direction: string;
};
type MeasurementRow = { tx_hash: Hex; block_number: number; log_index: number; block_time: string; delta: number; sigma: number };

const POOL_FILTER = `chain_id=eq.${CHAIN_ID}&pool_id=eq.${ID.toLowerCase()}`;
export const SWAP_SELECT =
  "tx_hash,block_time,amount0::text,amount1::text,log_price,charge0::text,charge1::text,charge_momentum::text,charge_priority::text,charge_usdc::text,volume_usdc::text,direction";

export const swapFromRow = (r: SwapRow): PoolSwap => {
  const charge0 = BigInt(r.charge0);
  const charge1 = BigInt(r.charge1);
  const momentum = BigInt(r.charge_momentum);
  const priority = BigInt(r.charge_priority);
  const in0 = charge0 > 0n;
  return {
    tx: r.tx_hash,
    block: r.block_number,
    time: Date.parse(r.block_time) / 1000,
    u: r.log_price,
    usdc: BigInt(r.amount0),
    weth: BigInt(r.amount1),
    charge0,
    charge1,
    momentumUsdc: usdcValue(momentum, in0, r.log_price),
    priorityUsdc: usdcValue(priority, in0, r.log_price),
    chargeUsdc: Number(r.charge_usdc),
    volumeUsdc: Number(r.volume_usdc),
    direction: r.direction === "with" || r.direction === "against" ? r.direction : "unknown",
  };
};

export async function loadAnalyticsFromIndex(): Promise<Analytics> {
  await assertFresh();
  const [swapRows, measurementRows] = await Promise.all([
    getAll<SwapRow>("swaps", SWAP_SELECT, POOL_FILTER),
    getAll<MeasurementRow>("measurements", "tx_hash,block_time,delta,sigma", POOL_FILTER),
  ]);
  const swaps = swapRows.map(swapFromRow); // newest first, as the chain path returns them
  const measurements: Measurement[] = measurementRows.map((r) => ({
    tx: r.tx_hash,
    time: Date.parse(r.block_time) / 1000,
    delta: r.delta,
    sigma: r.sigma,
  }));
  return { swaps, measurements, ...summarize(swaps), fetchedAt: Date.now(), source: "index" };
}

/** The index when it is configured and current, else the chain. */
export async function loadAnalytics(): Promise<Analytics> {
  if (readIndex()) {
    try {
      return await loadAnalyticsFromIndex();
    } catch {
      /* Supabase is down or behind: the chain path below still gives the right numbers, only slower */
    }
  }
  return loadAnalyticsFromChain();
}

export function useAnalytics() {
  return useQuery({
    queryKey: ["analytics"],
    queryFn: loadAnalytics,
    staleTime: supabaseEnabled ? 15_000 : 60_000,
    // The index answers in one small query, so the tape can refresh often; the chain path stays gentle on Blockscout.
    refetchInterval: supabaseEnabled ? 20_000 : 90_000,
    retry: 5,
    retryDelay: (n) => Math.min(30_000, 1500 * 2 ** n),
  });
}

/** Totals and the with/against split for any slice of swaps, so a time range re-scopes every number together. */
export function summarize(swaps: PoolSwap[]) {
  const byDirection = {
    with: { volumeUsdc: 0, chargeUsdc: 0, count: 0 },
    against: { volumeUsdc: 0, chargeUsdc: 0, count: 0 },
  };
  for (const s of swaps) {
    if (s.direction === "unknown") continue;
    byDirection[s.direction].volumeUsdc += s.volumeUsdc;
    byDirection[s.direction].chargeUsdc += s.chargeUsdc;
    byDirection[s.direction].count += 1;
  }
  return {
    totals: {
      swaps: swaps.length,
      charged: swaps.filter((s) => s.chargeUsdc > 0).length,
      chargeUsdc: swaps.reduce((a, s) => a + s.chargeUsdc, 0),
      momentumUsdc: swaps.reduce((a, s) => a + s.momentumUsdc, 0),
      priorityUsdc: swaps.reduce((a, s) => a + s.priorityUsdc, 0),
      volumeUsdc: swaps.reduce((a, s) => a + s.volumeUsdc, 0),
    },
    byDirection,
  };
}
