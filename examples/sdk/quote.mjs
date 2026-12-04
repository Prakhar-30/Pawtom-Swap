// Quote a swap on the live Pawtom pool, with the charge broken down.
//   node quote.mjs [tokenIn=USDC] [amount=1000] [priorityFeeGwei=0.001]
import { PawtomClient, TOKENS, parseAmount, formatAmount } from "@pawtom/sdk";

const [symbol = "USDC", amount = "1000", tipGwei = "0.001"] = process.argv.slice(2);
const tokenIn = TOKENS[symbol.toUpperCase()];
if (!tokenIn) throw new Error(`tokenIn must be USDC or WETH, not ${symbol}`);

const pawtom = new PawtomClient(); // Unichain Sepolia, public RPC; pass { rpcUrl } to use your own

const q = await pawtom.quote({
  tokenIn: tokenIn.address,
  amount: parseAmount(amount, tokenIn.decimals), // exact input, in the token's raw units
  priorityFeePerGas: BigInt(Math.round(Number(tipGwei) * 1e9)), // quote at the tip you will really send
});

console.log(`${amount} ${q.tokenIn.symbol} -> ${formatAmount(q.amountOut, q.tokenOut.decimals)} ${q.tokenOut.symbol} (block ${q.block})`);
console.log(`LP fee ${q.lpFee.bps} bps · momentum ${q.momentum.bps} bps · priority ${q.priority.bps} bps`);
console.log(`Send with amountOutMin = ${formatAmount(q.limit, q.tokenOut.decimals)}`);
console.log(q.explanation.join("\n"));
