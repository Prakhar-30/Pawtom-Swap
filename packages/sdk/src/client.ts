import {
  createPublicClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  maxUint256,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
} from "viem";
import { erc20Abi, hookAbi, poolManagerAbi, positionManagerAbi, quoterAbi, routerAbi } from "./abis.js";
import {
  alignTick,
  amountsForLiquidity,
  burnTx,
  decodePositionInfo,
  decreaseTx,
  liquidityForAmounts,
  mintTx,
  permit2Approvals,
} from "./liquidity.js";
import { SAFE_PRIORITY_FEE, UNICHAIN_SEPOLIA, type Deployment, type PawtomPool, type Token } from "./deployments.js";
import {
  BPS,
  WAD,
  chargeOf,
  displayMoveBps,
  displayPrice,
  formatAmount,
  logPriceFromSqrt,
  poolId,
  poolStateSlots,
  priorityBid,
  rateBps,
} from "./math.js";

export type PawtomClientOptions = {
  /** Where Pawtom lives. Defaults to Unichain Sepolia. */
  deployment?: Deployment;
  /** Bring your own viem client, or give an RPC URL (default: the chain's public RPC). */
  publicClient?: PublicClient;
  rpcUrl?: string;
};

/** The hook's parameters for a pool, exact (as stored on chain). */
export type PoolParams = {
  capPips: number;
  priorityCapPips: number;
  kW: bigint;
  kZ: bigint;
  alpha: bigint;
  gap: number;
  sigma0: bigint;
  sigmaMin: bigint;
  sigmaMax: bigint;
  priorityFloor: bigint;
  /** v8: charge per wei of priority fee above the floor, 1e18 = 100%. (v7 priced the charge in ETH: see priorityK.) */
  priorityRate: bigint;
  priorityK?: bigint;
};

export type PoolState = {
  pool: PawtomPool;
  poolId: Hex;
  block: bigint;
  blockTime: number;
  baseFee: bigint;
  sqrtPriceX96: bigint;
  tick: number;
  liquidity: bigint;
  /** ln(raw token1 / raw token0), and the price as people read it (quote per base, e.g. USDC per WETH). */
  u: number;
  price: number;
  params: PoolParams;
  /** The measurement a swap now faces: the last active block's move (log-price; 0 = none), its age, whether it
   *  still counts (younger than `gap` seconds), and the same move in bps of the displayed price. */
  measurement: { delta: number; moveBps: number; measuredAt: number; ageSeconds: number; fresh: boolean };
  sigmaPerSecond: number;
  /** Momentum rates now (1e18 = 100%), for a swap raising the raw price (oneForZero) and lowering it (zeroForOne). */
  momentumRateWad: { up: bigint; down: bigint };
  momentumOn: boolean;
  priorityOn: boolean;
};

export type QuoteParams = {
  pool?: PawtomPool;
  tokenIn: Address;
  /** Exact input (exactIn, default) or exact output, in the token's raw units. */
  amount: bigint;
  exactIn?: boolean;
  /** The priority fee per gas the swap will be sent with. Default: 0.001 gwei, below every floor. The priority charge
   *  depends only on this, so the quote is exact for it. */
  priorityFeePerGas?: bigint;
  /** Slippage for amountOutMin / amountInMax, in bps (default 50). */
  slippageBps?: number;
};

export type ChargePart = { rateWad: bigint; bps: number; amount: bigint };

export type Quote = {
  pool: PawtomPool;
  block: bigint;
  tokenIn: Token;
  tokenOut: Token;
  exactIn: boolean;
  amountIn: bigint;
  amountOut: bigint;
  /** Bound to send with the swap: amountOutMin (exact in) or amountInMax (exact out), after slippage. */
  limit: bigint;
  zeroForOne: boolean;
  priorityFeePerGas: bigint;
  /** The token both charges are taken in: the output of an exact-input swap, the input of an exact-output swap. */
  chargedToken: Token;
  lpFee: { pips: number; bps: number };
  momentum: ChargePart & { continuesMove: boolean };
  priority: ChargePart;
  /** Charge amounts are derived from the quoted totals and the hook's rates; each can differ from settlement by 1 wei. */
  amountsExact: false;
  explanation: string[];
  warnings: string[];
};

export type UnsignedTx = { to: Address; data: Hex; value: bigint; chainId: number; description: string; maxPriorityFeePerGas?: bigint };

export type SwapExplanation = {
  txHash: Hex;
  block: bigint;
  pool: PawtomPool | null;
  zeroForOne: boolean;
  amount0: bigint;
  amount1: bigint;
  priorityFeePerGas: bigint;
  chargedToken: Token | null;
  momentum: bigint;
  priority: bigint;
  /** The measurement in force for this swap's block: the move it measured, or null if the block measured nothing. */
  measuredMoveBps: number | null;
  /** Seconds between the measured block and this swap's block (read from the hook at the swap's block), or null. */
  measurementAgeSeconds: number | null;
  /** Why a swap paid no momentum charge, in the hook's terms, when it can be read. */
  momentumNote?: string;
  direction: "with" | "against" | "none";
  explanation: string[];
};

const SIM_ACCOUNT = "0x00000000000000000000000000000000000ca5e5" as Address;

/** A load-balanced public RPC can serve "latest" from one node and a read pinned to that block from another that
 *  has not seen it yet. Retry such reads briefly instead of failing. */
async function pinned<T>(read: () => Promise<T>, tries = 8): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch (e) {
      const msg = String((e as { details?: string; message?: string })?.details ?? (e as Error)?.message ?? e);
      if (i >= tries - 1 || !/block not found|header not found|unknown block|resource not found/i.test(msg)) throw e;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
}

export class PawtomClient {
  readonly deployment: Deployment;
  readonly publicClient: PublicClient;

  constructor(o: PawtomClientOptions = {}) {
    this.deployment = o.deployment ?? UNICHAIN_SEPOLIA;
    this.publicClient =
      o.publicClient ??
      (createPublicClient({
        chain: this.deployment.chain,
        transport: http(o.rpcUrl, { batch: true, retryCount: 3 }),
        batch: { multicall: true },
      }) as PublicClient);
  }

  /** The default pool, or one by name ("USDC/WETH (v8)"), pool id or hook address. */
  pool(which?: string): PawtomPool {
    const pools = this.deployment.pools;
    if (!which) return pools[0]!;
    const w = which.toLowerCase();
    const p = pools.find(
      (x) => x.name.toLowerCase() === w || poolId(x.key).toLowerCase() === w || x.key.hooks.toLowerCase() === w,
    );
    if (!p) throw new Error(`Unknown Pawtom pool "${which}". Known: ${pools.map((x) => x.name).join(", ")}`);
    return p;
  }

  token(address: Address, pool = this.pool()): Token {
    const a = address.toLowerCase();
    if (a === pool.token0.address.toLowerCase()) return pool.token0;
    if (a === pool.token1.address.toLowerCase()) return pool.token1;
    throw new Error(`${address} is not a token of ${pool.name}`);
  }

  // ------------------------------------------------------------------------------------------------ pool state

  async getPool(pool = this.pool()): Promise<PoolState> {
    if (pool.hookVersion !== 8) throw new Error("getPool reads v8 pools; v7 is kept for history only");
    const c = this.publicClient;
    const d = this.deployment;
    const id = poolId(pool.key);
    const slots = poolStateSlots(id);
    const block = await c.getBlock({ blockTag: "latest" });
    const at = { blockNumber: block.number };
    const [slot0, liq, st, prm, rates] = await pinned(() => Promise.all([
      c.readContract({ address: d.poolManager, abi: poolManagerAbi, functionName: "extsload", args: [slots.slot0], ...at }),
      c.readContract({ address: d.poolManager, abi: poolManagerAbi, functionName: "extsload", args: [slots.liquidity], ...at }),
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "state", args: [id], ...at }),
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "params", args: [id], ...at }),
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "momentumRates", args: [pool.key], ...at }),
    ]));
    const s0 = BigInt(slot0);
    const sqrtPriceX96 = s0 & ((1n << 160n) - 1n);
    const rawTick = Number((s0 >> 160n) & 0xffffffn);
    const tick = rawTick >= 0x800000 ? rawTick - 0x1000000 : rawTick;
    const liquidity = BigInt(liq) & ((1n << 128n) - 1n);
    const [blockNumber, blockTime, prevTime, uStart, delta, sigmaPs] = st;
    const [capPips, priorityCapPips, kW, kZ, alpha, gap, sigma0, sigmaMin, sigmaMax, priorityFloor, priorityRate] = prm;
    if (Number(blockNumber) === 0) throw new Error(`${pool.name} is not initialised`);
    const u = logPriceFromSqrt(sqrtPriceX96);
    // What a swap now faces, as momentumRates() sees it: a swap in a new block measures the block that began at uStart.
    const sameBlock = BigInt(blockNumber) === block.number;
    const d0 = sameBlock ? Number(delta) / 1e18 : liquidity > 0n ? u - Number(uStart) / 1e18 : 0;
    const measuredAt = sameBlock ? Number(prevTime) : Number(blockTime);
    const age = Math.max(0, Number(block.timestamp) - measuredAt);
    return {
      pool,
      poolId: id,
      block: block.number,
      blockTime: Number(block.timestamp),
      baseFee: block.baseFeePerGas ?? 0n,
      sqrtPriceX96,
      tick,
      liquidity,
      u,
      price: displayPrice(u, pool),
      params: {
        capPips: Number(capPips),
        priorityCapPips: Number(priorityCapPips),
        kW,
        kZ,
        alpha,
        gap: Number(gap),
        sigma0,
        sigmaMin,
        sigmaMax,
        priorityFloor,
        priorityRate,
      },
      measurement: { delta: d0, moveBps: displayMoveBps(d0, pool), measuredAt, ageSeconds: age, fresh: d0 !== 0 && age <= Number(gap) },
      sigmaPerSecond: Number(sigmaPs) / 1e18,
      momentumRateWad: { up: rates[0], down: rates[1] },
      momentumOn: Number(capPips) > 0,
      priorityOn: priorityRate > 0n,
    };
  }

  /** The priority charge rate (1e18 = 100%) a swap in `pool` pays at a priority fee per gas. Exact (hook view). */
  async priorityRate(priorityFeePerGas: bigint, pool = this.pool()): Promise<bigint> {
    return this.publicClient.readContract({
      address: pool.key.hooks,
      abi: hookAbi,
      functionName: "priorityRateFor",
      args: [pool.key, priorityFeePerGas],
    });
  }

  // ------------------------------------------------------------------------------------------------ quotes

  /**
   * An exact quote through the canonical V4Quoter, simulated at the priority fee the swap will be sent with, so it
   * includes both charges as settlement will (in the same block). Plus the breakdown: LP fee, momentum charge and
   * priority charge, with plain-language reasons.
   */
  async quote(q: QuoteParams): Promise<Quote> {
    const pool = q.pool ?? this.pool();
    const c = this.publicClient;
    const tokenIn = this.token(q.tokenIn, pool);
    const zeroForOne = tokenIn.address.toLowerCase() === pool.key.currency0.toLowerCase();
    const tokenOut = zeroForOne ? pool.token1 : pool.token0;
    const exactIn = q.exactIn ?? true;
    const tip = q.priorityFeePerGas ?? SAFE_PRIORITY_FEE;
    const slip = BigInt(Math.round((q.slippageBps ?? 50) * 100)); // in 1e-6
    if (q.amount <= 0n) throw new Error("amount must be positive");

    const block = await c.getBlock({ blockTag: "latest" });
    const baseFee = block.baseFeePerGas ?? 0n;
    const at = { blockNumber: block.number };
    const [sim, rates, pRate] = await pinned(() => Promise.all([
      c.simulateContract({
        address: this.deployment.quoter,
        abi: quoterAbi,
        functionName: exactIn ? "quoteExactInputSingle" : "quoteExactOutputSingle",
        args: [{ poolKey: pool.key, zeroForOne, exactAmount: q.amount, hookData: "0x" }],
        account: SIM_ACCOUNT,
        // The hook reads tx.gasprice - block.basefee: simulate at the gas price the swap will pay.
        maxFeePerGas: baseFee * 2n + tip,
        maxPriorityFeePerGas: tip,
        stateOverride: [{ address: SIM_ACCOUNT, balance: 10n ** 24n }],
        ...at,
      }),
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "momentumRates", args: [pool.key], ...at }),
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "priorityRateFor", args: [pool.key, tip], ...at }),
    ]));
    const other = (sim.result as readonly [bigint, bigint])[0];
    const amountIn = exactIn ? q.amount : other;
    const amountOut = exactIn ? other : q.amount;
    const mRate = zeroForOne ? rates[1] : rates[0];
    const total = mRate + pRate;
    // The charges are on the unspecified amount: gross output (exact in) or input before charges (exact out).
    const charged = exactIn ? amountOut : amountIn;
    const gross = exactIn ? (charged * WAD) / (WAD - total) : (charged * WAD) / (WAD + total);
    const momentum = chargeOf(gross, mRate);
    const priority = chargeOf(gross, pRate);
    const limit = exactIn ? (amountOut * (1_000_000n - slip)) / 1_000_000n : (amountIn * (1_000_000n + slip) + 999_999n) / 1_000_000n;
    const chargedToken = exactIn ? tokenOut : tokenIn;
    const lpBps = pool.key.fee / 100;
    const fmt = (x: bigint) => `${formatAmount(x, chargedToken.decimals, 8)} ${chargedToken.symbol}`;

    const explanation: string[] = [`LP fee: ${lpBps} bps, paid by every swap.`];
    explanation.push(
      mRate > 0n
        ? `Momentum charge: ${rateBps(mRate).toFixed(2)} bps (${fmt(momentum)}). This swap keeps pushing the price the way the last block moved it.`
        : "No momentum charge: this swap goes against the last measured move, or the last block was quiet, or its measurement is over a minute old.",
    );
    explanation.push(
      pRate > 0n
        ? `Priority charge: ${rateBps(pRate).toFixed(2)} bps (${fmt(priority)}), because the swap bids ${formatAmount(tip, 9)} gwei of priority fee, above the pool's floor.`
        : `No priority charge at a ${formatAmount(tip, 9)} gwei priority fee.`,
    );
    const warnings: string[] = [];
    if (pRate > 0n) warnings.push("Send at or below the pool's priority floor (0.1 gwei by default) to avoid the priority charge.");
    if (!this.deployment.priorityOrdered && pRate > 0n)
      warnings.push("This chain does not order transactions by priority fee, so the priority charge is not a signal of informed flow here.");
    warnings.push("A swap that lands in a later block faces that block's measurement: the momentum charge can differ by up to the cap.");

    return {
      pool,
      block: block.number,
      tokenIn,
      tokenOut,
      exactIn,
      amountIn,
      amountOut,
      limit,
      zeroForOne,
      priorityFeePerGas: tip,
      chargedToken,
      lpFee: { pips: pool.key.fee, bps: lpBps },
      momentum: { rateWad: mRate, bps: rateBps(mRate), amount: momentum, continuesMove: mRate > 0n },
      priority: { rateWad: pRate, bps: rateBps(pRate), amount: priority },
      amountsExact: false,
      explanation,
      warnings,
    };
  }

  // ------------------------------------------------------------------------------------------------ transactions

  /**
   * Unsigned transactions for a swap: an ERC-20 approval of the router if `owner`'s allowance is short, then the swap,
   * bounded by the quote's slippage limit and sent with the quoted priority fee. Nothing is signed or sent here.
   */
  async buildSwap(o: QuoteParams & { recipient: Address; owner?: Address; deadlineSeconds?: number }): Promise<{ quote: Quote; transactions: UnsignedTx[] }> {
    const quote = await this.quote(o);
    const d = this.deployment;
    const pool = quote.pool;
    const spend = quote.exactIn ? quote.amountIn : quote.limit;
    const txs: UnsignedTx[] = [];
    if (o.owner) {
      const allowance = await this.publicClient.readContract({
        address: quote.tokenIn.address,
        abi: erc20Abi,
        functionName: "allowance",
        args: [o.owner, d.router],
      });
      if (allowance < spend) {
        txs.push({
          to: quote.tokenIn.address,
          data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [d.router, spend] }),
          value: 0n,
          chainId: d.chain.id,
          description: `Approve the router to spend ${formatAmount(spend, quote.tokenIn.decimals)} ${quote.tokenIn.symbol}`,
        });
      }
    }
    const deadline = BigInt(Math.floor(Date.now() / 1000) + (o.deadlineSeconds ?? 300));
    const data = quote.exactIn
      ? encodeFunctionData({
          abi: routerAbi,
          functionName: "swapExactTokensForTokens",
          args: [quote.amountIn, quote.limit, quote.zeroForOne, pool.key, "0x", o.recipient, deadline],
        })
      : encodeFunctionData({
          abi: routerAbi,
          functionName: "swapTokensForExactTokens",
          args: [quote.amountOut, quote.limit, quote.zeroForOne, pool.key, "0x", o.recipient, deadline],
        });
    const native = pool.key.currency0 === "0x0000000000000000000000000000000000000000" && quote.zeroForOne;
    txs.push({
      to: d.router,
      data,
      value: native ? spend : 0n,
      chainId: d.chain.id,
      maxPriorityFeePerGas: quote.priorityFeePerGas,
      description: quote.exactIn
        ? `Swap ${formatAmount(quote.amountIn, quote.tokenIn.decimals)} ${quote.tokenIn.symbol} for at least ${formatAmount(quote.limit, quote.tokenOut.decimals)} ${quote.tokenOut.symbol}`
        : `Swap at most ${formatAmount(quote.limit, quote.tokenIn.decimals)} ${quote.tokenIn.symbol} for ${formatAmount(quote.amountOut, quote.tokenOut.decimals)} ${quote.tokenOut.symbol}`,
    });
    return { quote, transactions: txs };
  }

  // ------------------------------------------------------------------------------------------------ explain

  /** What each Pawtom swap in a transaction paid, and why: its charges, the measurement it faced and its tip. */
  async explainTx(hash: Hex): Promise<SwapExplanation[]> {
    const c = this.publicClient;
    const [rc, tx] = await Promise.all([c.getTransactionReceipt({ hash }), c.getTransaction({ hash })]);
    const block = await pinned(() => c.getBlock({ blockNumber: rc.blockNumber }));
    const gasPrice = rc.effectiveGasPrice ?? tx.gasPrice ?? 0n;
    const tip = priorityBid(gasPrice, block.baseFeePerGas ?? 0n);
    const hooks = new Set(this.deployment.pools.map((p) => p.key.hooks.toLowerCase()));
    const byId = new Map(this.deployment.pools.map((p) => [poolId(p.key).toLowerCase(), p]));
    const out: SwapExplanation[] = [];
    let last: SwapExplanation | null = null;
    for (const l of rc.logs as Log[]) {
      const addr = l.address.toLowerCase();
      if (addr === this.deployment.poolManager.toLowerCase()) {
        let ev;
        try {
          ev = decodeEventLog({ abi: poolManagerAbi, data: l.data, topics: l.topics });
        } catch {
          continue;
        }
        if (ev.eventName !== "Swap") continue;
        const pool = byId.get((ev.args.id as Hex).toLowerCase()) ?? null;
        if (!pool) continue;
        last = {
          txHash: hash,
          block: rc.blockNumber,
          pool,
          // the swapper's deltas: negative = paid; paying currency0 moves the price down (zeroForOne)
          zeroForOne: ev.args.amount0 < 0n,
          amount0: ev.args.amount0,
          amount1: ev.args.amount1,
          priorityFeePerGas: tip,
          chargedToken: null,
          momentum: 0n,
          priority: 0n,
          measuredMoveBps: null,
          measurementAgeSeconds: null,
          direction: "none",
          explanation: [],
        };
        out.push(last);
      } else if (hooks.has(addr) && last) {
        let ev;
        try {
          ev = decodeEventLog({ abi: hookAbi, data: l.data, topics: l.topics });
        } catch {
          continue;
        }
        if (ev.eventName === "Charged") {
          const a = ev.args as { inCurrency0: boolean; momentum: bigint; priority: bigint };
          last.chargedToken = a.inCurrency0 ? last.pool!.token0 : last.pool!.token1;
          last.momentum = a.momentum;
          last.priority = a.priority;
        }
      }
    }
    for (const s of out) {
      const pool = s.pool!;
      // The measurement in force: the Measured event of this pool in this block (made by the block's first swap).
      const measured = await c.getLogs({
        address: pool.key.hooks,
        event: hookAbi.find((x) => x.type === "event" && x.name === "Measured") as never,
        args: { id: poolId(pool.key) } as never,
        fromBlock: rc.blockNumber,
        toBlock: rc.blockNumber,
      });
      const m = measured[0] as unknown as { args: { delta: bigint } } | undefined;
      const delta = m ? Number(m.args.delta) / 1e18 : 0;
      s.measuredMoveBps = m ? displayMoveBps(delta, pool) : null;
      s.direction = !m || delta === 0 ? "none" : (s.zeroForOne ? delta < 0 : delta > 0) ? "with" : "against";
      const t = s.chargedToken;
      const fmt = (x: bigint) => (t ? `${formatAmount(x, t.decimals, 8)} ${t.symbol}` : x.toString());
      s.explanation.push(
        s.measuredMoveBps === null
          ? "Its block measured nothing (no swap had moved the price with liquidity in range), so no momentum charge applied."
          : `Its block measured the previous block's move: ${s.measuredMoveBps >= 0 ? "+" : ""}${s.measuredMoveBps.toFixed(3)} bps. The swap went ${s.direction === "with" ? "the same way, continuing it" : "against it"}.`,
      );
      if (m) {
        // The hook's own reasons, read at the end of the swap's block: state() holds this block's time and the start of
        // the block it measured (prevTime); params() the cap, how long a measurement counts (gap) and the dead zone.
        const at = { blockNumber: rc.blockNumber };
        const read = await pinned(() =>
          Promise.all([
            c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "state", args: [poolId(pool.key)], ...at }),
            c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "params", args: [poolId(pool.key)], ...at }),
          ]),
        ).catch(() => null); // a node without this block's state: fall back to the plain wording
        if (read) {
          const [[, blockTime, prevTime], prm] = read;
          s.measurementAgeSeconds = Number(blockTime) - Number(prevTime);
          s.momentumNote = noMomentumReason(s, prm, Number(pool.key.fee), delta);
        }
      }
      s.explanation.push(s.momentum > 0n ? `Momentum charge: ${fmt(s.momentum)}.` : `No momentum charge${s.momentumNote ? `: ${s.momentumNote}` : ""}.`);
      s.explanation.push(
        s.priority > 0n
          ? `Priority charge: ${fmt(s.priority)}, for a ${formatAmount(tip, 9)} gwei priority fee.`
          : `No priority charge (priority fee ${formatAmount(tip, 9)} gwei).`,
      );
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------------ history

  /** Recent swaps of a pool from the chain, newest first, with each swap's charges. Reads `blocks` back (default
   *  3,000, about 50 minutes on Unichain) in 1,000-block pages, the public RPC's limit. */
  async recentSwaps(o: { pool?: PawtomPool; blocks?: number; limit?: number } = {}) {
    const pool = o.pool ?? this.pool();
    const c = this.publicClient;
    const head = await c.getBlockNumber();
    const from = head - BigInt(o.blocks ?? 3000);
    const id = poolId(pool.key);
    const swapEv = poolManagerAbi.find((x) => x.type === "event" && x.name === "Swap") as never;
    const chargedEv = hookAbi.find((x) => x.type === "event" && x.name === "Charged") as never;
    const logs: { swaps: Log[]; charges: Log[] } = { swaps: [], charges: [] };
    for (let a = from; a <= head; a += 1000n) {
      const b = a + 999n > head ? head : a + 999n;
      const [s, ch] = await Promise.all([
        c.getLogs({ address: this.deployment.poolManager, event: swapEv, args: { id } as never, fromBlock: a, toBlock: b }),
        c.getLogs({ address: pool.key.hooks, event: chargedEv, args: { id } as never, fromBlock: a, toBlock: b }),
      ]);
      logs.swaps.push(...(s as Log[]));
      logs.charges.push(...(ch as Log[]));
    }
    const charges = new Map<string, { momentum: bigint; priority: bigint; inCurrency0: boolean }>();
    for (const l of logs.charges as unknown as { transactionHash: Hex; args: { momentum: bigint; priority: bigint; inCurrency0: boolean } }[]) {
      charges.set(l.transactionHash, l.args);
    }
    const rows = (logs.swaps as unknown as { transactionHash: Hex; blockNumber: bigint; logIndex: number; args: { amount0: bigint; amount1: bigint; sqrtPriceX96: bigint } }[])
      .map((l) => {
        const ch = charges.get(l.transactionHash);
        return {
          txHash: l.transactionHash,
          block: l.blockNumber,
          amount0: l.args.amount0,
          amount1: l.args.amount1,
          price: displayPrice(logPriceFromSqrt(l.args.sqrtPriceX96), pool),
          momentum: ch?.momentum ?? 0n,
          priority: ch?.priority ?? 0n,
          chargedToken: ch ? (ch.inCurrency0 ? pool.token0 : pool.token1) : null,
        };
      })
      .sort((x, y) => (x.block === y.block ? 0 : x.block > y.block ? -1 : 1));
    return rows.slice(0, o.limit ?? rows.length);
  }

  // ------------------------------------------------------------------------------------------------ liquidity

  /** A position: its pool, range, liquidity, whether it is in range now and what it holds. */
  async position(tokenId: bigint) {
    const c = this.publicClient;
    const d = this.deployment;
    const [[key, info], liquidity, owner] = await Promise.all([
      c.readContract({ address: d.positionManager, abi: positionManagerAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] }),
      c.readContract({ address: d.positionManager, abi: positionManagerAbi, functionName: "getPositionLiquidity", args: [tokenId] }),
      c.readContract({ address: d.positionManager, abi: positionManagerAbi, functionName: "ownerOf", args: [tokenId] }),
    ]);
    const pool = this.deployment.pools.find((p) => poolId(p.key) === poolId(key as never)) ?? null;
    const { tickLower, tickUpper } = decodePositionInfo(info);
    let inRange: boolean | null = null;
    let holds: { amount0: bigint; amount1: bigint } | null = null;
    if (pool && pool.hookVersion === 8) {
      const st = await this.getPool(pool);
      inRange = st.tick >= tickLower && st.tick < tickUpper;
      const a = amountsForLiquidity(Number(st.sqrtPriceX96) / 2 ** 96, tickLower, tickUpper, Number(liquidity));
      holds = { amount0: BigInt(Math.floor(a.amount0)), amount1: BigInt(Math.floor(a.amount1)) };
    }
    return { tokenId, owner, pool, poolKey: key, tickLower, tickUpper, liquidity, inRange, holds };
  }

  /**
   * Unsigned transactions to open a position: Permit2 approvals for both tokens, then the mint. Give a tick range, or
   * a range in percent around the current price (default +-5%). Amounts are the most you are willing to deposit; the
   * liquidity is the largest both amounts allow, minus slippage, and the unused rest is swept back.
   */
  async buildAddLiquidity(o: {
    pool?: PawtomPool;
    owner: Address;
    amount0Max: bigint;
    amount1Max: bigint;
    tickLower?: number;
    tickUpper?: number;
    rangePct?: number;
    slippageBps?: number;
  }): Promise<{ liquidity: bigint; tickLower: number; tickUpper: number; transactions: UnsignedTx[] }> {
    const pool = o.pool ?? this.pool();
    const st = await this.getPool(pool);
    const sp = pool.key.tickSpacing;
    const width = Math.log(1 + (o.rangePct ?? 5) / 100) / Math.log(1.0001);
    const tickLower = o.tickLower ?? alignTick(st.tick - width, sp, "down");
    const tickUpper = o.tickUpper ?? alignTick(st.tick + width, sp, "up");
    if (tickLower >= tickUpper) throw new Error("tickLower must be below tickUpper");
    if (tickLower % sp !== 0 || tickUpper % sp !== 0) throw new Error(`ticks must be multiples of the pool's spacing (${sp})`);
    const L = liquidityForAmounts(Number(st.sqrtPriceX96) / 2 ** 96, tickLower, tickUpper, Number(o.amount0Max), Number(o.amount1Max));
    const slip = 1 - (o.slippageBps ?? 50) / 10_000;
    const liquidity = BigInt(Math.floor(L * slip));
    if (liquidity <= 0n) throw new Error("these amounts give no liquidity in that range");
    const d = this.deployment;
    return {
      liquidity,
      tickLower,
      tickUpper,
      transactions: [
        ...permit2Approvals(d, pool.token0.address, o.amount0Max, pool.token0.symbol),
        ...permit2Approvals(d, pool.token1.address, o.amount1Max, pool.token1.symbol),
        mintTx(d, { key: pool.key, tickLower, tickUpper, liquidity, amount0Max: o.amount0Max, amount1Max: o.amount1Max, owner: o.owner }),
      ],
    };
  }

  /** Unsigned transaction to remove `percent` (1-100) of a position's liquidity and collect its fees. 100 closes it. */
  async buildRemoveLiquidity(o: { tokenId: bigint; owner: Address; percent?: number; slippageBps?: number }): Promise<UnsignedTx> {
    const p = await this.position(o.tokenId);
    if (!p.pool) throw new Error(`position ${o.tokenId} is not in a known Pawtom pool`);
    const pct = o.percent ?? 100;
    if (!(pct > 0 && pct <= 100)) throw new Error("percent must be in (0, 100]");
    const slip = 1 - (o.slippageBps ?? 50) / 10_000;
    const min = (x: bigint | undefined) => BigInt(Math.floor(Number(x ?? 0n) * (pct / 100) * slip));
    const d = this.deployment;
    if (pct === 100) {
      return burnTx(d, { key: p.pool.key, tokenId: o.tokenId, amount0Min: min(p.holds?.amount0), amount1Min: min(p.holds?.amount1), owner: o.owner });
    }
    const liquidity = (p.liquidity * BigInt(Math.round(pct * 100))) / 10_000n;
    return decreaseTx(d, { key: p.pool.key, tokenId: o.tokenId, liquidity, amount0Min: min(p.holds?.amount0), amount1Min: min(p.holds?.amount1), owner: o.owner });
  }

  /** Unsigned transaction to collect a position's fees, including Pawtom's donated charges, without removing liquidity. */
  async buildCollectFees(o: { tokenId: bigint; owner: Address }): Promise<UnsignedTx> {
    const p = await this.position(o.tokenId);
    if (!p.pool) throw new Error(`position ${o.tokenId} is not in a known Pawtom pool`);
    return decreaseTx(this.deployment, { key: p.pool.key, tokenId: o.tokenId, liquidity: 0n, amount0Min: 0n, amount1Min: 0n, owner: o.owner });
  }
}

/** Unlimited approval, for callers that want it explicitly (the SDK itself approves exact amounts). */

const ago = (sec: number) =>
  sec < 120 ? `${sec} s` : sec < 7200 ? `${Math.round(sec / 60)} min` : sec < 172800 ? `${(sec / 3600).toFixed(1)} h` : `${(sec / 86400).toFixed(1)} days`;

/** The hook's reason a swap paid no momentum charge (PawtomHook._momentumCharge and _kernelRate, in that order). */
function noMomentumReason(
  s: { direction: string; momentum: bigint; measurementAgeSeconds: number | null },
  prm: readonly [number, number, bigint, bigint, bigint, number, ...unknown[]],
  feePips: number,
  delta: number,
): string | undefined {
  if (s.momentum > 0n) return undefined;
  const [capPips, , , kZ, , gap] = prm;
  if (Number(capPips) === 0) return "the momentum charge is off for this pool";
  if (s.direction !== "with") return undefined;
  if (s.measurementAgeSeconds !== null && s.measurementAgeSeconds > Number(gap))
    return `the measured move was ${ago(s.measurementAgeSeconds)} old, and a move counts for ${Number(gap)} s`;
  const zBps = ((Number(kZ) / 1e18) * feePips) / 100; // z = kZ * fee, in bps of log price
  if (Math.abs(delta) * 1e4 <= zBps) return `the move was inside the ${zBps.toFixed(2)} bps dead zone`;
  return "the move was just past the dead zone, where the charge rounds to zero";
}

export const UNLIMITED = maxUint256;
export { BPS };
