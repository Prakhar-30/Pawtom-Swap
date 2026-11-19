import { useQuery } from "@tanstack/react-query";
import { ADDR, MAIN_POOL, poolId, poolManagerAbi } from "./contracts";
import { logPriceFromSqrt, publicClient } from "./chain";

export type SwapRow = {
  tx: `0x${string}`;
  block: bigint;
  amount0: bigint;
  amount1: bigint;
  u: number;
  /** Charge donated to LPs in the same transaction (raw, token0 and token1). */
  donated0: bigint;
  donated1: bigint;
};

const CHUNK = 1000n; // the public RPC caps eth_getLogs at 1,000 blocks
const CHUNKS = 10n; // about 2.8 hours at Unichain's 1 s blocks

/** Recent swaps through the main Pawtom pool, with the charge read from the PoolManager's Donate by the hook. */
export async function recentSwaps(): Promise<{ rows: SwapRow[]; fromBlock: bigint; toBlock: bigint }> {
  const id = poolId(MAIN_POOL.key);
  const toBlock = await publicClient.getBlockNumber();
  const fromBlock = toBlock - CHUNK * CHUNKS;
  const ranges = Array.from({ length: Number(CHUNKS) }, (_, i) => {
    const start = fromBlock + BigInt(i) * CHUNK + 1n;
    return { start, end: start + CHUNK - 1n };
  });
  const swapEvent = poolManagerAbi.find((x) => x.type === "event" && x.name === "Swap")!;
  const donateEvent = poolManagerAbi.find((x) => x.type === "event" && x.name === "Donate")!;
  const results = await Promise.all(
    ranges.map(async ({ start, end }) => {
      const [swaps, donates] = await Promise.all([
        publicClient.getLogs({ address: ADDR.poolManager, event: swapEvent, args: { id }, fromBlock: start, toBlock: end }),
        publicClient.getLogs({
          address: ADDR.poolManager,
          event: donateEvent,
          args: { id, sender: ADDR.hook },
          fromBlock: start,
          toBlock: end,
        }),
      ]);
      return { swaps, donates };
    }),
  );
  const donatedByTx = new Map<string, [bigint, bigint]>();
  for (const r of results)
    for (const d of r.donates) {
      const prev = donatedByTx.get(d.transactionHash) ?? [0n, 0n];
      donatedByTx.set(d.transactionHash, [prev[0] + (d.args.amount0 ?? 0n), prev[1] + (d.args.amount1 ?? 0n)]);
    }
  const rows: SwapRow[] = [];
  for (const r of results)
    for (const s of r.swaps) {
      const don = donatedByTx.get(s.transactionHash) ?? [0n, 0n];
      rows.push({
        tx: s.transactionHash,
        block: s.blockNumber,
        amount0: s.args.amount0 ?? 0n,
        amount1: s.args.amount1 ?? 0n,
        u: logPriceFromSqrt(s.args.sqrtPriceX96 ?? 0n),
        donated0: don[0],
        donated1: don[1],
      });
    }
  rows.sort((a, b) => (a.block < b.block ? 1 : -1));
  return { rows: rows.slice(0, 50), fromBlock, toBlock };
}

export function useRecentSwaps() {
  return useQuery({ queryKey: ["swaps", "main"], queryFn: recentSwaps, refetchInterval: 15_000, staleTime: 10_000 });
}
