# Integrating Pawtom

For routers, aggregators, indexers and LPs. Pawtom is a Uniswap v4 hook on ordinary concentrated liquidity: a Pawtom pool is a normal v4 pool with a static LP fee, plus a **momentum charge** on swaps that continue the last block's measured move (up to 2 bps) and a **priority charge** on transactions that bid a priority fee above 0.1 gwei (up to 0.1%). [`MECHANISM.md`](MECHANISM.md) has the exact formulas.

## Addresses (Unichain Sepolia, chain 1301)

| | Address |
|---|---|
| PawtomHook v7 | [`0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4`](https://unichain-sepolia.blockscout.com/address/0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4) |
| Main USDC/WETH pool id | `0x1c245d43249e7a1d93d93b423df6cc89b1d57427d5ac8d235a0e0b93e05fafb9` |
| PoolManager (canonical) | `0x00B036B58a818B1BC34d502D3fE730Db729e62AC` |
| V4Quoter (canonical) | `0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472` |
| Test USDC (6 decimals) / WETH (18 decimals) | `0x577CC3ab9650832658029E3C9dd051A035f8eD23` / `0x6e28800a4f656E30C03B3d26cF097C624a3932B1` |

The pool key is `(currency0 = USDC, currency1 = WETH, fee = 450, tickSpacing = 10, hooks = PawtomHook)`. Older deployments, v1 to v6, are listed in [`deployments/unichain-sepolia`](deployments/unichain-sepolia/README.md).

## Routers and aggregators

**Quoting.** Use the canonical `V4Quoter` (`quoteExactInputSingle` / `quoteExactOutputSingle`, or the multi-hop variants). It simulates the hook, so the quote includes the momentum charge, and it equals settlement to the wei in the same block (`test_quoteEqualsSettlement`). `momentumRates(key)` returns the rate a swap in each direction would pay in the current block (1e18 = 100% of the unspecified amount), for display.

**Priority fees.** The priority charge reads the transaction's `tx.gasprice − block.basefee`. An `eth_call` quote runs at gas price 0, so it never includes it. **Send swaps with a priority fee at or below 0.1 gwei** (Unichain blocks are rarely full; routers bid about 0.005 gwei and the Pawtom app 0.001 gwei) and the charge is never applied. A transaction relayed by an ERC-4337 bundler or a wallet with a high default tip can pay up to 0.1% of the unspecified amount (audit finding PWT-16).

**Slippage.** Allow a normal tolerance plus the 2 bps momentum cap: a swap that lands in a later block than its quote faces that block's measurement, which can add up to the cap or remove it. Never set `amountOutMin` to the quote exactly.

**Swap parameters.** There is no `hookData`, and none is read. Exact input and exact output both work, in either direction, and so does native ETH as currency0. Both charges are taken in the **unspecified** currency: an exact-input swap receives less output, and an exact-output swap pays more input.

**Gas.** On top of a plain v4 swap: 12.4k for an uncharged swap (most retail flow), 29.1k for a charged swap, and 43.7k for the first swap of a block in the pool, which measures (cold storage, `isolate = true`; the same on a fork of the live deployment).

**Splitting.** Every swap in a block faces the same measurement, so splitting an order inside a block saves nothing; walking a move across consecutive blocks pays at every step.

## Routing allowlist checklist

Hooks that return a swap delta need Uniswap's routing allowlist. What it asks for, and where Pawtom shows it:

| Requirement | Pawtom |
|---|---|
| Quote equals settlement | Yes, in the same block, for transactions bidding at or below the 0.1 gwei priority floor (`test_quoteEqualsSettlement`, fork test, live logs) |
| No `hookData` needed | Yes: `hookData` is ignored |
| Not upgradeable; no admin over live pools | Yes: no proxy, no `delegatecall`. The owner can set a pool's parameters only **before** it is initialised (`test_setPoolParams_frozenAfterInitialise`) |
| No external dependencies | Yes: no oracle, keeper or off-chain service. The hook calls only the PoolManager |
| Deterministic, bounded behaviour | Yes: momentum ≤ 2 bps and priority ≤ 0.1% of the unspecified amount, and valid swaps never revert (`testFuzz_randomSequence`) |
| Source verified | Yes, on Blockscout |

## Indexers

| Event | Emitter | Meaning |
|---|---|---|
| `Swap(id, sender, amount0, amount1, sqrtPriceX96, liquidity, tick, fee)` | PoolManager | The swap, **before** the charge. `sender` is the router or contract that called the PoolManager |
| `Measured(id, delta, sigmaPerSecond)` | hook | At a block's first swap, before it runs: the last active block's net log-price move (1e18) and σ per second (1e18). No event when the block is not a measurement (no liquidity in range) |
| `Charged(id, inCurrency0, momentum, priority)` | hook | **The swap's charge**, emitted right after its `Swap`, in the unspecified currency's raw units |
| `Donate(id, sender, amount0, amount1)` with `sender == hook` | PoolManager | The same charge, donated to in-range LPs in that swap, or held charges paid out at a measurement (see `Donated`) |
| `ChargeHeld(id, amount0, amount1)` | hook | A charge held because the swap left no liquidity in range |
| `Donated(id, amount0, amount1)` | hook | Held charges donated at a measurement; followed by a PoolManager `Donate` with the same amounts |
| `PoolParamsSet(id, params)` | hook | The owner set a pool's own parameters before initialisation |

**Charge per swap** = its `Charged` event: attribute each `Charged` to the latest `Swap` of the same pool in the same transaction. **Direction**: a swap continues the measured move ("with") when its price move has the same sign as the `delta` measured at its block's first swap; a block with no `Measured` event faces no measurement. [`supabase/functions/pawtom-indexer`](supabase/functions/pawtom-indexer/index.ts) implements this.

**Views.** `state(id)` returns `(blockNumber, blockTime, prevTime, uStart, delta, sigmaPerSecond)`. `params(id)` and `defaultParams()` return the parameters. `momentumRates(key)` returns `(upRate, downRate)` for a swap now, and `logPrice(sqrtPriceX96)` converts a price to u. Values are 1e18 fixed point except block numbers, seconds, pips and wei.

## LPs

Positions are ordinary v4 positions minted through the PositionManager. Charges are donated to the liquidity in range at the swap, so they accrue as fees and are collected like fees. A position must be in range when a charged swap trades through it to earn its share: a JIT position added afterwards gets nothing (`test_jitAfterChargeCannotSnipeIt`).
