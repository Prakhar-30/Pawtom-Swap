// Restoring-flow trader for a Pawtom v7 pool.
//
// Pawtom charges a swap only when it continues the move the last block made (MECHANISM.md): a swap against that move,
// or after a quiet block, pays the LP fee and nothing else. So when the pool has been pushed away from where your
// outside price says it should be, pulling it back usually goes against the last move: it is the cheapest trade on
// the pool. When it does continue the move, the hook's own momentumRates() says what it costs, and the trade has to
// beat that too.
//
// What it does, once per run:
//   1. Read the pool price u, the in-range liquidity and the hook's momentumRates() for each direction, at one block.
//   2. Take your reference price as the target and the direction that moves the pool toward it.
//   3. Skip unless the gap beats the LP fee, plus the momentum rate for that direction (0 against the move), plus a
//      margin.
//   4. Size the swap to move the price to the target with the in-range liquidity, quote it through the hook with the
//      V4Quoter (the quote includes the momentum charge), and send it only with --send, bidding a priority fee below
//      the hook's 0.1 gwei floor so the priority charge does not apply.
//
// Run (Node 22.18+ or 23.6+ runs TypeScript directly; `npm install` in this folder adds viem):
//   REFERENCE_PRICE=3010.5 node restoring-flow.ts            # dry run: prints the decision and the quote
//   REFERENCE_PRICE=3010.5 PRIVATE_KEY=0x… node restoring-flow.ts --send
//
// Testnet only (Unichain Sepolia). This is an example, not a production bot: it ignores gas, assumes the move stays
// inside the current liquidity range, and trusts REFERENCE_PRICE. A swap that lands in a later block faces that
// block's measurement, so the charge can differ by up to the 2 bps cap from the one quoted.

import { createPublicClient, createWalletClient, encodeAbiParameters, http, keccak256, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC = "https://sepolia.unichain.org";
const HOOK = "0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4"; // PawtomHook v7
const POOL_MANAGER = "0x00b036b58a818b1bc34d502d3fe730db729e62ac";
const QUOTER = "0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472";
const ROUTER = "0x9cD2b0a732dd5e023a5539921e0FD1c30E198Dba";
const key = {
  currency0: "0x577CC3ab9650832658029E3C9dd051A035f8eD23", // USDC, 6 decimals
  currency1: "0x6e28800a4f656E30C03B3d26cF097C624a3932B1", // WETH, 18 decimals
  fee: 450, // 4.5 bps LP fee
  tickSpacing: 10,
  hooks: HOOK,
} as const;

const MARGIN_BPS = 2; // edge required beyond the fees
const MAX_IN_USDC = 5_000; // never trade more than this much value in one run
const SLIPPAGE = 0.003;
const PRIORITY_FEE = 1_000_000n; // 0.001 gwei, far below the hook's 0.1 gwei floor

const KEY = "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)";
const hookAbi = parseAbi([`function momentumRates(${KEY} key) view returns (uint256 upRate, uint256 downRate)`]);
const pmAbi = parseAbi(["function extsload(bytes32 slot) view returns (bytes32)"]);
const quoterAbi = parseAbi([
  `function quoteExactInputSingle((${KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)`,
]);
const routerAbi = parseAbi([
  `function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, bool zeroForOne, ${KEY} poolKey, bytes hookData, address receiver, uint256 deadline) payable returns (int256)`,
]);
const erc20Abi = parseAbi(["function approve(address spender, uint256 amount) returns (bool)"]);

const WAD = 1e18;
const Q96 = 2 ** 96;
const bps = (x: number) => x * 1e4;

// u = ln(raw WETH per raw USDC). A price in USDC per WETH converts as u = ln(10^(18-6) / price).
const uFromPrice = (usdcPerWeth: number) => Math.log(1e12 / usdcPerWeth);
const priceFromU = (u: number) => 1e12 / Math.exp(u);

async function main() {
  const reference = Number(process.env.REFERENCE_PRICE);
  if (!(reference > 0)) throw new Error("Set REFERENCE_PRICE to your outside price, in USDC per WETH.");
  const send = process.argv.includes("--send");
  const client = createPublicClient({ transport: http(RPC) });

  // 1. Pool price, liquidity and the hook's momentum rates, read at one block.
  const id = keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
  const base = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [id, 6n]))); // pools[id]
  const slot = (n: bigint) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
  const block = await client.getBlock();
  const at = { blockNumber: block.number };
  const [slot0, liq, [upRate, downRate]] = await Promise.all([
    client.readContract({ address: POOL_MANAGER, abi: pmAbi, functionName: "extsload", args: [slot(base)], ...at }),
    client.readContract({ address: POOL_MANAGER, abi: pmAbi, functionName: "extsload", args: [slot(base + 3n)], ...at }),
    client.readContract({ address: HOOK, abi: hookAbi, functionName: "momentumRates", args: [key], ...at }),
  ]);
  const sqrtPriceX96 = BigInt(slot0) & ((1n << 160n) - 1n);
  const L = Number(BigInt(liq) & ((1n << 128n) - 1n));
  const u = 2 * Math.log(Number(sqrtPriceX96) / Q96);
  const now = Number(block.timestamp);

  // 2. Target and direction: selling USDC (token0, zeroForOne) lowers u, which raises the USDC price of WETH.
  const target = uFromPrice(reference);
  const zeroForOne = target < u;
  const rate = Number(zeroForOne ? downRate : upRate) / WAD;
  console.log(`pool ${priceFromU(u).toFixed(2)}  reference ${reference.toFixed(2)} USDC per WETH`);
  console.log(
    rate > 0
      ? `moving toward the reference continues the last block's move: ${bps(rate).toFixed(2)} bps momentum charge`
      : "moving toward the reference goes against the last move (or there is none): LP fee only",
  );

  // 3. Edge: the gap you close, against the LP fee and the momentum charge for this direction.
  const gapBps = bps(Math.abs(target - u));
  const costBps = key.fee / 100 + bps(rate);
  if (gapBps <= costBps + MARGIN_BPS) return console.log(`skip: a ${gapBps.toFixed(1)} bps gap does not cover ${costBps.toFixed(2)} bps of fees and the margin`);

  // 4. Size within the current range: Δx = L·(1/√P₁ − 1/√P₀) for token0 in, Δy = L·(√P₁ − √P₀) for token1 in,
  //    with √P = e^(u/2) in raw units, grossed up for the LP fee.
  const s0 = Math.exp(u / 2);
  const s1 = Math.exp(target / 2);
  const rawIn = (zeroForOne ? L * (1 / s1 - 1 / s0) : L * (s1 - s0)) / (1 - key.fee / 1e6);
  const capRaw = zeroForOne ? MAX_IN_USDC * 1e6 : (MAX_IN_USDC / reference) * 1e18;
  const amountIn = BigInt(Math.floor(Math.min(rawIn, capRaw)));
  const [inSym, outSym, inDec, outDec] = zeroForOne ? ["USDC", "WETH", 6, 18] : ["WETH", "USDC", 18, 6];

  const { result } = await client.simulateContract({
    address: QUOTER,
    abi: quoterAbi,
    functionName: "quoteExactInputSingle",
    args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
  });
  const amountOut = result[0];
  console.log(`trade: ${Number(amountIn) / 10 ** inDec} ${inSym} for ${Number(amountOut) / 10 ** outDec} ${outSym} (quoted through the hook)`);

  if (!send) return console.log("dry run: add --send and PRIVATE_KEY to trade");
  const account = privateKeyToAccount(process.env.PRIVATE_KEY as Hex);
  const wallet = createWalletClient({ account, transport: http(RPC) });
  const tokenIn = zeroForOne ? key.currency0 : key.currency1;
  const approve = await wallet.writeContract({ address: tokenIn, abi: erc20Abi, functionName: "approve", args: [ROUTER, amountIn], chain: null });
  await client.waitForTransactionReceipt({ hash: approve });
  // A new block can bring a new measurement: allow for the momentum cap on top of the price slippage.
  const minOut = (amountOut * BigInt(Math.round((1 - SLIPPAGE - 0.0002) * 1e6))) / 1_000_000n;
  const hash = await wallet.writeContract({
    address: ROUTER,
    abi: routerAbi,
    functionName: "swapExactTokensForTokens",
    args: [amountIn, minOut, zeroForOne, key, "0x", account.address, BigInt(now + 300)],
    chain: null,
    gas: 3_000_000n,
    maxPriorityFeePerGas: PRIORITY_FEE,
  });
  console.log(`sent ${hash}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
