# @pawtom/sdk

TypeScript SDK for [Pawtom](https://github.com/Prakhar-30/Pawtom-Swap#readme), a Uniswap v4 hook that charges the trades that chase the market and pays the charge to LPs.

It reads pools, gives **exact quotes with a breakdown** (LP fee, momentum charge, priority charge), explains what any past swap paid and why, and builds **unsigned** transactions. It never holds a key, signs or sends anything.

Built on [viem](https://viem.sh). It targets the live v8 deployment on Unichain Sepolia by default.

```bash
npm install @pawtom/sdk viem
```

## Quote a swap

```ts
import { PawtomClient, TOKENS, formatAmount } from "@pawtom/sdk";

const pawtom = new PawtomClient(); // Unichain Sepolia, public RPC

const q = await pawtom.quote({ tokenIn: TOKENS.USDC.address, amount: 1_000_000_000n }); // 1,000 USDC in
console.log(formatAmount(q.amountOut, 18), "WETH");
console.log(q.explanation.join("\n"));
// LP fee: 4.5 bps, paid by every swap.
// No momentum charge: this swap goes against the last measured move, or the last block was quiet, ...
// No priority charge at a 0.001 gwei priority fee.
```

**Quote at the priority fee you will send.** The priority charge depends only on the transaction's priority fee per gas, so `quote` simulates the swap at `priorityFeePerGas` (default 0.001 gwei, below every floor) and the quote includes it exactly. A quote at gas price 0, which is what most quoting tools do, leaves the priority charge out.

```ts
const tipped = await pawtom.quote({ tokenIn: TOKENS.USDC.address, amount: 1_000_000_000n, priorityFeePerGas: 800_000_000n });
tipped.priority; // { bps: 7, rateWad: 700000000000000n, amount: ... }  (10 bps per gwei above the 0.1 gwei floor)
```

## Explain a past swap

```ts
const [s] = await pawtom.explainTx("0x7df4177a9573189f61f69abff7e80cec8caa2147dcba990460054b541ff46e13");
s.priority;    // 396397629106812n  (wei of WETH)
s.direction;   // "against": it went against the measured move, so no momentum charge
s.explanation; // plain-language reasons
```

## Build transactions (unsigned)

```ts
const { quote, transactions } = await pawtom.buildSwap({
  tokenIn: TOKENS.USDC.address,
  amount: 50_000_000n,
  recipient: me,
  owner: me,        // adds an ERC-20 approval first if the router's allowance is short
  slippageBps: 50,
});
for (const tx of transactions) await wallet.sendTransaction(tx); // your wallet signs
```

Liquidity:
- `buildAddLiquidity({ owner, amount0Max, amount1Max, rangePct })` returns Permit2 approvals and a mint.
- `buildRemoveLiquidity({ tokenId, owner, percent })` removes part or all of a position.
- `buildCollectFees({ tokenId, owner })` collects fees, including Pawtom's donated charges.
- `position(tokenId)` reads a position: its range, whether it is in range and what it holds.

## Read the pool

```ts
const st = await pawtom.getPool();
st.price;          // USDC per WETH
st.measurement;    // { moveBps, ageSeconds, fresh, ... }  the move a swap now faces
st.momentumRateWad; // { up, down }  exact rates for a swap now (1e18 = 100%)
st.params;         // the hook's parameters for this pool, exact
```

Other reads: `priorityRate(tip)` (exact, from the hook), `recentSwaps({ blocks })`.

## Maths, without a network

`priorityRateWad`, `chargeOf`, `kernel`, `momentumRate`, `poolId`, `displayPrice`, `parseAmount`, `formatAmount`, and tick and liquidity helpers. The priority rate and the charge rounding are exact mirrors of the hook. The tests check them against the Solidity test suite's values, and against the live deployment's four recorded swaps.

## Caveats it will tell you about

- **Later blocks:** a swap that lands in a later block than its quote faces that block's measurement. The momentum charge can then differ by up to its cap (2 bps), so always send with the quote's `limit` (slippage), never the bare quote.
- **Priority-ordered chains only:** the priority charge is a signal of informed flow only on chains that order transactions by priority fee, such as Unichain. `deployment.priorityOrdered` says which.

## Develop

```bash
npm install
npm test            # offline tests
npm run test:live   # also against the live Unichain Sepolia deployment
npm run build
```
