#!/usr/bin/env node
// One-command Pawtom quote with the charge breakdown.
//   node quote.mjs <tokenIn: USDC|WETH> <amount> [priorityFeeGwei]
// Needs @pawtom/sdk: `npm install @pawtom/sdk viem`, or built in this repository (packages/sdk, `npm run build`).
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

let sdk;
try {
  sdk = await import("@pawtom/sdk");
} catch {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packages", "sdk", "dist", "index.js");
  sdk = await import(pathToFileURL(repo).href);
}
const { PawtomClient, TOKENS, parseAmount, formatAmount } = sdk;

const [sym = "USDC", amt = "1000", tipGwei] = process.argv.slice(2);
const tok = TOKENS[sym.toUpperCase()];
if (!tok) throw new Error(`tokenIn must be USDC or WETH, not ${sym}`);
const amount = parseAmount(amt, tok.decimals);
if (!amount) throw new Error(`bad amount ${amt}`);
const pawtom = new PawtomClient();
const q = await pawtom.quote({
  tokenIn: tok.address,
  amount,
  priorityFeePerGas: tipGwei === undefined ? undefined : BigInt(Math.round(Number(tipGwei) * 1e9)),
});
console.log(`${formatAmount(q.amountIn, q.tokenIn.decimals, 8)} ${q.tokenIn.symbol} -> ${formatAmount(q.amountOut, q.tokenOut.decimals, 8)} ${q.tokenOut.symbol} (block ${q.block})`);
for (const line of [...q.explanation, ...q.warnings.map((w) => `Note: ${w}`)]) console.log(`  ${line}`);
console.log(`  Send with ${q.exactIn ? "amountOutMin" : "amountInMax"} ${formatAmount(q.limit, q.exactIn ? q.tokenOut.decimals : q.tokenIn.decimals, 8)}`);
