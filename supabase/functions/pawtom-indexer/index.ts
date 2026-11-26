// Pawtom indexer: copies the main pool's on-chain history into the `pawtom` schema.
//
// Runs every minute (pg_cron + pg_net, sending the project's secret key) and on demand for a backfill. Each run reads
// the cursor, then walks forward from it in block ranges up to the chain head minus a 2-block safety lag. For each
// range it fetches the pool's PoolManager logs (Swap, ModifyLiquidity) and the v8 hook's Measured and Charged logs,
// decodes them exactly as the app does, and hands the range to pawtom.indexer_ingest(), which writes it in one transaction:
// idempotent upserts, a cursor check, reorg detection and one writer per stream. A run stops after its time budget
// and the next run carries on from the cursor, which bounds the work per run (backpressure).
//
// Secrets: UNICHAIN_RPC_URL (set with `supabase secrets set`). The Supabase URL and keys are injected by the platform.

import { withSupabase } from "npm:@supabase/server@1";
import { createPublicClient, decodeEventLog, http, parseAbi, type Hex, type Log } from "npm:viem@2.58.4";
import { unichainSepolia } from "npm:viem@2.58.4/chains";

const CHAIN_ID = 1301;
const STREAM = "unichain-sepolia:pawtom-v8"; // v7 history stays under "unichain-sepolia:pawtom-v7", v6 under "pawtom-main"
const POOL_MANAGER = "0x00B036B58a818B1BC34d502D3fE730Db729e62AC";
const POSITION_MANAGER = "0xf969Aee60879C54bAAed9F3eD26147Db216Fd664";
const HOOK = "0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4"; // PawtomHook v8
const TOKEN0 = "0x577CC3ab9650832658029E3C9dd051A035f8eD23"; // test USDC, 6 decimals
const TOKEN1 = "0x6e28800a4f656E30C03B3d26cF097C624a3932B1"; // test WETH, 18 decimals
const POOL_ID = "0xa44025b9aae971eb76839a3f87af584d9d8b447ad23924bfbd95c6b4a6044862" as Hex;
const START_BLOCK = 68828524n; // the v8 pool's Initialize
const LAG = 2n; // blocks behind the head, so a range is never read mid-reorg
const CHUNK = BigInt(Deno.env.get("INDEXER_CHUNK") ?? "1000"); // the public RPC's eth_getLogs limit
const TIME_BUDGET_MS = 100_000; // stay well inside the Edge Function wall-clock limit

const pmAbi = parseAbi([
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
  "event Donate(bytes32 indexed id, address indexed sender, uint256 amount0, uint256 amount1)",
  "event ModifyLiquidity(bytes32 indexed id, address indexed sender, int24 tickLower, int24 tickUpper, int256 liquidityDelta, bytes32 salt)",
]);
const hookAbi = parseAbi([
  "event Measured(bytes32 indexed id, int256 delta, uint256 sigmaPerSecond)",
  "event Charged(bytes32 indexed id, bool inCurrency0, uint256 momentum, uint256 priority)",
]);
const posAbi = parseAbi([
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
]);
const TOPIC = {
  Swap: "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f",
  Donate: "0x29ef05caaff9404b7cb6d1c0e9bbae9eaa7ab2541feba1a9c4248594c08156cb",
  ModifyLiquidity: "0xf208f4912782fd25c7f114ca3723a2d5dd6f3bcc3ac8db5af63baa85f711d5ec",
  Measured: "0x87cb053bed0f16f1e954362deaaf2bc957f805ec5de620a72bfcf52bcdaa46ba",
  Charged: "0xab470625da58cf90441e0b6ff441a368fdd82a5da8dca07f70abc6c3bef98ffa",
} as const;

const rpcUrl = Deno.env.get("UNICHAIN_RPC_URL");
// Timeouts and retries with exponential backoff on every RPC call.
const client = createPublicClient({
  chain: unichainSepolia,
  transport: http(rpcUrl, { timeout: 15_000, retryCount: 3, retryDelay: 400 }),
});
// The provider (Alchemy) refuses some eth_getLogs queries that the public Unichain RPC serves, so log queries fall
// back to the public RPC when the provider refuses them (a circuit breaker per query).
const publicClient = createPublicClient({
  chain: unichainSepolia,
  transport: http("https://sepolia.unichain.org", { timeout: 20_000, retryCount: 3, retryDelay: 500 }),
});
let providerLogsOpen = true; // closes for the rest of a run after the provider refuses a log query
// deno-lint-ignore no-explicit-any
async function getLogs(params: any): Promise<Log[]> {
  if (providerLogsOpen) {
    try {
      return (await client.request({ method: "eth_getLogs", params: [params] })) as Log[];
    } catch (e) {
      providerLogsOpen = false;
      log("getlogs_fallback", { reason: e instanceof Error ? e.message.split("\n")[0] : String(e) });
    }
  }
  return (await publicClient.request({ method: "eth_getLogs", params: [params] })) as Log[];
}

const lower = (a: string) => a.toLowerCase();
/** The step a run is on, reported with any failure so the cause is clear from the response and the logs. */
let stage = "start";
const log = (event: string, fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ event, stream: STREAM, ...fields }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));

/** The same maths as the app (frontend/app/lib/chain.ts): u = ln(raw price token1 per token0); USDC per WETH. */
const logPriceFromSqrt = (sqrtPriceX96: bigint) => 2 * Math.log(Number(sqrtPriceX96) / 2 ** 96);
const usdcPerWeth = (u: number) => 1 / (Math.exp(u) * 10 ** (6 - 18));

type State = {
  last_block: number | null;
  last_block_hash: string | null;
  last_log_price: number | null;
  last_swap_block: number | null;
  last_measure: { block_number: number; delta: number } | null;
};
/** Carried across ranges: the last price, the block of the last swap, and the measurement in force. */
type Carry = { u: number | null; swapBlock: number | null; measureBlock: number | null; delta: number };

async function rangeLogs(from: bigint, to: bigint) {
  stage = `getLogs ${from}-${to}`;
  const range = { fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` };
  const [pm, hook] = await Promise.all([
    getLogs({ address: POOL_MANAGER, ...range, topics: [[TOPIC.Swap, TOPIC.ModifyLiquidity], POOL_ID] }),
    getLogs({ address: HOOK, ...range, topics: [[TOPIC.Measured, TOPIC.Charged], POOL_ID] }),
  ]);
  return [...pm, ...hook].sort(
    (a, b) => Number(BigInt(a.blockNumber!) - BigInt(b.blockNumber!)) || Number(a.logIndex) - Number(b.logIndex),
  );
}

/** Decode one range into the rows pawtom.indexer_ingest() writes. */
async function buildBatch(from: bigint, to: bigint, carry: Carry) {
  const logs = await rangeLogs(from, to);
  const blockNums = new Set<bigint>([from, to, ...logs.map((l) => BigInt(l.blockNumber!))]);
  const txs = new Set<Hex>(logs.filter((l) => l.topics[0] === TOPIC.Swap || l.topics[0] === TOPIC.ModifyLiquidity).map((l) => l.transactionHash!));
  stage = `blocks and senders ${from}-${to}`;
  const [blocks, senders] = await Promise.all([
    Promise.all([...blockNums].map((n) => client.getBlock({ blockNumber: n }))),
    Promise.all([...txs].map((h) => client.getTransaction({ hash: h }))),
  ]);
  const blockAt = new Map(blocks.map((b) => [b.number, b]));
  const txOf = new Map(senders.map((t) => [t.hash, t]));
  const iso = (n: bigint) => new Date(Number(blockAt.get(n)!.timestamp) * 1000).toISOString();
  /** The priority fee per gas the transaction paid: what the hook's priority charge reads (tx.gasprice - basefee). */
  const tipOf = (h: Hex, bn: bigint): bigint => {
    const t = txOf.get(h)!;
    const base = blockAt.get(bn)!.baseFeePerGas ?? 0n;
    const price = t.maxFeePerGas !== undefined && t.maxPriorityFeePerGas !== undefined
      ? (t.maxFeePerGas - base < t.maxPriorityFeePerGas ? t.maxFeePerGas : base + t.maxPriorityFeePerGas)
      : (t.gasPrice ?? 0n);
    return price > base ? price - base : 0n;
  };

  const swaps: Record<string, unknown>[] = [];
  const measurements: Record<string, unknown>[] = [];
  const liquidity: Record<string, unknown>[] = [];
  const touched = new Map<bigint, { tick_lower: number; tick_upper: number }>();
  const wallets = new Map<string, string>();
  const lastSwapOf = new Map<string, Record<string, unknown>>(); // tx -> its latest swap row (Charged follows it)

  for (const l of logs) {
    const bn = BigInt(l.blockNumber!);
    const base = { tx_hash: lower(l.transactionHash!), log_index: Number(l.logIndex), pool_id: POOL_ID, block_number: Number(bn), block_time: iso(bn) };
    if (l.topics[0] === TOPIC.Measured) {
      const { args } = decodeEventLog({ abi: hookAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }) as unknown as {
        args: { delta: bigint; sigmaPerSecond: bigint };
      };
      // A measurement is made at the first swap of a block, before that swap: it is the move the block's swaps face.
      carry.delta = Number(args.delta) / 1e18;
      carry.measureBlock = Number(bn);
      measurements.push({ ...base, delta: carry.delta, sigma: Number(args.sigmaPerSecond) / 1e18 });
    } else if (l.topics[0] === TOPIC.Swap) {
      const { args } = decodeEventLog({ abi: pmAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }) as unknown as {
        args: { amount0: bigint; amount1: bigint; sqrtPriceX96: bigint; tick: number };
      };
      if (carry.swapBlock !== Number(bn)) {
        // First swap of a block: without a Measured log in this block, the block faces no measurement.
        carry.swapBlock = Number(bn);
        if (carry.measureBlock !== Number(bn)) carry.delta = 0;
      }
      const u = logPriceFromSqrt(args.sqrtPriceX96);
      let direction = "unknown";
      if (carry.delta !== 0 && carry.u !== null && u !== carry.u) direction = (u > carry.u) === (carry.delta > 0) ? "with" : "against";
      const txFrom = lower(txOf.get(l.transactionHash!)!.from);
      wallets.set(txFrom, base.block_time);
      const row: Record<string, unknown> = {
        ...base,
        tx_from: txFrom,
        amount0: args.amount0.toString(),
        amount1: args.amount1.toString(),
        sqrt_price_x96: args.sqrtPriceX96.toString(),
        tick: Number(args.tick),
        log_price: u,
        charge0: "0",
        charge1: "0",
        charge_usdc: 0,
        volume_usdc: Math.abs(Number(args.amount0)) / 1e6,
        direction,
        charge_momentum: "0",
        charge_priority: "0",
        priority_fee: tipOf(l.transactionHash!, bn).toString(),
      };
      swaps.push(row);
      lastSwapOf.set(l.transactionHash!, row);
      carry.u = u;
    } else if (l.topics[0] === TOPIC.Charged) {
      const { args } = decodeEventLog({ abi: hookAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }) as unknown as {
        args: { inCurrency0: boolean; momentum: bigint; priority: bigint };
      };
      const row = lastSwapOf.get(l.transactionHash!);
      if (!row) {
        log("charged_without_swap", { tx: l.transactionHash });
        continue;
      }
      const total = args.momentum + args.priority;
      row.charge_momentum = args.momentum.toString();
      row.charge_priority = args.priority.toString();
      row.charge0 = args.inCurrency0 ? total.toString() : "0";
      row.charge1 = args.inCurrency0 ? "0" : total.toString();
      row.charge_usdc = args.inCurrency0 ? Number(total) / 1e6 : (Number(total) / 1e18) * usdcPerWeth(row.log_price as number);
    } else if (l.topics[0] === TOPIC.ModifyLiquidity) {
      const { args } = decodeEventLog({ abi: pmAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }) as unknown as {
        args: { sender: string; tickLower: number; tickUpper: number; liquidityDelta: bigint; salt: Hex };
      };
      // Positions minted through the PositionManager carry their NFT id in the salt.
      const tokenId = lower(args.sender) === lower(POSITION_MANAGER) ? BigInt(args.salt) : null;
      const txFrom = lower(txOf.get(l.transactionHash!)!.from);
      wallets.set(txFrom, base.block_time);
      liquidity.push({
        ...base,
        tx_from: txFrom,
        token_id: tokenId === null ? null : Number(tokenId),
        tick_lower: Number(args.tickLower),
        tick_upper: Number(args.tickUpper),
        liquidity_delta: args.liquidityDelta.toString(),
      });
      if (tokenId !== null) touched.set(tokenId, { tick_lower: Number(args.tickLower), tick_upper: Number(args.tickUpper) });
    }
  }

  stage = `positions ${from}-${to}`;
  // Current owner and liquidity of every position this range touched, read at the range's last block.
  const positions = await Promise.all(
    [...touched].map(async ([tokenId, r]) => {
      const [owner, liq] = await Promise.all([
        client.readContract({ address: POSITION_MANAGER, abi: posAbi, functionName: "ownerOf", args: [tokenId], blockNumber: to }).catch(() => null),
        client.readContract({ address: POSITION_MANAGER, abi: posAbi, functionName: "getPositionLiquidity", args: [tokenId], blockNumber: to }),
      ]);
      // A burned position has no owner any more; keep it, empty, under the last known wallet.
      return { token_id: Number(tokenId), pool_id: POOL_ID, owner: owner ? lower(owner) : null, ...r, liquidity: liq.toString() };
    }),
  );

  return {
    blocks: [...blockAt.values()].map((b) => ({ number: Number(b.number), hash: b.hash, parent_hash: b.parentHash, time: new Date(Number(b.timestamp) * 1000).toISOString() })),
    to_hash: blockAt.get(to)!.hash,
    parent_hash: blockAt.get(from)!.parentHash,
    swaps,
    measurements,
    liquidity,
    positions: positions.filter((p) => p.owner !== null),
    wallets: [...wallets].map(([address, seen]) => ({ address, seen })),
  };
}

export default {
  fetch: withSupabase({ auth: "secret" }, async (_req, ctx) => {
    try {
      return await run(ctx.supabaseAdmin.schema("pawtom"));
    } catch (e) {
      // Report what failed (never a key: RPC errors carry the method, not the URL) and let the next run retry.
      const message = e instanceof Error ? e.message.split("\n")[0].replace(/https?:\/\/\S+/g, "<rpc>") : String(e);
      log("run_failed", { stage, error: message });
      return Response.json({ stage, error: message }, { status: 500 });
    }
  }),
};

// deno-lint-ignore no-explicit-any
async function run(db: any): Promise<Response> {
    const started = Date.now();
    providerLogsOpen = true; // each run tries the provider again first
    if (!rpcUrl) return Response.json({ error: "UNICHAIN_RPC_URL is not set" }, { status: 500 });

    stage = "state";
    const { data: state, error: stateErr } = await db.rpc("indexer_state", { p_stream: STREAM, p_chain_id: CHAIN_ID, p_pool_id: POOL_ID });
    if (stateErr) return Response.json({ error: stateErr.message }, { status: 500 });
    const s = state as State;
    const carry: Carry = {
      u: s.last_log_price,
      swapBlock: s.last_swap_block,
      measureBlock: s.last_measure?.block_number ?? null,
      delta: s.last_measure && s.last_measure.block_number === s.last_swap_block ? s.last_measure.delta : 0,
    };
    stage = "head";
    const head = (await client.getBlockNumber()) - LAG;
    let from = s.last_block === null ? START_BLOCK : BigInt(s.last_block) + 1n;
    let batches = 0;
    let rows = 0;

    while (from <= head && Date.now() - started < TIME_BUDGET_MS) {
      const to = from + CHUNK - 1n < head ? from + CHUNK - 1n : head;
      const batch = await buildBatch(from, to, carry);
      stage = `ingest ${from}-${to}`;
      const { data: res, error } = await db.rpc("indexer_ingest", {
        p: {
          stream: STREAM,
          chain_id: CHAIN_ID,
          pool_id: POOL_ID,
          start_block: Number(START_BLOCK),
          from_block: Number(from),
          to_block: Number(to),
          pool: { pool_id: POOL_ID, hook: lower(HOOK), token0: lower(TOKEN0), token1: lower(TOKEN1), fee: 450, tick_spacing: 20, created_block: Number(START_BLOCK) },
          ...batch,
          parent_hash: s.last_block === null && from === START_BLOCK ? null : batch.parent_hash,
        },
      });
      if (error) {
        log("ingest_error", { from, to, error: error.message });
        return Response.json({ error: error.message, from: from.toString() }, { status: 500 });
      }
      const r = res as { ok: boolean; reason?: string; last_block?: number };
      if (!r.ok) {
        if (r.reason === "reorg" && r.last_block) {
          // Step back 50 blocks and let the next run re-read them.
          const back = BigInt(r.last_block) - 50n > START_BLOCK ? BigInt(r.last_block) - 50n : START_BLOCK;
          const b = await client.getBlock({ blockNumber: back });
          await db.rpc("indexer_rewind", { p_stream: STREAM, p_chain_id: CHAIN_ID, p_to_block: Number(back), p_to_hash: b.hash });
          log("reorg_rewind", { to_block: back });
        } else {
          log("ingest_skipped", { reason: r.reason, from, to });
        }
        break;
      }
      batches += 1;
      rows += batch.swaps.length + batch.measurements.length + batch.liquidity.length;
      from = to + 1n;
    }

    const summary = { batches, rows, cursor: (from - 1n).toString(), head: head.toString(), lag_blocks: (head - (from - 1n)).toString(), ms: Date.now() - started };
    log("run", summary);
    return Response.json(summary);
}
