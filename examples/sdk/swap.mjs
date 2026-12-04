// Build a swap with the SDK and sign it with your own key. Dry run unless you pass --send.
//   PRIVATE_KEY=0x... node swap.mjs [tokenIn=USDC] [amount=10] [--send]
// Testnet only: the wallet needs Unichain Sepolia ETH for gas. Test USDC and WETH come from each token's faucet().
import { PawtomClient, TOKENS, unichainSepolia, parseAmount, formatAmount } from "@pawtom/sdk";
import { createWalletClient, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const send = process.argv.includes("--send");
const [symbol = "USDC", amount = "10"] = args;
const tokenIn = TOKENS[symbol.toUpperCase()];
if (!tokenIn) throw new Error(`tokenIn must be USDC or WETH, not ${symbol}`);
if (!process.env.PRIVATE_KEY) throw new Error("set PRIVATE_KEY (a testnet key)");

const account = privateKeyToAccount(process.env.PRIVATE_KEY);
const wallet = createWalletClient({ account, chain: unichainSepolia, transport: http() });
const pawtom = new PawtomClient();
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function faucet()"]);

async function run({ description, ...tx }) {
  console.log(`- ${description}`);
  if (!send) return;
  const hash = await wallet.sendTransaction(tx);
  await pawtom.publicClient.waitForTransactionReceipt({ hash });
  console.log(`  sent ${hash}`);
}

const raw = parseAmount(amount, tokenIn.decimals);
const balance = await pawtom.publicClient.readContract({ address: tokenIn.address, abi: erc20, functionName: "balanceOf", args: [account.address] });
if (balance < raw) {
  console.log(`${account.address} holds ${formatAmount(balance, tokenIn.decimals)} ${tokenIn.symbol}; claiming test tokens first.`);
  await run({ to: tokenIn.address, data: "0xde5f72fd", value: 0n, description: `Claim test ${tokenIn.symbol} from its faucet()` });
}

// buildSwap quotes at a priority fee below the 0.1 gwei floor, adds an approval if the allowance is short,
// and returns the swap with its slippage limit. Nothing is signed here.
const { quote, transactions } = await pawtom.buildSwap({
  tokenIn: tokenIn.address,
  amount: raw,
  recipient: account.address,
  owner: account.address,
  slippageBps: 50,
});
console.log(`Quote: ${amount} ${quote.tokenIn.symbol} -> ${formatAmount(quote.amountOut, quote.tokenOut.decimals)} ${quote.tokenOut.symbol}`);
console.log(quote.explanation.join("\n"));

for (const tx of transactions) {
  // The swap carries the quote's priority fee (maxPriorityFeePerGas), so it pays exactly what was quoted.
  await run({ to: tx.to, data: tx.data, value: tx.value, maxPriorityFeePerGas: tx.maxPriorityFeePerGas, description: tx.description });
}
if (!send) console.log("Dry run: pass --send to sign and send these transactions.");
