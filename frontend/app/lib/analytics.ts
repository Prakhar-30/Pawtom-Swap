import { useQuery } from "@tanstack/react-query";
import { decodeEventLog, type Hex } from "viem";
import { ADDR, MAIN_POOL, hookAbi, poolId, poolManagerAbi } from "./contracts";
import { displayPrice, logPriceFromSqrt } from "./chain";

// Platform analytics for the main Pawtom pool, from its full on-chain history (Blockscout's getLogs has no
// 1,000-block cap). Everything is computed in the browser; the Supabase indexer takes over in the backend phase.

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

// Event topics: Swap and Donate on the PoolManager, Collapse on the hook.
const TOPIC = {
  Swap: "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f",
  Donate: "0x29ef05caaff9404b7cb6d1c0e9bbae9eaa7ab2541feba1a9c4248594c08156cb",
  Collapse: "0x46268c84a610cc37705afe09aac306add99e261f61d5edaf820c8951712314b5",
} as const;

export type PoolSwap = {
  tx: Hex;
  block: number;
  time: number;
  u: number; // log-price after the swap
  usdc: bigint; // pool-side deltas from the swapper's view
  weth: bigint;
  charge0: bigint;
  charge1: bigint;
  /** Charge valued in USDC at the swap's price, and the swap's USDC volume. */
  chargeUsdc: number;
  volumeUsdc: number;
  /** Relative to the measured price in force: did the swap move the price away from μ or back toward it? */
  direction: "away" | "toward" | "unknown";
};

export type Remeasure = { tx: Hex; time: number; mu: number; sigma: number; interval: number };

export type Analytics = {
  swaps: PoolSwap[];
  remeasures: Remeasure[];
  totals: { swaps: number; charged: number; chargeUsdc: number; volumeUsdc: number };
  byDirection: Record<"away" | "toward", { volumeUsdc: number; chargeUsdc: number; count: number }>;
  fetchedAt: number;
};

const n = (v: bigint, d: number) => Number(v) / 10 ** d;

export async function loadAnalytics(): Promise<Analytics> {
  const [swapLogs, donateLogs, collapseLogs] = await Promise.all([
    getLogs(ADDR.poolManager, TOPIC.Swap, ID),
    getLogs(ADDR.poolManager, TOPIC.Donate, ID),
    getLogs(ADDR.hook, TOPIC.Collapse, ID),
  ]);
  const decode = (abi: readonly unknown[], l: RawLog) =>
    decodeEventLog({ abi: abi as never, data: l.data, topics: l.topics.filter(Boolean) as [Hex, ...Hex[]] }) as unknown as {
      eventName: string;
      args: Record<string, bigint | string>;
    };

  const donated = new Map<string, [bigint, bigint]>();
  for (const l of donateLogs) {
    const { args } = decode(poolManagerAbi, l);
    if ((args.sender as string).toLowerCase() !== ADDR.hook.toLowerCase()) continue;
    const prev = donated.get(l.transactionHash) ?? [0n, 0n];
    donated.set(l.transactionHash, [prev[0] + (args.amount0 as bigint), prev[1] + (args.amount1 as bigint)]);
  }

  const remeasures: Remeasure[] = collapseLogs.map((l) => {
    const { args } = decode(hookAbi, l);
    return {
      tx: l.transactionHash,
      time: Number(l.timeStamp),
      mu: Number(args.muC as bigint) / 1e18,
      sigma: Number(args.sigmaPerSecond as bigint) / 1e18,
      interval: Number(args.interval as bigint),
    };
  });
  remeasures.sort((a, b) => a.time - b.time);

  const ordered = [...swapLogs].sort((a, b) => Number(a.blockNumber) - Number(b.blockNumber) || Number(a.logIndex) - Number(b.logIndex));
  const swaps: PoolSwap[] = [];
  const seenCharge = new Set<string>();
  let uPrev: number | null = null;
  for (const l of ordered) {
    const { args } = decode(poolManagerAbi, l);
    const time = Number(l.timeStamp);
    const u = logPriceFromSqrt(args.sqrtPriceX96 as bigint);
    // The reference in force: the latest re-measure at or before this swap (a re-measure happens at a swap's start).
    const mu = [...remeasures].reverse().find((r) => r.time <= time)?.mu;
    let direction: PoolSwap["direction"] = "unknown";
    if (mu !== undefined && uPrev !== null) direction = Math.abs(u - mu) > Math.abs(uPrev - mu) ? "away" : "toward";
    // A transaction's donation belongs to its first swap (the away leg pays; a return leg in the same tx does not).
    const d = seenCharge.has(l.transactionHash) ? [0n, 0n] : (donated.get(l.transactionHash) ?? [0n, 0n]);
    seenCharge.add(l.transactionHash);
    const price = displayPrice(u); // USDC per WETH
    const usdc = args.amount0 as bigint;
    const weth = args.amount1 as bigint;
    swaps.push({
      tx: l.transactionHash,
      block: Number(l.blockNumber),
      time,
      u,
      usdc,
      weth,
      charge0: d[0],
      charge1: d[1],
      chargeUsdc: n(d[0], 6) + n(d[1], 18) * price,
      volumeUsdc: Math.abs(n(usdc, 6)),
      direction,
    });
    uPrev = u;
  }

  const byDirection = {
    away: { volumeUsdc: 0, chargeUsdc: 0, count: 0 },
    toward: { volumeUsdc: 0, chargeUsdc: 0, count: 0 },
  };
  for (const s of swaps) {
    if (s.direction === "unknown") continue;
    byDirection[s.direction].volumeUsdc += s.volumeUsdc;
    byDirection[s.direction].chargeUsdc += s.chargeUsdc;
    byDirection[s.direction].count += 1;
  }
  return {
    swaps: swaps.reverse(),
    remeasures: remeasures.reverse(),
    totals: {
      swaps: swaps.length,
      charged: swaps.filter((s) => s.chargeUsdc > 0).length,
      chargeUsdc: swaps.reduce((a, s) => a + s.chargeUsdc, 0),
      volumeUsdc: swaps.reduce((a, s) => a + s.volumeUsdc, 0),
    },
    byDirection,
    fetchedAt: Date.now(),
  };
}

export function useAnalytics() {
  return useQuery({
    queryKey: ["analytics"],
    queryFn: loadAnalytics,
    staleTime: 60_000,
    refetchInterval: 90_000,
    retry: 5,
    retryDelay: (n) => Math.min(30_000, 1500 * 2 ** n),
  });
}

/** Totals and the away/toward split for any slice of swaps, so a time range re-scopes every number together. */
export function summarize(swaps: PoolSwap[]) {
  const byDirection = {
    away: { volumeUsdc: 0, chargeUsdc: 0, count: 0 },
    toward: { volumeUsdc: 0, chargeUsdc: 0, count: 0 },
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
      volumeUsdc: swaps.reduce((a, s) => a + s.volumeUsdc, 0),
    },
    byDirection,
  };
}
