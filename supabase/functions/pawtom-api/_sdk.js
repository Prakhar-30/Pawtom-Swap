// Generated from packages/sdk by `npm run bundle:edge`. Do not edit.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/client.ts
import {
  createPublicClient,
  decodeEventLog,
  encodeFunctionData as encodeFunctionData2,
  http,
  maxUint256
} from "viem";

// src/abis.ts
var abis_exports = {};
__export(abis_exports, {
  erc20Abi: () => erc20Abi,
  hookAbi: () => hookAbi,
  hookV7Abi: () => hookV7Abi,
  permit2Abi: () => permit2Abi,
  poolManagerAbi: () => poolManagerAbi,
  positionManagerAbi: () => positionManagerAbi,
  quoterAbi: () => quoterAbi,
  routerAbi: () => routerAbi
});
import { parseAbi } from "viem";
var KEY = "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)";
var hookAbi = parseAbi([
  "function state(bytes32 id) view returns (uint32 blockNumber, uint32 blockTime, uint32 prevTime, int80 uStart, int64 delta, uint256 sigmaPerSecond)",
  "function params(bytes32 id) view returns (uint24 capPips, uint24 priorityCapPips, uint64 kW, uint64 kZ, uint64 alpha, uint32 gap, uint64 sigma0, uint64 sigmaMin, uint64 sigmaMax, uint64 priorityFloor, uint64 priorityRate)",
  `function momentumRates(${KEY} key) view returns (uint256 upRate, uint256 downRate)`,
  `function priorityRateFor(${KEY} key, uint256 priorityFeePerGas) view returns (uint256)`,
  "function accrued(bytes32 id) view returns (uint128 amount0, uint128 amount1)",
  "event Measured(bytes32 indexed id, int256 delta, uint256 sigmaPerSecond)",
  "event Charged(bytes32 indexed id, bool inCurrency0, uint256 momentum, uint256 priority)",
  "event ChargeHeld(bytes32 indexed id, uint256 amount0, uint256 amount1)",
  "event Donated(bytes32 indexed id, uint256 amount0, uint256 amount1)"
]);
var hookV7Abi = parseAbi([
  "function params(bytes32 id) view returns (uint24 capPips, uint24 priorityCapPips, uint64 kW, uint64 kZ, uint64 alpha, uint32 gap, uint64 sigma0, uint64 sigmaMin, uint64 sigmaMax, uint64 priorityFloor, uint64 priorityK, uint8 ethCurrency)"
]);
var poolManagerAbi = parseAbi([
  "function extsload(bytes32 slot) view returns (bytes32)",
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
  "event Donate(bytes32 indexed id, address indexed sender, uint256 amount0, uint256 amount1)"
]);
var quoterAbi = parseAbi([
  `function quoteExactInputSingle((${KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)`,
  `function quoteExactOutputSingle((${KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountIn, uint256 gasEstimate)`
]);
var routerAbi = parseAbi([
  `function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, bool zeroForOne, ${KEY} poolKey, bytes hookData, address receiver, uint256 deadline) payable returns (int256)`,
  `function swapTokensForExactTokens(uint256 amountOut, uint256 amountInMax, bool zeroForOne, ${KEY} poolKey, bytes hookData, address receiver, uint256 deadline) payable returns (int256)`
]);
var erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)"
]);
var positionManagerAbi = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
  `function getPoolAndPositionInfo(uint256 tokenId) view returns (${KEY} poolKey, uint256 info)`,
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128 liquidity)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function nextTokenId() view returns (uint256)"
]);
var permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)"
]);

// src/liquidity.ts
import { encodeAbiParameters, encodeFunctionData, encodePacked } from "viem";
var A = {
  INCREASE_LIQUIDITY: 0,
  DECREASE_LIQUIDITY: 1,
  MINT_POSITION: 2,
  BURN_POSITION: 3,
  SETTLE_PAIR: 13,
  TAKE_PAIR: 17,
  SWEEP: 20
};
var KEY2 = {
  type: "tuple",
  components: [
    { name: "currency0", type: "address" },
    { name: "currency1", type: "address" },
    { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" },
    { name: "hooks", type: "address" }
  ]
};
var MIN_TICK = -887272;
var MAX_TICK = 887272;
var sqrtAtTick = (tick) => Math.pow(1.0001, tick / 2);
function alignTick(tick, spacing, mode = "down") {
  const t = mode === "down" ? Math.floor(tick / spacing) * spacing : Math.ceil(tick / spacing) * spacing;
  return Math.min(Math.floor(MAX_TICK / spacing) * spacing, Math.max(Math.ceil(MIN_TICK / spacing) * spacing, t));
}
function liquidityForAmounts(sqrtP, lower, upper, amount0, amount1) {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sqrtP <= sa) return amount0 * sa * sb / (sb - sa);
  if (sqrtP >= sb) return amount1 / (sb - sa);
  return Math.min(amount0 * sqrtP * sb / (sb - sqrtP), amount1 / (sqrtP - sa));
}
function amountsForLiquidity(sqrtP, lower, upper, L) {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sqrtP <= sa) return { amount0: L * (sb - sa) / (sa * sb), amount1: 0 };
  if (sqrtP >= sb) return { amount0: 0, amount1: L * (sb - sa) };
  return { amount0: L * (sb - sqrtP) / (sqrtP * sb), amount1: L * (sqrtP - sa) };
}
var enc = {
  mint: (key, lower, upper, liquidity, a0Max, a1Max, owner) => encodeAbiParameters(
    [KEY2, { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" }],
    [key, lower, upper, liquidity, a0Max, a1Max, owner, "0x"]
  ),
  modify: (tokenId, liquidity, a0, a1) => encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, liquidity, a0, a1, "0x"]),
  pair: (key) => encodeAbiParameters([{ type: "address" }, { type: "address" }], [key.currency0, key.currency1]),
  take: (key, to) => encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [key.currency0, key.currency1, to]),
  sweep: (currency, to) => encodeAbiParameters([{ type: "address" }, { type: "address" }], [currency, to]),
  burn: (tokenId, a0Min, a1Min) => encodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, a0Min, a1Min, "0x"])
};
var unlock = (actions, p) => encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(actions.map(() => "uint8"), actions), p]);
var modify = (unlockData, deadline) => encodeFunctionData({ abi: positionManagerAbi, functionName: "modifyLiquidities", args: [unlockData, deadline] });
var deadlineIn = (seconds = 600) => BigInt(Math.floor(Date.now() / 1e3) + seconds);
function permit2Approvals(d, token, amount, symbol = "token") {
  const expiration = Math.floor(Date.now() / 1e3) + 30 * 86400;
  return [
    {
      to: token,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [d.permit2, amount] }),
      value: 0n,
      chainId: d.chain.id,
      description: `Approve Permit2 to move ${symbol}`
    },
    {
      to: d.permit2,
      data: encodeFunctionData({ abi: permit2Abi, functionName: "approve", args: [token, d.positionManager, amount, expiration] }),
      value: 0n,
      chainId: d.chain.id,
      description: `Let the PositionManager use ${symbol} through Permit2 for 30 days`
    }
  ];
}
function mintTx(d, o) {
  const { key } = o;
  return {
    to: d.positionManager,
    data: modify(
      unlock(
        [A.MINT_POSITION, A.SETTLE_PAIR, A.SWEEP, A.SWEEP],
        [enc.mint(key, o.tickLower, o.tickUpper, o.liquidity, o.amount0Max, o.amount1Max, o.owner), enc.pair(key), enc.sweep(key.currency0, o.owner), enc.sweep(key.currency1, o.owner)]
      ),
      o.deadline ?? deadlineIn()
    ),
    value: 0n,
    chainId: d.chain.id,
    description: `Mint a position on ticks ${o.tickLower} to ${o.tickUpper} with liquidity ${o.liquidity}`
  };
}
function increaseTx(d, o) {
  const { key } = o;
  return {
    to: d.positionManager,
    data: modify(
      unlock(
        [A.INCREASE_LIQUIDITY, A.SETTLE_PAIR, A.SWEEP, A.SWEEP],
        [enc.modify(o.tokenId, o.liquidity, o.amount0Max, o.amount1Max), enc.pair(key), enc.sweep(key.currency0, o.owner), enc.sweep(key.currency1, o.owner)]
      ),
      o.deadline ?? deadlineIn()
    ),
    value: 0n,
    chainId: d.chain.id,
    description: `Add liquidity ${o.liquidity} to position ${o.tokenId}`
  };
}
function decreaseTx(d, o) {
  return {
    to: d.positionManager,
    data: modify(unlock([A.DECREASE_LIQUIDITY, A.TAKE_PAIR], [enc.modify(o.tokenId, o.liquidity, o.amount0Min, o.amount1Min), enc.take(o.key, o.owner)]), o.deadline ?? deadlineIn()),
    value: 0n,
    chainId: d.chain.id,
    description: o.liquidity === 0n ? `Collect fees of position ${o.tokenId}` : `Remove liquidity ${o.liquidity} from position ${o.tokenId}`
  };
}
function burnTx(d, o) {
  return {
    to: d.positionManager,
    data: modify(unlock([A.BURN_POSITION, A.TAKE_PAIR], [enc.burn(o.tokenId, o.amount0Min, o.amount1Min), enc.take(o.key, o.owner)]), o.deadline ?? deadlineIn()),
    value: 0n,
    chainId: d.chain.id,
    description: `Close position ${o.tokenId} and withdraw everything`
  };
}
function decodePositionInfo(info) {
  const s24 = (v) => {
    const n = Number(v & 0xffffffn);
    return n >= 8388608 ? n - 16777216 : n;
  };
  return { tickLower: s24(info >> 8n), tickUpper: s24(info >> 32n) };
}

// src/deployments.ts
import { defineChain } from "viem";
var unichainSepolia = defineChain({
  id: 1301,
  name: "Unichain Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://sepolia.unichain.org"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://unichain-sepolia.blockscout.com" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  testnet: true
});
var USDC = { address: "0x577CC3ab9650832658029E3C9dd051A035f8eD23", symbol: "USDC", decimals: 6, name: "Test USDC" };
var WETH = { address: "0x6e28800a4f656E30C03B3d26cF097C624a3932B1", symbol: "WETH", decimals: 18, name: "Test WETH" };
var HOOKS = {
  v8: "0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4",
  v7: "0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4"
};
var UNICHAIN_SEPOLIA = {
  chain: unichainSepolia,
  priorityOrdered: true,
  poolManager: "0x00B036B58a818B1BC34d502D3fE730Db729e62AC",
  quoter: "0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472",
  router: "0x9cD2b0a732dd5e023a5539921e0FD1c30E198Dba",
  positionManager: "0xf969Aee60879C54bAAed9F3eD26147Db216Fd664",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  explorer: "https://unichain-sepolia.blockscout.com",
  pools: [
    {
      name: "USDC/WETH (v8)",
      key: { currency0: USDC.address, currency1: WETH.address, fee: 450, tickSpacing: 20, hooks: HOOKS.v8 },
      token0: USDC,
      token1: WETH,
      base: WETH,
      quote: USDC,
      hookVersion: 8
    },
    {
      name: "USDC/WETH (v7)",
      key: { currency0: USDC.address, currency1: WETH.address, fee: 450, tickSpacing: 10, hooks: HOOKS.v7 },
      token0: USDC,
      token1: WETH,
      base: WETH,
      quote: USDC,
      hookVersion: 7
    }
  ]
};
var TOKENS = { USDC, WETH };
var SAFE_PRIORITY_FEE = 1000000n;

// src/math.ts
import { encodeAbiParameters as encodeAbiParameters2, keccak256 } from "viem";
var WAD = 10n ** 18n;
var PIPS = 1000000n;
var BPS = 1e-4;
function poolId(key) {
  return keccak256(
    encodeAbiParameters2(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]
    )
  );
}
function poolStateSlots(id) {
  const base = BigInt(keccak256(encodeAbiParameters2([{ type: "bytes32" }, { type: "uint256" }], [id, 6n])));
  const hex = (n) => `0x${n.toString(16).padStart(64, "0")}`;
  return { slot0: hex(base), liquidity: hex(base + 3n) };
}
function kernel(x, w) {
  if (x <= 0) return 0;
  if (w <= 0) return 1;
  return 1 - Math.exp(-(x * x) / (2 * w * w));
}
function momentumRate(delta, w, z, cap) {
  return cap * kernel(Math.abs(delta) - z, w);
}
function priorityRateWad(bid, p) {
  if (p.priorityRate === 0n || bid <= p.priorityFloor) return 0n;
  const over = bid - p.priorityFloor;
  const cap = p.priorityCapPips * (WAD / PIPS);
  return over >= cap / p.priorityRate ? cap : over * p.priorityRate;
}
function chargeOf(amount, rateWad) {
  if (rateWad === 0n || amount === 0n) return 0n;
  return (amount * rateWad + WAD - 1n) / WAD;
}
function priorityBid(gasPrice, baseFee) {
  return gasPrice > baseFee ? gasPrice - baseFee : 0n;
}
var Q96 = 2 ** 96;
function logPriceFromSqrt(sqrtPriceX96) {
  return 2 * Math.log(Number(sqrtPriceX96) / Q96);
}
function displayPrice(u, pool) {
  const t1PerT0 = Math.exp(u) * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return pool.base.address.toLowerCase() === pool.token1.address.toLowerCase() ? 1 / t1PerT0 : t1PerT0;
}
function displayMoveBps(delta, pool) {
  const sign = pool.base.address.toLowerCase() === pool.token1.address.toLowerCase() ? -1 : 1;
  return sign * delta / BPS;
}
function parseAmount(text, decimals) {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [i = "", f = ""] = t.split(".");
  if (f.length > decimals) return null;
  return BigInt(i || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}
function formatAmount(raw, decimals, maxFrac = decimals) {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const i = v / base;
  const f = (v % base).toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  return `${neg ? "-" : ""}${i.toString()}${f ? "." + f : ""}`;
}
var rateBps = (rateWad) => Number(rateWad) / 1e14;

// src/client.ts
var SIM_ACCOUNT = "0x00000000000000000000000000000000000ca5e5";
async function pinned(read, tries = 8) {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch (e) {
      const msg = String(e?.details ?? e?.message ?? e);
      if (i >= tries - 1 || !/block not found|header not found|unknown block|resource not found/i.test(msg)) throw e;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
}
var PawtomClient = class {
  deployment;
  publicClient;
  constructor(o = {}) {
    this.deployment = o.deployment ?? UNICHAIN_SEPOLIA;
    this.publicClient = o.publicClient ?? createPublicClient({
      chain: this.deployment.chain,
      transport: http(o.rpcUrl, { batch: true, retryCount: 3 }),
      batch: { multicall: true }
    });
  }
  /** The default pool, or one by name ("USDC/WETH (v8)"), pool id or hook address. */
  pool(which) {
    const pools = this.deployment.pools;
    if (!which) return pools[0];
    const w = which.toLowerCase();
    const p = pools.find(
      (x) => x.name.toLowerCase() === w || poolId(x.key).toLowerCase() === w || x.key.hooks.toLowerCase() === w
    );
    if (!p) throw new Error(`Unknown Pawtom pool "${which}". Known: ${pools.map((x) => x.name).join(", ")}`);
    return p;
  }
  token(address, pool = this.pool()) {
    const a = address.toLowerCase();
    if (a === pool.token0.address.toLowerCase()) return pool.token0;
    if (a === pool.token1.address.toLowerCase()) return pool.token1;
    throw new Error(`${address} is not a token of ${pool.name}`);
  }
  // ------------------------------------------------------------------------------------------------ pool state
  async getPool(pool = this.pool()) {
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
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "momentumRates", args: [pool.key], ...at })
    ]));
    const s0 = BigInt(slot0);
    const sqrtPriceX96 = s0 & (1n << 160n) - 1n;
    const rawTick = Number(s0 >> 160n & 0xffffffn);
    const tick = rawTick >= 8388608 ? rawTick - 16777216 : rawTick;
    const liquidity = BigInt(liq) & (1n << 128n) - 1n;
    const [blockNumber, blockTime, prevTime, uStart, delta, sigmaPs] = st;
    const [capPips, priorityCapPips, kW, kZ, alpha, gap, sigma0, sigmaMin, sigmaMax, priorityFloor, priorityRate] = prm;
    if (Number(blockNumber) === 0) throw new Error(`${pool.name} is not initialised`);
    const u = logPriceFromSqrt(sqrtPriceX96);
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
        priorityRate
      },
      measurement: { delta: d0, moveBps: displayMoveBps(d0, pool), measuredAt, ageSeconds: age, fresh: d0 !== 0 && age <= Number(gap) },
      sigmaPerSecond: Number(sigmaPs) / 1e18,
      momentumRateWad: { up: rates[0], down: rates[1] },
      momentumOn: Number(capPips) > 0,
      priorityOn: priorityRate > 0n
    };
  }
  /** The priority charge rate (1e18 = 100%) a swap in `pool` pays at a priority fee per gas. Exact (hook view). */
  async priorityRate(priorityFeePerGas, pool = this.pool()) {
    return this.publicClient.readContract({
      address: pool.key.hooks,
      abi: hookAbi,
      functionName: "priorityRateFor",
      args: [pool.key, priorityFeePerGas]
    });
  }
  // ------------------------------------------------------------------------------------------------ quotes
  /**
   * An exact quote through the canonical V4Quoter, simulated at the priority fee the swap will be sent with, so it
   * includes both charges as settlement will (in the same block). Plus the breakdown: LP fee, momentum charge and
   * priority charge, with plain-language reasons.
   */
  async quote(q) {
    const pool = q.pool ?? this.pool();
    const c = this.publicClient;
    const tokenIn = this.token(q.tokenIn, pool);
    const zeroForOne = tokenIn.address.toLowerCase() === pool.key.currency0.toLowerCase();
    const tokenOut = zeroForOne ? pool.token1 : pool.token0;
    const exactIn = q.exactIn ?? true;
    const tip = q.priorityFeePerGas ?? SAFE_PRIORITY_FEE;
    const slip = BigInt(Math.round((q.slippageBps ?? 50) * 100));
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
        ...at
      }),
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "momentumRates", args: [pool.key], ...at }),
      c.readContract({ address: pool.key.hooks, abi: hookAbi, functionName: "priorityRateFor", args: [pool.key, tip], ...at })
    ]));
    const other = sim.result[0];
    const amountIn = exactIn ? q.amount : other;
    const amountOut = exactIn ? other : q.amount;
    const mRate = zeroForOne ? rates[1] : rates[0];
    const total = mRate + pRate;
    const charged = exactIn ? amountOut : amountIn;
    const gross = exactIn ? charged * WAD / (WAD - total) : charged * WAD / (WAD + total);
    const momentum = chargeOf(gross, mRate);
    const priority = chargeOf(gross, pRate);
    const limit = exactIn ? amountOut * (1000000n - slip) / 1000000n : (amountIn * (1000000n + slip) + 999999n) / 1000000n;
    const chargedToken = exactIn ? tokenOut : tokenIn;
    const lpBps = pool.key.fee / 100;
    const fmt = (x) => `${formatAmount(x, chargedToken.decimals, 8)} ${chargedToken.symbol}`;
    const explanation = [`LP fee: ${lpBps} bps, paid by every swap.`];
    explanation.push(
      mRate > 0n ? `Momentum charge: ${rateBps(mRate).toFixed(2)} bps (${fmt(momentum)}). This swap keeps pushing the price the way the last block moved it.` : "No momentum charge: this swap goes against the last measured move, or the last block was quiet, or its measurement is over a minute old."
    );
    explanation.push(
      pRate > 0n ? `Priority charge: ${rateBps(pRate).toFixed(2)} bps (${fmt(priority)}), because the swap bids ${formatAmount(tip, 9)} gwei of priority fee, above the pool's floor.` : `No priority charge at a ${formatAmount(tip, 9)} gwei priority fee.`
    );
    const warnings = [];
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
      warnings
    };
  }
  // ------------------------------------------------------------------------------------------------ transactions
  /**
   * Unsigned transactions for a swap: an ERC-20 approval of the router if `owner`'s allowance is short, then the swap,
   * bounded by the quote's slippage limit and sent with the quoted priority fee. Nothing is signed or sent here.
   */
  async buildSwap(o) {
    const quote = await this.quote(o);
    const d = this.deployment;
    const pool = quote.pool;
    const spend = quote.exactIn ? quote.amountIn : quote.limit;
    const txs = [];
    if (o.owner) {
      const allowance = await this.publicClient.readContract({
        address: quote.tokenIn.address,
        abi: erc20Abi,
        functionName: "allowance",
        args: [o.owner, d.router]
      });
      if (allowance < spend) {
        txs.push({
          to: quote.tokenIn.address,
          data: encodeFunctionData2({ abi: erc20Abi, functionName: "approve", args: [d.router, spend] }),
          value: 0n,
          chainId: d.chain.id,
          description: `Approve the router to spend ${formatAmount(spend, quote.tokenIn.decimals)} ${quote.tokenIn.symbol}`
        });
      }
    }
    const deadline = BigInt(Math.floor(Date.now() / 1e3) + (o.deadlineSeconds ?? 300));
    const data = quote.exactIn ? encodeFunctionData2({
      abi: routerAbi,
      functionName: "swapExactTokensForTokens",
      args: [quote.amountIn, quote.limit, quote.zeroForOne, pool.key, "0x", o.recipient, deadline]
    }) : encodeFunctionData2({
      abi: routerAbi,
      functionName: "swapTokensForExactTokens",
      args: [quote.amountOut, quote.limit, quote.zeroForOne, pool.key, "0x", o.recipient, deadline]
    });
    const native = pool.key.currency0 === "0x0000000000000000000000000000000000000000" && quote.zeroForOne;
    txs.push({
      to: d.router,
      data,
      value: native ? spend : 0n,
      chainId: d.chain.id,
      maxPriorityFeePerGas: quote.priorityFeePerGas,
      description: quote.exactIn ? `Swap ${formatAmount(quote.amountIn, quote.tokenIn.decimals)} ${quote.tokenIn.symbol} for at least ${formatAmount(quote.limit, quote.tokenOut.decimals)} ${quote.tokenOut.symbol}` : `Swap at most ${formatAmount(quote.limit, quote.tokenIn.decimals)} ${quote.tokenIn.symbol} for ${formatAmount(quote.amountOut, quote.tokenOut.decimals)} ${quote.tokenOut.symbol}`
    });
    return { quote, transactions: txs };
  }
  // ------------------------------------------------------------------------------------------------ explain
  /** What each Pawtom swap in a transaction paid, and why: its charges, the measurement it faced and its tip. */
  async explainTx(hash) {
    const c = this.publicClient;
    const [rc, tx] = await Promise.all([c.getTransactionReceipt({ hash }), c.getTransaction({ hash })]);
    const block = await pinned(() => c.getBlock({ blockNumber: rc.blockNumber }));
    const gasPrice = rc.effectiveGasPrice ?? tx.gasPrice ?? 0n;
    const tip = priorityBid(gasPrice, block.baseFeePerGas ?? 0n);
    const hooks = new Set(this.deployment.pools.map((p) => p.key.hooks.toLowerCase()));
    const byId = new Map(this.deployment.pools.map((p) => [poolId(p.key).toLowerCase(), p]));
    const out = [];
    let last = null;
    for (const l of rc.logs) {
      const addr = l.address.toLowerCase();
      if (addr === this.deployment.poolManager.toLowerCase()) {
        let ev;
        try {
          ev = decodeEventLog({ abi: poolManagerAbi, data: l.data, topics: l.topics });
        } catch {
          continue;
        }
        if (ev.eventName !== "Swap") continue;
        const pool = byId.get(ev.args.id.toLowerCase()) ?? null;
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
          direction: "none",
          explanation: []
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
          const a = ev.args;
          last.chargedToken = a.inCurrency0 ? last.pool.token0 : last.pool.token1;
          last.momentum = a.momentum;
          last.priority = a.priority;
        }
      }
    }
    for (const s of out) {
      const pool = s.pool;
      const measured = await c.getLogs({
        address: pool.key.hooks,
        event: hookAbi.find((x) => x.type === "event" && x.name === "Measured"),
        args: { id: poolId(pool.key) },
        fromBlock: rc.blockNumber,
        toBlock: rc.blockNumber
      });
      const m = measured[0];
      const delta = m ? Number(m.args.delta) / 1e18 : 0;
      s.measuredMoveBps = m ? displayMoveBps(delta, pool) : null;
      s.direction = !m || delta === 0 ? "none" : (s.zeroForOne ? delta < 0 : delta > 0) ? "with" : "against";
      const t = s.chargedToken;
      const fmt = (x) => t ? `${formatAmount(x, t.decimals, 8)} ${t.symbol}` : x.toString();
      s.explanation.push(
        s.measuredMoveBps === null ? "Its block measured nothing (no swap had moved the price with liquidity in range), so no momentum charge applied." : `Its block measured the previous block's move: ${s.measuredMoveBps >= 0 ? "+" : ""}${s.measuredMoveBps.toFixed(3)} bps. The swap went ${s.direction === "with" ? "the same way, continuing it" : "against it"}.`
      );
      s.explanation.push(s.momentum > 0n ? `Momentum charge: ${fmt(s.momentum)}.` : "No momentum charge.");
      s.explanation.push(
        s.priority > 0n ? `Priority charge: ${fmt(s.priority)}, for a ${formatAmount(tip, 9)} gwei priority fee.` : `No priority charge (priority fee ${formatAmount(tip, 9)} gwei).`
      );
    }
    return out;
  }
  // ------------------------------------------------------------------------------------------------ history
  /** Recent swaps of a pool from the chain, newest first, with each swap's charges. Reads `blocks` back (default
   *  3,000, about 50 minutes on Unichain) in 1,000-block pages, the public RPC's limit. */
  async recentSwaps(o = {}) {
    const pool = o.pool ?? this.pool();
    const c = this.publicClient;
    const head = await c.getBlockNumber();
    const from = head - BigInt(o.blocks ?? 3e3);
    const id = poolId(pool.key);
    const swapEv = poolManagerAbi.find((x) => x.type === "event" && x.name === "Swap");
    const chargedEv = hookAbi.find((x) => x.type === "event" && x.name === "Charged");
    const logs = { swaps: [], charges: [] };
    for (let a = from; a <= head; a += 1000n) {
      const b = a + 999n > head ? head : a + 999n;
      const [s, ch] = await Promise.all([
        c.getLogs({ address: this.deployment.poolManager, event: swapEv, args: { id }, fromBlock: a, toBlock: b }),
        c.getLogs({ address: pool.key.hooks, event: chargedEv, args: { id }, fromBlock: a, toBlock: b })
      ]);
      logs.swaps.push(...s);
      logs.charges.push(...ch);
    }
    const charges = /* @__PURE__ */ new Map();
    for (const l of logs.charges) {
      charges.set(l.transactionHash, l.args);
    }
    const rows = logs.swaps.map((l) => {
      const ch = charges.get(l.transactionHash);
      return {
        txHash: l.transactionHash,
        block: l.blockNumber,
        amount0: l.args.amount0,
        amount1: l.args.amount1,
        price: displayPrice(logPriceFromSqrt(l.args.sqrtPriceX96), pool),
        momentum: ch?.momentum ?? 0n,
        priority: ch?.priority ?? 0n,
        chargedToken: ch ? ch.inCurrency0 ? pool.token0 : pool.token1 : null
      };
    }).sort((x, y) => x.block === y.block ? 0 : x.block > y.block ? -1 : 1);
    return rows.slice(0, o.limit ?? rows.length);
  }
  // ------------------------------------------------------------------------------------------------ liquidity
  /** A position: its pool, range, liquidity, whether it is in range now and what it holds. */
  async position(tokenId) {
    const c = this.publicClient;
    const d = this.deployment;
    const [[key, info], liquidity, owner] = await Promise.all([
      c.readContract({ address: d.positionManager, abi: positionManagerAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] }),
      c.readContract({ address: d.positionManager, abi: positionManagerAbi, functionName: "getPositionLiquidity", args: [tokenId] }),
      c.readContract({ address: d.positionManager, abi: positionManagerAbi, functionName: "ownerOf", args: [tokenId] })
    ]);
    const pool = this.deployment.pools.find((p) => poolId(p.key) === poolId(key)) ?? null;
    const { tickLower, tickUpper } = decodePositionInfo(info);
    let inRange = null;
    let holds = null;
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
  async buildAddLiquidity(o) {
    const pool = o.pool ?? this.pool();
    const st = await this.getPool(pool);
    const sp = pool.key.tickSpacing;
    const width = Math.log(1 + (o.rangePct ?? 5) / 100) / Math.log(1.0001);
    const tickLower = o.tickLower ?? alignTick(st.tick - width, sp, "down");
    const tickUpper = o.tickUpper ?? alignTick(st.tick + width, sp, "up");
    if (tickLower >= tickUpper) throw new Error("tickLower must be below tickUpper");
    if (tickLower % sp !== 0 || tickUpper % sp !== 0) throw new Error(`ticks must be multiples of the pool's spacing (${sp})`);
    const L = liquidityForAmounts(Number(st.sqrtPriceX96) / 2 ** 96, tickLower, tickUpper, Number(o.amount0Max), Number(o.amount1Max));
    const slip = 1 - (o.slippageBps ?? 50) / 1e4;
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
        mintTx(d, { key: pool.key, tickLower, tickUpper, liquidity, amount0Max: o.amount0Max, amount1Max: o.amount1Max, owner: o.owner })
      ]
    };
  }
  /** Unsigned transaction to remove `percent` (1-100) of a position's liquidity and collect its fees. 100 closes it. */
  async buildRemoveLiquidity(o) {
    const p = await this.position(o.tokenId);
    if (!p.pool) throw new Error(`position ${o.tokenId} is not in a known Pawtom pool`);
    const pct = o.percent ?? 100;
    if (!(pct > 0 && pct <= 100)) throw new Error("percent must be in (0, 100]");
    const slip = 1 - (o.slippageBps ?? 50) / 1e4;
    const min = (x) => BigInt(Math.floor(Number(x ?? 0n) * (pct / 100) * slip));
    const d = this.deployment;
    if (pct === 100) {
      return burnTx(d, { key: p.pool.key, tokenId: o.tokenId, amount0Min: min(p.holds?.amount0), amount1Min: min(p.holds?.amount1), owner: o.owner });
    }
    const liquidity = p.liquidity * BigInt(Math.round(pct * 100)) / 10000n;
    return decreaseTx(d, { key: p.pool.key, tokenId: o.tokenId, liquidity, amount0Min: min(p.holds?.amount0), amount1Min: min(p.holds?.amount1), owner: o.owner });
  }
  /** Unsigned transaction to collect a position's fees, including Pawtom's donated charges, without removing liquidity. */
  async buildCollectFees(o) {
    const p = await this.position(o.tokenId);
    if (!p.pool) throw new Error(`position ${o.tokenId} is not in a known Pawtom pool`);
    return decreaseTx(this.deployment, { key: p.pool.key, tokenId: o.tokenId, liquidity: 0n, amount0Min: 0n, amount1Min: 0n, owner: o.owner });
  }
};
export {
  BPS,
  HOOKS,
  MAX_TICK,
  MIN_TICK,
  PIPS,
  PawtomClient,
  SAFE_PRIORITY_FEE,
  TOKENS,
  UNICHAIN_SEPOLIA,
  WAD,
  abis_exports as abis,
  alignTick,
  amountsForLiquidity,
  burnTx,
  chargeOf,
  decodePositionInfo,
  decreaseTx,
  displayMoveBps,
  displayPrice,
  formatAmount,
  increaseTx,
  kernel,
  liquidityForAmounts,
  logPriceFromSqrt,
  mintTx,
  momentumRate,
  parseAmount,
  permit2Approvals,
  poolId,
  poolStateSlots,
  priorityBid,
  priorityRateWad,
  rateBps,
  sqrtAtTick,
  unichainSepolia
};
