#!/usr/bin/env node
// Pawtom MCP server (stdio). Read-only tools over @pawtom/sdk, plus builders that return UNSIGNED transactions: this
// server never holds a key, signs or sends anything. Default deployment: Pawtom v8 on Unichain Sepolia (testnet).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PawtomClient, formatAmount, parseAmount, type PawtomPool, type Token } from "@pawtom/sdk";
import { getAddress, isAddress, isHash, type Address, type Hex } from "viem";

const DOCS = join(dirname(fileURLToPath(import.meta.url)), "..", "docs");
const pawtom = new PawtomClient({ rpcUrl: process.env.PAWTOM_RPC_URL || undefined });

// ------------------------------------------------------------------------------------------------- helpers

/** JSON with bigints as decimal strings: exact, and safe for any client. */
const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

function result(summary: string[], data: unknown) {
  return { content: [{ type: "text" as const, text: `${summary.join("\n")}\n\n${json(data)}` }] };
}

function failure(e: unknown) {
  const msg = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  return { isError: true, content: [{ type: "text" as const, text: `Error: ${msg}` }] };
}

function pickPool(name?: string): PawtomPool {
  return pawtom.pool(name);
}

function pickToken(pool: PawtomPool, t: string): Token {
  const s = t.trim();
  for (const tok of [pool.token0, pool.token1]) {
    if (tok.symbol.toLowerCase() === s.toLowerCase() || tok.address.toLowerCase() === s.toLowerCase()) return tok;
  }
  throw new Error(`"${t}" is not a token of ${pool.name}; use ${pool.token0.symbol} or ${pool.token1.symbol}`);
}

function amountOf(text: string, decimals: number): bigint {
  const v = parseAmount(text, decimals);
  if (v === null || v <= 0n) throw new Error(`"${text}" is not a positive amount with at most ${decimals} decimals`);
  return v;
}

function address(a: string, what: string): Address {
  if (!isAddress(a, { strict: false })) throw new Error(`${what} "${a}" is not an address`);
  return getAddress(a);
}

const gweiToWei = (g: number) => BigInt(Math.round(g * 1e9));

// ------------------------------------------------------------------------------------------------- server

const server = new McpServer({ name: "pawtom", version: "0.1.0" });

const poolArg = z.string().optional().describe('Pool name, id or hook address. Default: "USDC/WETH (v8)"');

server.registerTool(
  "pawtom_pool_state",
  {
    title: "Pawtom pool state",
    description:
      "Live state of a Pawtom pool: price, liquidity, the measured move a swap now faces (and whether it still counts), " +
      "volatility, the momentum and priority charge settings, and the exact momentum rates for a swap now.",
    inputSchema: { pool: poolArg },
  },
  async ({ pool }) => {
    try {
      const st = await pawtom.getPool(pickPool(pool));
      const m = st.measurement;
      return result(
        [
          `${st.pool.name} at block ${st.block}: ${st.price.toFixed(2)} ${st.pool.quote.symbol} per ${st.pool.base.symbol}.`,
          m.fresh
            ? `Measured move: ${m.moveBps >= 0 ? "+" : ""}${m.moveBps.toFixed(3)} bps, ${m.ageSeconds}s old (counts for ${st.params.gap}s). Swaps continuing it pay up to ${st.params.capPips / 100} bps.`
            : "No fresh measured move: no swap pays a momentum charge right now.",
          `Momentum charge ${st.momentumOn ? "on" : "off"}; priority charge ${st.priorityOn ? `on above ${formatAmount(st.params.priorityFloor, 9)} gwei` : "off"}.`,
        ],
        st,
      );
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_quote",
  {
    title: "Quote a Pawtom swap",
    description:
      "Exact quote through the canonical V4Quoter, simulated at the priority fee the swap will be sent with, so it " +
      "includes Pawtom's charges as settlement will in the same block. Returns the amounts, the slippage-bounded " +
      "limit to send, and the breakdown: LP fee, momentum charge, priority charge, with plain-language reasons.",
    inputSchema: {
      pool: poolArg,
      tokenIn: z.string().describe("Symbol (USDC, WETH) or address of the token paid"),
      amount: z.string().describe('Decimal amount, e.g. "1000" (exact input) or the exact output wanted'),
      exactIn: z.boolean().optional().describe("true (default): amount is the input; false: amount is the output"),
      priorityFeeGwei: z.number().min(0).optional().describe("Priority fee per gas the swap will bid. Default 0.001 (no priority charge)"),
      slippageBps: z.number().min(0).max(5000).optional().describe("Slippage for the limit, bps. Default 50"),
    },
  },
  async ({ pool, tokenIn, amount, exactIn, priorityFeeGwei, slippageBps }) => {
    try {
      const p = pickPool(pool);
      const tin = pickToken(p, tokenIn);
      const tout = tin === p.token0 ? p.token1 : p.token0;
      const ex = exactIn ?? true;
      const q = await pawtom.quote({
        pool: p,
        tokenIn: tin.address,
        amount: amountOf(amount, ex ? tin.decimals : tout.decimals),
        exactIn: ex,
        priorityFeePerGas: priorityFeeGwei === undefined ? undefined : gweiToWei(priorityFeeGwei),
        slippageBps,
      });
      const fin = formatAmount(q.amountIn, q.tokenIn.decimals, 8);
      const fout = formatAmount(q.amountOut, q.tokenOut.decimals, 8);
      return result(
        [
          `${fin} ${q.tokenIn.symbol} -> ${fout} ${q.tokenOut.symbol} (block ${q.block}).`,
          ...q.explanation,
          `Send with ${q.exactIn ? "amountOutMin" : "amountInMax"} = ${formatAmount(q.limit, q.exactIn ? q.tokenOut.decimals : q.tokenIn.decimals, 8)}.`,
          ...q.warnings.map((w) => `Note: ${w}`),
        ],
        q,
      );
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_priority_rate",
  {
    title: "Pawtom priority charge rate",
    description:
      "The priority charge rate a swap pays at a given priority fee per gas (tx.gasprice - basefee), exact from the " +
      "hook. Zero at or below the floor (0.1 gwei by default).",
    inputSchema: { pool: poolArg, priorityFeeGwei: z.number().min(0) },
  },
  async ({ pool, priorityFeeGwei }) => {
    try {
      const rate = await pawtom.priorityRate(gweiToWei(priorityFeeGwei), pickPool(pool));
      const bps = Number(rate) / 1e14;
      return result([`At ${priorityFeeGwei} gwei of priority fee: ${bps.toFixed(4)} bps of the swap.`], { rateWad: rate, bps });
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_explain_tx",
  {
    title: "Explain a Pawtom swap",
    description:
      "What each Pawtom swap in a transaction paid, and why: its momentum and priority charges, the measured move its " +
      "block faced, whether it went with or against it, and the priority fee it bid.",
    inputSchema: { txHash: z.string().describe("Transaction hash (0x...)") },
  },
  async ({ txHash }) => {
    try {
      if (!isHash(txHash)) throw new Error(`"${txHash}" is not a transaction hash`);
      const swaps = await pawtom.explainTx(txHash as Hex);
      if (swaps.length === 0) return result(["No Pawtom swap in this transaction."], []);
      return result(swaps.flatMap((s, i) => [`Swap ${i + 1} in ${s.pool?.name}:`, ...s.explanation.map((x) => `  ${x}`)]), swaps);
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_recent_swaps",
  {
    title: "Recent Pawtom swaps",
    description: "Recent swaps of a Pawtom pool from the chain, newest first, with the charges each paid.",
    inputSchema: {
      pool: poolArg,
      blocks: z.number().int().min(10).max(20_000).optional().describe("How many blocks back (1 s each). Default 3000"),
      limit: z.number().int().min(1).max(200).optional().describe("Most rows to return. Default 20"),
    },
  },
  async ({ pool, blocks, limit }) => {
    try {
      const rows = await pawtom.recentSwaps({ pool: pickPool(pool), blocks, limit: limit ?? 20 });
      const charged = rows.filter((r) => r.momentum + r.priority > 0n).length;
      return result([`${rows.length} swaps (${charged} charged) in the last ${blocks ?? 3000} blocks.`], rows);
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_position",
  {
    title: "Pawtom LP position",
    description: "An LP position by token id: its pool, owner, range, liquidity, whether it is in range, and what it holds.",
    inputSchema: { tokenId: z.string().describe("PositionManager token id") },
  },
  async ({ tokenId }) => {
    try {
      const p = await pawtom.position(BigInt(tokenId));
      return result(
        [`Position ${tokenId} in ${p.pool?.name ?? "a non-Pawtom pool"}: ticks ${p.tickLower} to ${p.tickUpper}, ${p.inRange ? "in range" : "out of range"}.`],
        p,
      );
    } catch (e) {
      return failure(e);
    }
  },
);

const unsignedNote = "UNSIGNED: review, then sign and send with your own wallet, in order. Nothing has been sent.";

server.registerTool(
  "pawtom_build_swap",
  {
    title: "Build a Pawtom swap (unsigned)",
    description:
      "Unsigned transactions for a swap: an ERC-20 approval if the owner's allowance is short, then the swap, bounded by " +
      "the quote's slippage limit and bidding a priority fee below the floor unless told otherwise. Never signs or sends.",
    inputSchema: {
      pool: poolArg,
      tokenIn: z.string(),
      amount: z.string(),
      recipient: z.string().describe("Address that receives the output"),
      owner: z.string().optional().describe("Address paying; if given, its allowance is checked and an approval added"),
      exactIn: z.boolean().optional(),
      priorityFeeGwei: z.number().min(0).optional(),
      slippageBps: z.number().min(0).max(5000).optional(),
    },
  },
  async ({ pool, tokenIn, amount, recipient, owner, exactIn, priorityFeeGwei, slippageBps }) => {
    try {
      const p = pickPool(pool);
      const tin = pickToken(p, tokenIn);
      const tout = tin === p.token0 ? p.token1 : p.token0;
      const ex = exactIn ?? true;
      const { quote, transactions } = await pawtom.buildSwap({
        pool: p,
        tokenIn: tin.address,
        amount: amountOf(amount, ex ? tin.decimals : tout.decimals),
        exactIn: ex,
        recipient: address(recipient, "recipient"),
        owner: owner ? address(owner, "owner") : undefined,
        priorityFeePerGas: priorityFeeGwei === undefined ? undefined : gweiToWei(priorityFeeGwei),
        slippageBps,
      });
      return result([unsignedNote, ...transactions.map((t, i) => `${i + 1}. ${t.description}`), ...quote.explanation], { transactions, quote });
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_build_add_liquidity",
  {
    title: "Build a Pawtom LP position (unsigned)",
    description:
      "Unsigned transactions to open a position: Permit2 approvals for both tokens, then the mint. The range is +-rangePct " +
      "around the current price (default 5%). Amounts are the most to deposit; the unused rest is returned.",
    inputSchema: {
      pool: poolArg,
      owner: z.string(),
      amount0: z.string().describe("Most of token0 (USDC) to deposit, decimal"),
      amount1: z.string().describe("Most of token1 (WETH) to deposit, decimal"),
      rangePct: z.number().min(0.1).max(500).optional(),
      slippageBps: z.number().min(0).max(5000).optional(),
    },
  },
  async ({ pool, owner, amount0, amount1, rangePct, slippageBps }) => {
    try {
      const p = pickPool(pool);
      const r = await pawtom.buildAddLiquidity({
        pool: p,
        owner: address(owner, "owner"),
        amount0Max: amountOf(amount0, p.token0.decimals),
        amount1Max: amountOf(amount1, p.token1.decimals),
        rangePct,
        slippageBps,
      });
      return result([unsignedNote, `Range: ticks ${r.tickLower} to ${r.tickUpper}.`, ...r.transactions.map((t, i) => `${i + 1}. ${t.description}`)], r);
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_build_remove_liquidity",
  {
    title: "Build a Pawtom LP withdrawal (unsigned)",
    description: "Unsigned transaction to remove a percentage of a position (100 closes it) and collect its fees and Pawtom charges.",
    inputSchema: { tokenId: z.string(), owner: z.string(), percent: z.number().gt(0).max(100).optional() },
  },
  async ({ tokenId, owner, percent }) => {
    try {
      const tx = await pawtom.buildRemoveLiquidity({ tokenId: BigInt(tokenId), owner: address(owner, "owner"), percent });
      return result([unsignedNote, tx.description], tx);
    } catch (e) {
      return failure(e);
    }
  },
);

server.registerTool(
  "pawtom_benchmark",
  {
    title: "Pawtom real-flow benchmark",
    description:
      "How well charge mechanisms land on informed flow, judged on real swaps against Binance's one-second price at a " +
      "10 s markout: informed / uninformed charge per dollar with its 90% interval, AUC, informed profit recovered, " +
      "arbitrage priced out, and the charge on small swaps. Covers Pawtom v6-v8 on Unichain pools, the pooled " +
      "out-of-sample weeks, and Uniswap's VolatilePair on its own Ethereum pool. Ineligible datasets are marked.",
    inputSchema: {
      dataset: z.string().optional().describe('A dataset name, "pooled", or omit to list them'),
      mechanism: z.string().optional().describe("Filter rows by mechanism name (substring)"),
    },
  },
  async ({ dataset, mechanism }) => {
    try {
      const b = JSON.parse(readFileSync(join(DOCS, "benchmark.json"), "utf8"));
      const filt = (rows: { mechanism: string }[]) =>
        mechanism ? rows.filter((r) => r.mechanism.toLowerCase().includes(mechanism.toLowerCase())) : rows;
      if (!dataset) {
        const list = b.datasets.map((d: { dataset: string; pool: string; eligible: boolean; note?: string }) =>
          `${d.dataset}: ${d.pool}${d.eligible ? "" : ` (ineligible: ${d.note})`}`);
        return result(["Datasets (pass one as `dataset`, or \"pooled\"):", ...list], { datasets: list });
      }
      if (dataset === "pooled") return result([`Pooled out-of-sample ETH/USDC weeks: ${b.pooled_oos.weeks.join(", ")}.`], filt(b.pooled_oos.results));
      const d = b.datasets.find((x: { dataset: string }) => x.dataset === dataset);
      if (!d) throw new Error(`unknown dataset "${dataset}"`);
      return result(
        [`${d.dataset}: ${d.pool}, ${d.days?.join(" to ")}, ${d.swaps} swaps${d.eligible ? "" : `. INELIGIBLE: ${d.note}`}.`],
        { ...d, results: filt(d.results) },
      );
    } catch (e) {
      return failure(e);
    }
  },
);

// ------------------------------------------------------------------------------------------------- resources

for (const [name, file, description] of [
  ["mechanism", "mechanism.md", "Pawtom's exact formulas, parameters, and each property with the test that checks it"],
  ["integrating", "integrating.md", "For routers, indexers and LPs: quoting at the gas price, events, routing and the allowlist"],
  ["preregistration", "preregistration.md", "The out-of-sample test: criteria fixed before the data, then every result, failures included"],
  ["deployments", "deployments.md", "Every Pawtom deployment on Unichain Sepolia, with live checks"],
] as const) {
  server.registerResource(name, `pawtom://${name}`, { title: name, description, mimeType: "text/markdown" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "text/markdown", text: readFileSync(join(DOCS, file), "utf8") }],
  }));
}

await server.connect(new StdioServerTransport());
