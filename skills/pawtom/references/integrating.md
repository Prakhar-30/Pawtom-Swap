# Integrating Pawtom

## Quoting

- Quote through the canonical V4Quoter (`pawtom_quote`, `PawtomClient.quote`). It simulates the hook, so the quote
  includes both charges, and in the same block it equals settlement.
- **Simulate at the gas price you will send.** With `eth_call`, pass `from`, `gas`, and `gasPrice` (or
  `maxFeePerGas` + `maxPriorityFeePerGas`). At gas price 0 the priority charge is left out.
- Bid at most 0.1 gwei of priority fee and no priority charge applies.

## Sending

- Send with a slippage bound, never the bare quote: a later block brings a new measurement (+-2 bps).
- No `hookData` is read. Exact input and exact output both work, in either direction.
- The ERC-20 approval goes to the router; for liquidity, to Permit2 then the PositionManager.

## Events (indexers)

| Event | Emitter | Meaning |
|---|---|---|
| `Swap(id, sender, amount0, amount1, sqrtPriceX96, liquidity, tick, fee)` | PoolManager | The swap; amounts are the swapper's deltas (negative = paid) |
| `Measured(id, delta, sigmaPerSecond)` | hook | At a block's first swap: the last active block's move |
| `Charged(id, inCurrency0, momentum, priority)` | hook | This swap's charges, in the unspecified currency |
| `ChargeHeld` / `Donated` | hook | A charge held (no liquidity in range) / later donated |

Attribute each `Charged` to the latest `Swap` of the same pool in the same transaction.

## Routing

Uniswap's router does not pick up Pawtom pools on its own: hooks that return a swap delta need its **routing
allowlist review** (developers.uniswap.org/hook-allowlist), and only on chains Uniswap routes, so a mainnet
deployment. The public hooklist (github.com/Uniswap/hooklist) is a separate registry; listing there is not routing.
Before the allowlist, a UniswapX filler can bring interface flow. Aggregators route a hooked pool only if their
simulator handles it; on-chain simulation through the V4Quoter works as is.

## Gas

On top of a plain v4 swap: ~12.2k uncharged, ~28.9k charged, ~44.9k for a block's first swap (it measures).
