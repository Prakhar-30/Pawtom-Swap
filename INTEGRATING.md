# Integrating Pawtom

For routers, aggregators, indexers and LPs. Pawtom is a Uniswap v4 hook on ordinary concentrated liquidity: a Pawtom pool is a normal v4 pool with a static LP fee, plus a **momentum charge** on swaps that continue the last block's measured move (up to 2 bps) and a **priority charge** on transactions that bid a priority fee above 0.1 gwei: 10 bps of each swap per gwei above it, up to 0.1%. [`MECHANISM.md`](MECHANISM.md) has the exact formulas.

## Addresses (Unichain Sepolia, chain 1301)

| | Address |
|---|---|
| PawtomHook v8 | [`0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4`](https://unichain-sepolia.blockscout.com/address/0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4) |
| Main USDC/WETH pool id | `0xa44025b9aae971eb76839a3f87af584d9d8b447ad23924bfbd95c6b4a6044862` |
| PoolManager (canonical) | `0x00B036B58a818B1BC34d502D3fE730Db729e62AC` |
| V4Quoter (canonical) | `0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472` |
| Test USDC (6 decimals) / WETH (18 decimals) | `0x577CC3ab9650832658029E3C9dd051A035f8eD23` / `0x6e28800a4f656E30C03B3d26cF097C624a3932B1` |

The pool key is `(currency0 = USDC, currency1 = WETH, fee = 450, tickSpacing = 20, hooks = PawtomHook)`. Older deployments, v1 to v7, are listed in [`deployments/unichain-sepolia`](deployments/unichain-sepolia/README.md).

## Routers and aggregators

**Quoting.** Use the canonical `V4Quoter` (`quoteExactInputSingle` / `quoteExactOutputSingle`, or the multi-hop variants). It simulates the hook, so the quote includes the momentum charge, and it equals settlement to the wei in the same block (`test_quoteEqualsSettlement`). `momentumRates(key)` returns the rate a swap in each direction would pay in the current block (1e18 = 100% of the unspecified amount), for display.

**Priority fees.** The priority charge reads the transaction's `tx.gasprice − block.basefee` and nothing else the sender does not choose. **Simulate the quote at the gas price you will send** (`eth_call` with `gasPrice`, or `maxFeePerGas` and `maxPriorityFeePerGas`, and a `from`) and it includes the charge exactly (`test_priority_quoteAtTheSendersGasPriceEqualsSettlement`; checked against the live pool). A quote at gas price 0, the usual default, leaves it out. `priorityRateFor(key, tip)` returns the rate for any tip. Swaps sent at or below 0.1 gwei of priority fee never pay it (Unichain blocks are rarely full; routers bid about 0.005 gwei and the Pawtom app 0.001 gwei). A transaction relayed by an ERC-4337 bundler with a high tip can pay up to 0.1% (PWT-16); on four days of real ETH/USDC flow, one swap came through a bundler, below the floor.

**Slippage.** Allow a normal tolerance plus the 2 bps momentum cap: a swap that lands in a later block than its quote faces that block's measurement, which can add up to the cap or remove it. Never set `amountOutMin` to the quote exactly.

**Swap parameters.** There is no `hookData`, and none is read. Exact input and exact output both work, in either direction, and so does native ETH as currency0. Both charges are taken in the **unspecified** currency: an exact-input swap receives less output, and an exact-output swap pays more input.

**Gas.** On top of a plain v4 swap: 12.2k for an uncharged swap (most retail flow), 28.9k for a charged swap, and 44.9k for the first swap of a block in the pool, which measures (cold storage, `isolate = true`).

**Splitting.** Every swap in a block faces the same measurement, so splitting an order inside a block saves nothing; walking a move across consecutive blocks pays at every step.

## Routing and discovery

Will Uniswap's router send flow to a Pawtom pool? **Not automatically.** Uniswap's routing picks up most hooked pools on its own, but not hooks that return a swap delta (`afterSwapReturnDelta`, which Pawtom uses to take its charges) or use dynamic fees. Those are added by hand after review.

| Path | What it gives | Status for Pawtom |
|---|---|---|
| [Uniswap hook routing allowlist](https://developers.uniswap.org/hook-allowlist) | Flow from the Uniswap interface and API, through Uniswap Labs' routing | Needs a submission and review; the checklist below is what it asks for. Only for chains Uniswap routes on, so a mainnet deployment, not Sepolia |
| [Uniswap hooklist](https://github.com/Uniswap/hooklist) | A public registry of hooks, which integrators and explorers read | Open an issue with the chain and hook address; the source must be verified on the explorer, which it is. Listing does not mean routing |
| A [UniswapX](https://developers.uniswap.org/docs/protocols/v4/concepts/hook-routing) filler for the pool | Interface flow now, before the allowlist: the filler fills UniswapX orders from the Pawtom pool | Can run today; [`examples/strategies`](examples/strategies) has quoting code a filler can start from |
| Aggregators (1inch, 0x, KyberSwap, Odos, Tycho-based solvers) | Their own routing | Each must simulate the hook: on-chain simulation through the V4Quoter works as is; off-chain simulators need Pawtom's rules, which [`MECHANISM.md`](MECHANISM.md) states exactly |

Until a pool is routed, its flow comes from the app, direct integrations and fillers.

## Routing allowlist checklist

Hooks that return a swap delta need Uniswap's routing allowlist. What it asks for, and where Pawtom shows it:

| Requirement | Pawtom |
|---|---|
| Quote equals settlement | Yes, in the same block, when the quote is simulated at the sender's gas price; at gas price 0 for transactions bidding at or below the 0.1 gwei floor (`test_quoteEqualsSettlement`, `test_priority_quoteAtTheSendersGasPriceEqualsSettlement`, fork test, live logs) |
| No `hookData` needed | Yes: `hookData` is ignored |
| Not upgradeable; no admin over live pools | Yes: no proxy, no `delegatecall`. The owner can set a pool's parameters only **before** it is initialised (`test_setPoolParams_frozenAfterInitialise`) |
| No external dependencies | Yes: no oracle, keeper or off-chain service. The hook calls only the PoolManager |
| Deterministic, bounded behaviour | Yes: momentum ≤ 2 bps and priority ≤ 0.1% of the unspecified amount, both functions of public state and the sender's own gas price, and valid swaps never revert (`testFuzz_randomSequence`) |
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

**Views.** `state(id)` returns `(blockNumber, blockTime, prevTime, uStart, delta, sigmaPerSecond)`. `params(id)` and `defaultParams()` return the parameters. `momentumRates(key)` returns `(upRate, downRate)` for a swap now, `priorityRateFor(key, tip)` the priority rate at a priority fee per gas, and `logPrice(sqrtPriceX96)` converts a price to u. Values are 1e18 fixed point except block numbers, seconds, pips and wei.

## LPs

Positions are ordinary v4 positions minted through the PositionManager. Charges are donated to the liquidity in range at the swap, so they accrue as fees and are collected like fees. A position must be in range when a charged swap trades through it to earn its share: a JIT position added afterwards gets nothing (`test_jitAfterChargeCannotSnipeIt`).
