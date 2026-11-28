// Pawtom read API (Supabase Edge Function). Read-only, versioned under /v1:
//
//   GET /v1/health                          indexer freshness and the chain head
//   GET /v1/pools                           Pawtom pools
//   GET /v1/pools/:pool                     live pool state (price, measurement, charge settings, exact rates)
//   GET /v1/pools/:pool/quote?...           exact quote with the charge breakdown, at a priority fee
//   GET /v1/pools/:pool/swaps?...           indexed swaps with their charges, newest first
//   GET /v1/pools/:pool/analytics?hours=    volume and charges over a window, with/against split
//   GET /v1/tx/:hash                        what each Pawtom swap in a transaction paid, and why
//   GET /v1/positions/:tokenId              an LP position
//   GET /v1/benchmark[?dataset=]            the real-flow benchmark (model/results/benchmark.json)
//   GET /v1/openapi.json                    this API's OpenAPI description
//
// Callers send the project's publishable key (`apikey` header): it is safe to share and only reads public chain
// data. :pool is a pool id, a pool name, or "default". Big numbers are decimal strings. Live reads carry asOfBlock.

import { withSupabase } from "npm:@supabase/server@1";
import { PawtomClient, formatAmount, parseAmount, poolId } from "./_sdk.js";

type PawtomPool = ReturnType<PawtomClient["pool"]>;
import benchmark from "./benchmark.json" with { type: "json" };
import openapi from "./openapi.json" with { type: "json" };

const CHAIN_ID = 1301;
const pawtom = new PawtomClient({ rpcUrl: Deno.env.get("UNICHAIN_RPC_URL") || undefined });

const body = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
function ok(v: unknown, cacheSeconds = 0) {
  return new Response(body(v), {
    headers: {
      "content-type": "application/json",
      "cache-control": cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : "no-store",
    },
  });
}
class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const bad = (m: string) => new HttpError(400, m);

// Best-effort per-instance limit; put Upstash (or similar) in front for a hard one.
const hits = new Map<string, { n: number; t: number }>();
function limited(req: Request): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "?";
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.t > 60_000) {
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  h.n += 1;
  return h.n > 120;
}

function pickPool(which: string): PawtomPool {
  if (which === "default") return pawtom.pool();
  try {
    return pawtom.pool(decodeURIComponent(which));
  } catch (e) {
    throw new HttpError(404, (e as Error).message);
  }
}

function tokenOf(pool: PawtomPool, t: string | null) {
  if (!t) throw bad("tokenIn is required");
  for (const tok of [pool.token0, pool.token1]) {
    if (tok.symbol.toLowerCase() === t.toLowerCase() || tok.address.toLowerCase() === t.toLowerCase()) return tok;
  }
  throw bad(`tokenIn must be ${pool.token0.symbol} or ${pool.token1.symbol}`);
}

const num = (v: string | null, def: number, min: number, max: number, name: string) => {
  if (v === null) return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${name} must be a number in [${min}, ${max}]`);
  return n;
};

const SWAP_COLUMNS =
  "tx_hash,block_number,log_index,block_time,amount0::text,amount1::text,log_price,charge0::text,charge1::text," +
  "charge_momentum::text,charge_priority::text,priority_fee::text,charge_usdc::text,volume_usdc::text,direction";

export default {
  fetch: withSupabase({ auth: "publishable" }, async (req, ctx) => {
    if (req.method !== "GET") return ok({ error: "read-only API: use GET" }, 0);
    if (limited(req)) return new Response(body({ error: "rate limited: 120 requests a minute" }), { status: 429 });
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/pawtom-api/, "").replace(/\/+$/, "") || "/";
    const q = url.searchParams;
    const parts = path.split("/").filter(Boolean); // ["v1", ...]
    const db = ctx.supabase.schema("pawtom");
    try {
      if (parts[0] !== "v1") throw new HttpError(404, "use /v1/... (see /v1/openapi.json)");
      const [, a, b, c] = parts;

      if (a === "openapi.json") return ok(openapi, 3600);

      if (a === "health") {
        const [{ data, error }, head] = await Promise.all([db.rpc("indexer_status"), pawtom.publicClient.getBlockNumber()]);
        if (error) throw new HttpError(502, error.message);
        const streams = (data ?? []) as { stream: string; last_block: number; updated_at: string }[];
        return ok({
          chainId: CHAIN_ID,
          chainHead: head,
          indexer: streams.map((s) => ({ ...s, blocksBehind: Number(head) - s.last_block })),
        });
      }

      if (a === "pools" && !b) {
        return ok(
          pawtom.deployment.pools.map((p) => ({ id: poolId(p.key), name: p.name, key: p.key, hookVersion: p.hookVersion, token0: p.token0, token1: p.token1 })),
          300,
        );
      }

      if (a === "pools" && b && !c) {
        const st = await pawtom.getPool(pickPool(b));
        return ok({ asOfBlock: st.block, ...st });
      }

      if (a === "pools" && b && c === "quote") {
        const pool = pickPool(b);
        const tin = tokenOf(pool, q.get("tokenIn"));
        const tout = tin === pool.token0 ? pool.token1 : pool.token0;
        const exactIn = q.get("exactIn") !== "false";
        const amount = parseAmount(q.get("amount") ?? "", exactIn ? tin.decimals : tout.decimals);
        if (!amount) throw bad("amount must be a positive decimal, e.g. amount=1000");
        const tipGwei = q.get("priorityFeeGwei");
        const quote = await pawtom.quote({
          pool,
          tokenIn: tin.address,
          amount,
          exactIn,
          priorityFeePerGas: tipGwei === null ? undefined : BigInt(Math.round(num(tipGwei, 0, 0, 1e6, "priorityFeeGwei") * 1e9)),
          slippageBps: num(q.get("slippageBps"), 50, 0, 5000, "slippageBps"),
        });
        return ok({ asOfBlock: quote.block, ...quote, display: { amountIn: formatAmount(quote.amountIn, tin.decimals), amountOut: formatAmount(quote.amountOut, tout.decimals) } });
      }

      if (a === "pools" && b && c === "swaps") {
        const pool = pickPool(b);
        const limit = num(q.get("limit"), 50, 1, 500, "limit");
        let query = db
          .from("swaps")
          .select(SWAP_COLUMNS)
          .eq("chain_id", CHAIN_ID)
          .eq("pool_id", poolId(pool.key).toLowerCase())
          .order("block_number", { ascending: false })
          .order("log_index", { ascending: false })
          .limit(limit);
        const before = q.get("beforeBlock");
        if (before !== null) query = query.lt("block_number", num(before, 0, 0, 1e12, "beforeBlock"));
        const { data, error } = await query;
        if (error) throw new HttpError(502, error.message);
        const rows = (data ?? []) as { block_number: number }[];
        return ok({ swaps: rows, nextBeforeBlock: rows.length === limit ? rows[rows.length - 1]!.block_number : null });
      }

      if (a === "pools" && b && c === "analytics") {
        const pool = pickPool(b);
        const hours = num(q.get("hours"), 24, 1, 24 * 90, "hours");
        const since = new Date(Date.now() - hours * 3600_000).toISOString();
        const { data, error } = await db
          .from("swaps")
          .select("direction,volume_usdc::text,charge_usdc::text,charge_momentum::text,charge_priority::text")
          .eq("chain_id", CHAIN_ID)
          .eq("pool_id", poolId(pool.key).toLowerCase())
          .gte("block_time", since)
          .limit(50_000);
        if (error) throw new HttpError(502, error.message);
        const agg = { swaps: 0, charged: 0, volumeUsdc: 0, chargeUsdc: 0, with: { swaps: 0, volumeUsdc: 0, chargeUsdc: 0 }, against: { swaps: 0, volumeUsdc: 0, chargeUsdc: 0 } };
        for (const r of (data ?? []) as { direction: string; volume_usdc: string; charge_usdc: string; charge_momentum: string; charge_priority: string }[]) {
          const v = Number(r.volume_usdc);
          const ch = Number(r.charge_usdc);
          agg.swaps += 1;
          agg.volumeUsdc += v;
          agg.chargeUsdc += ch;
          if (r.charge_momentum !== "0" || r.charge_priority !== "0") agg.charged += 1;
          if (r.direction === "with" || r.direction === "against") {
            const g = agg[r.direction];
            g.swaps += 1;
            g.volumeUsdc += v;
            g.chargeUsdc += ch;
          }
        }
        return ok({ pool: pool.name, hours, since, ...agg, chargeBpsOfVolume: agg.volumeUsdc ? (1e4 * agg.chargeUsdc) / agg.volumeUsdc : 0 }, 30);
      }

      if (a === "tx" && b) {
        if (!/^0x[0-9a-fA-F]{64}$/.test(b)) throw bad("not a transaction hash");
        return ok(await pawtom.explainTx(b as `0x${string}`), 60);
      }

      if (a === "positions" && b) {
        if (!/^\d+$/.test(b)) throw bad("tokenId must be an integer");
        return ok(await pawtom.position(BigInt(b)));
      }

      if (a === "benchmark") {
        const d = q.get("dataset");
        if (!d) return ok(benchmark, 3600);
        if (d === "pooled") return ok(benchmark.pooled_oos, 3600);
        const row = benchmark.datasets.find((x: { dataset: string }) => x.dataset === d);
        if (!row) throw new HttpError(404, `unknown dataset "${d}"`);
        return ok(row, 3600);
      }

      throw new HttpError(404, `no route ${path} (see /v1/openapi.json)`);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 502;
      const msg = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
      return new Response(body({ error: msg }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
  }),
};
