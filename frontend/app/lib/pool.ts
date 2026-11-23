import { useQuery } from "@tanstack/react-query";
import { useAccount, useReadContracts } from "wagmi";
import { ADDR, MAIN_POOL, erc20Abi, poolId, unichainSepolia, type Token } from "./contracts";
import { displayPrice } from "./chain";
import { PERMIT2, POSITION_MANAGER, permit2Abi } from "./liquidity";
import { assertFresh, CHAIN_ID, getAll, readIndex } from "./supabase";

// Pool-level reads for the LP flow, and the one place that converts between ticks and displayed prices.
//
// Direction: a tick is ln(raw token1/token0) / ln(1.0001). Raw token1/token0 is WETH per USDC, so a HIGHER tick is a
// LOWER display price (USDC per WETH). A range's displayed minimum comes from its upper tick, and the maximum from its
// lower tick. Every screen goes through these helpers instead of doing that in its head.

const LN = Math.log(1.0001);
export const SPACING = MAIN_POOL.key.tickSpacing;

/** USDC per WETH at a tick. */
export const priceAtTick = (tick: number) => displayPrice(tick * LN);
/** The (unaligned) tick for a USDC-per-WETH price. */
export const tickAtDisplayPrice = (price: number) => {
  // displayPrice(u) = 1 / (e^u · 10^(d0 − d1)), so u = −ln(price · 10^(d0 − d1)).
  const scale = 10 ** (MAIN_POOL.token0.decimals - MAIN_POOL.token1.decimals);
  return -Math.log(price * scale) / LN;
};
/** A displayed price range [min, max] in USDC per WETH, to aligned ticks [lower, upper]. */
export function ticksForPriceRange(minPrice: number, maxPrice: number) {
  const a = tickAtDisplayPrice(maxPrice); // the high price is the low tick
  const b = tickAtDisplayPrice(minPrice);
  const lower = Math.floor(a / SPACING) * SPACING;
  const upper = Math.ceil(b / SPACING) * SPACING;
  return { lower, upper: upper > lower ? upper : lower + SPACING };
}
/** Aligned ticks to a displayed [min, max] (USDC per WETH). */
export const priceRangeForTicks = (lower: number, upper: number) => ({ min: priceAtTick(upper), max: priceAtTick(lower) });

export type LiquidityBand = { lower: number; upper: number; liquidity: number };

type LiquidityRow = { block_number: number; log_index: number; tick_lower: number; tick_upper: number; liquidity_delta: string };

/** Nets liquidity changes into the ranges that still hold liquidity. */
function netBands(changes: { lower: number; upper: number; delta: bigint }[]): LiquidityBand[] {
  const net = new Map<string, { lower: number; upper: number; liquidity: bigint }>();
  for (const c of changes) {
    const k = `${c.lower}:${c.upper}`;
    const prev = net.get(k) ?? { lower: c.lower, upper: c.upper, liquidity: 0n };
    prev.liquidity += c.delta;
    net.set(k, prev);
  }
  return [...net.values()].filter((b) => b.liquidity > 0n).map((b) => ({ ...b, liquidity: Number(b.liquidity) }));
}

/** Every liquidity change in the pool's history, from the Supabase index. */
async function liquidityBandsFromIndex(): Promise<LiquidityBand[]> {
  await assertFresh();
  const rows = await getAll<LiquidityRow>(
    "liquidity_events",
    "tick_lower,tick_upper,liquidity_delta::text",
    `chain_id=eq.${CHAIN_ID}&pool_id=eq.${poolId(MAIN_POOL.key).toLowerCase()}`,
  );
  return netBands(rows.map((r) => ({ lower: r.tick_lower, upper: r.tick_upper, delta: BigInt(r.liquidity_delta) })));
}

/** Every liquidity change in the pool's history (ModifyLiquidity), netted into active ranges. */
export async function liquidityBands(): Promise<LiquidityBand[]> {
  if (readIndex()) {
    try {
      return await liquidityBandsFromIndex();
    } catch {
      /* fall back to the chain */
    }
  }
  return liquidityBandsFromChain();
}

async function liquidityBandsFromChain(): Promise<LiquidityBand[]> {
  const q = new URLSearchParams({
    module: "logs",
    action: "getLogs",
    address: ADDR.poolManager,
    topic0: "0xf208f4912782fd25c7f114ca3723a2d5dd6f3bcc3ac8db5af63baa85f711d5ec", // ModifyLiquidity
    topic1: poolId(MAIN_POOL.key),
    topic0_1_opr: "and",
    fromBlock: "0",
    toBlock: "latest",
  });
  const r = await fetch(`https://unichain-sepolia.blockscout.com/api?${q}`);
  const j = (await r.json().catch(() => ({ result: null }))) as { result: { data: string }[] | null; message?: string };
  // A rate-limited or failed read must not look like "no liquidity": throw, so the query retries and the UI says so.
  if (!r.ok || !Array.isArray(j.result)) throw new Error(j.message ?? `Blockscout ${r.status}`);
  const s = (h: string) => {
    const v = BigInt(`0x${h}`);
    return v >= 1n << 255n ? v - (1n << 256n) : v;
  };
  return netBands(
    j.result.map((l) => {
      const d = l.data.slice(2);
      const w = (i: number) => d.slice(i * 64, i * 64 + 64);
      return { lower: Number(s(w(0))), upper: Number(s(w(1))), delta: s(w(2)) };
    }),
  );
}

export function useLiquidityBands() {
  return useQuery({
    queryKey: ["bands"],
    queryFn: liquidityBands,
    staleTime: 60_000,
    retry: 5,
    retryDelay: (n) => Math.min(30_000, 1500 * 2 ** n),
  });
}

/** Active liquidity at a tick, from the netted bands. */
export const liquidityAt = (bands: LiquidityBand[], tick: number) =>
  bands.reduce((a, b) => (tick >= b.lower && tick < b.upper ? a + b.liquidity : a), 0);

/** What a token still needs before the PositionManager can pull it: ERC-20 → Permit2, then Permit2 → PositionManager. */
export function useLpApprovals(tokens: Token[], amounts: bigint[]) {
  const { address } = useAccount();
  const now = Math.floor(Date.now() / 1000);
  const reads = useReadContracts({
    contracts: tokens.flatMap((t) => [
      { address: t.address, abi: erc20Abi, functionName: "allowance" as const, args: [address!, PERMIT2], chainId: unichainSepolia.id },
      {
        address: PERMIT2,
        abi: permit2Abi,
        functionName: "allowance" as const,
        args: [address!, t.address, POSITION_MANAGER],
        chainId: unichainSepolia.id,
      },
    ]),
    query: { enabled: !!address },
  });
  const steps = tokens.map((t, i) => {
    const erc = reads.data?.[i * 2]?.result as bigint | undefined;
    const p2 = reads.data?.[i * 2 + 1]?.result as readonly [bigint, number, number] | undefined;
    const need = amounts[i] ?? 0n;
    return {
      token: t,
      needsErc20: need > 0n && erc !== undefined && erc < need,
      needsPermit2: need > 0n && p2 !== undefined && (p2[0] < need || p2[1] <= now),
      known: erc !== undefined && p2 !== undefined,
    };
  });
  return { steps, refetch: reads.refetch, loading: reads.isLoading };
}

/* ---------- One position ---------- */

import { parseAbi as _parseAbi } from "viem";
import { publicClient as _client } from "./chain";

const pmReadAbi = _parseAbi([
  "function getPoolAndPositionInfo(uint256 tokenId) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, uint256 info)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128 liquidity)",
  "function ownerOf(uint256 tokenId) view returns (address)",
]);

export type Position = {
  tokenId: bigint;
  owner: `0x${string}`;
  lower: number;
  upper: number;
  liquidity: bigint;
  /** True when the position belongs to the Pawtom main pool. */
  pawtom: boolean;
};

const s24 = (v: bigint) => {
  const n = Number(v & 0xffffffn);
  return n >= 0x800000 ? n - 0x1000000 : n;
};

export async function readPosition(tokenId: bigint): Promise<Position | null> {
  try {
    const [[key, info], liquidity, owner] = await Promise.all([
      _client.readContract({ address: POSITION_MANAGER, abi: pmReadAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] }),
      _client.readContract({ address: POSITION_MANAGER, abi: pmReadAbi, functionName: "getPositionLiquidity", args: [tokenId] }),
      _client.readContract({ address: POSITION_MANAGER, abi: pmReadAbi, functionName: "ownerOf", args: [tokenId] }),
    ]);
    const k = MAIN_POOL.key;
    const pawtom =
      key.hooks.toLowerCase() === k.hooks.toLowerCase() &&
      key.currency0.toLowerCase() === k.currency0.toLowerCase() &&
      key.currency1.toLowerCase() === k.currency1.toLowerCase() &&
      key.fee === k.fee &&
      key.tickSpacing === k.tickSpacing;
    // PositionInfo, from the top: poolId (200 bits) | tickUpper (24) | tickLower (24) | hasSubscriber (8).
    return { tokenId, owner, lower: s24(info >> 8n), upper: s24(info >> 32n), liquidity, pawtom };
  } catch {
    return null; // burned, or never minted
  }
}

export function usePosition(tokenId: bigint | null) {
  return useQuery({ queryKey: ["position", tokenId?.toString()], queryFn: () => readPosition(tokenId!), enabled: tokenId !== null, staleTime: 10_000 });
}
