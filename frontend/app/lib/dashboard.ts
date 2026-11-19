import { useQuery } from "@tanstack/react-query";
import { decodeEventLog, getAddress, isAddress, parseAbi, type Address, type Hex } from "viem";
import { ADDR, MAIN_POOL, hookAbi, poolId, poolManagerAbi } from "./contracts";
import { publicClient } from "./chain";

// Personal history without an indexer: Blockscout's public API lists an address's transactions (CORS is open), and
// each Pawtom swap is read back from its own logs. The Supabase indexer replaces this in the backend phase.

const BLOCKSCOUT = "https://unichain-sepolia.blockscout.com/api/v2";
export const POSITION_MANAGER = "0xf969Aee60879C54bAAed9F3eD26147Db216Fd664" as const;
const POOL_ID = poolId(MAIN_POOL.key).toLowerCase();

export type MySwap = {
  tx: Hex;
  time: number;
  /** Pool deltas from the swapper's side: positive = received, negative = paid (raw units). */
  usdc: bigint;
  weth: bigint;
  /** Charge donated to LPs in the same transaction (raw units, token0 and token1). */
  charge0: bigint;
  charge1: bigint;
  status: "ok" | "error";
};

export type MyPosition = {
  tokenId: bigint;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  inRange: boolean;
  /** Share of the pool's in-range liquidity: the share of each charge this position receives while in range. */
  share: number;
};

type BsTx = { hash: Hex; to: { hash: string } | null; timestamp: string; status: string; method: string | null };
type BsLog = { address: { hash: string }; topics: (Hex | null)[]; data: Hex };

async function bs<T>(path: string): Promise<T> {
  const r = await fetch(`${BLOCKSCOUT}${path}`, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`Blockscout ${r.status}`);
  return r.json() as Promise<T>;
}

const events = [...poolManagerAbi, ...hookAbi].filter((x) => x.type === "event");

export const SCAN_PAGES = 4; // Blockscout pages of 50: the latest 200 transactions sent by the address

export async function mySwaps(address: Address): Promise<MySwap[]> {
  const items: BsTx[] = [];
  let next: Record<string, string | number> | null = null;
  for (let page = 0; page < SCAN_PAGES; page++) {
    const q = new URLSearchParams({ filter: "from", ...(next ? Object.fromEntries(Object.entries(next).map(([k, v]) => [k, String(v)])) : {}) });
    const r: { items: BsTx[]; next_page_params: Record<string, string | number> | null } = await bs(`/addresses/${address}/transactions?${q}`);
    items.push(...r.items);
    next = r.next_page_params;
    if (!next) break;
  }
  const swaps = items.filter(
    (t) => t.to?.hash.toLowerCase() === ADDR.router.toLowerCase() && (t.method ?? "").startsWith("swap"),
  );
  const out: MySwap[] = [];
  await Promise.all(
    swaps.slice(0, 25).map(async (t) => {
      const { items: logs } = await bs<{ items: BsLog[] }>(`/transactions/${t.hash}/logs`);
      let swap = null as MySwap | null;
      let c0 = 0n;
      let c1 = 0n;
      for (const l of logs) {
        if (l.address.hash.toLowerCase() !== ADDR.poolManager.toLowerCase()) continue;
        try {
          const ev = decodeEventLog({ abi: events, data: l.data, topics: l.topics.filter(Boolean) as [Hex, ...Hex[]] });
          const args = ev.args as Record<string, unknown>;
          if ((args.id as string)?.toLowerCase() !== POOL_ID) continue;
          if (ev.eventName === "Swap") {
            // PoolManager reports deltas from the swapper's side: negative = paid in, positive = received. A
            // transaction can hold several swaps (a round trip): sum them.
            swap = {
              tx: t.hash,
              time: Date.parse(t.timestamp) / 1000,
              usdc: (swap?.usdc ?? 0n) + (args.amount0 as bigint),
              weth: (swap?.weth ?? 0n) + (args.amount1 as bigint),
              charge0: 0n,
              charge1: 0n,
              status: t.status === "ok" ? "ok" : "error",
            };
          } else if (ev.eventName === "Donate" && (args.sender as string).toLowerCase() === ADDR.hook.toLowerCase()) {
            c0 += args.amount0 as bigint;
            c1 += args.amount1 as bigint;
          }
        } catch {
          /* a log from another contract or event */
        }
      }
      if (swap) out.push({ ...swap, charge0: c0, charge1: c1 });
    }),
  );
  return out.sort((a, b) => b.time - a.time);
}

const pmAbi = parseAbi([
  "function getPoolAndPositionInfo(uint256 tokenId) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, uint256 info)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128 liquidity)",
]);

const signed24 = (v: bigint) => {
  const n = Number(v & 0xffffffn);
  return n >= 0x800000 ? n - 0x1000000 : n;
};

export async function myPositions(address: Address, poolTick: number, poolLiquidity: bigint): Promise<MyPosition[]> {
  const { items } = await bs<{ items: { id: string; token: { address_hash: string } }[] }>(
    `/addresses/${address}/nft?type=ERC-721`,
  );
  const ids = items
    .filter((n) => n.token.address_hash.toLowerCase() === POSITION_MANAGER.toLowerCase())
    .map((n) => BigInt(n.id));
  const out: MyPosition[] = [];
  for (const tokenId of ids.slice(0, 20)) {
    const [[key, info], liquidity] = await Promise.all([
      publicClient.readContract({ address: POSITION_MANAGER, abi: pmAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] }),
      publicClient.readContract({ address: POSITION_MANAGER, abi: pmAbi, functionName: "getPositionLiquidity", args: [tokenId] }),
    ]);
    const k = MAIN_POOL.key;
    const same =
      key.hooks.toLowerCase() === k.hooks.toLowerCase() &&
      key.currency0.toLowerCase() === k.currency0.toLowerCase() &&
      key.currency1.toLowerCase() === k.currency1.toLowerCase() &&
      key.fee === k.fee &&
      key.tickSpacing === k.tickSpacing;
    if (!same) continue; // the same hook also serves other pools (e.g. the six-year replay pool)
    // PositionInfo packs: poolId (200 bits) | tickUpper (24) | tickLower (24) | hasSubscriber (8), from the top.
    const tickLower = signed24(info >> 8n);
    const tickUpper = signed24(info >> 32n);
    const inRange = poolTick >= tickLower && poolTick < tickUpper;
    out.push({
      tokenId,
      tickLower,
      tickUpper,
      liquidity,
      inRange,
      share: inRange && poolLiquidity > 0n ? Number(liquidity) / Number(poolLiquidity) : 0,
    });
  }
  return out;
}

export async function resolveAddress(input: string): Promise<Address | null> {
  const t = input.trim();
  if (isAddress(t)) return getAddress(t);
  if (!/\.eth$/i.test(t)) return null;
  // ENS lives on Ethereum mainnet, not on Unichain Sepolia.
  const { createPublicClient, http } = await import("viem");
  const { mainnet } = await import("viem/chains");
  const { normalize } = await import("viem/ens");
  const client = createPublicClient({ chain: mainnet, transport: http("https://ethereum-rpc.publicnode.com") });
  return client.getEnsAddress({ name: normalize(t) });
}

export function useMySwaps(address: Address | null) {
  return useQuery({ queryKey: ["mySwaps", address], queryFn: () => mySwaps(address!), enabled: !!address, staleTime: 15_000 });
}

export function useMyPositions(address: Address | null, tick?: number, liquidity?: bigint) {
  return useQuery({
    queryKey: ["myPositions", address, tick],
    queryFn: () => myPositions(address!, tick!, liquidity!),
    enabled: !!address && tick !== undefined && liquidity !== undefined,
    staleTime: 30_000,
  });
}
