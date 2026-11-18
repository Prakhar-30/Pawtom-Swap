# Integrating Pawtom

For routers, aggregators, indexers and LPs. Pawtom is a Uniswap v4 hook on ordinary concentrated liquidity: a Pawtom pool is a normal v4 pool with a static LP fee, plus a collapse charge on the part of a swap that moves the price away from the last measurement. [`MECHANISM.md`](MECHANISM.md) has the exact formulas.

## Addresses (Unichain Sepolia, chain 1301)

| | Address |
|---|---|
| PawtomHook v6 (latest code, gas-optimised) | [`0x4c252FC4735909D935e1BdD29C82ab3E130510c4`](https://unichain-sepolia.blockscout.com/address/0x4c252FC4735909D935e1BdD29C82ab3E130510c4) |
| PoolManager (canonical) | `0x00B036B58a818B1BC34d502D3fE730Db729e62AC` |
| V4Quoter (canonical) | `0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472` |
| Test USDC (6 decimals) / WETH (18 decimals) | `0x577CC3ab9650832658029E3C9dd051A035f8eD23` / `0x6e28800a4f656E30C03B3d26cF097C624a3932B1` |

The default pool key is `(currency0, currency1, fee = 450, tickSpacing = 10, hooks = PawtomHook)`. Older deployments are listed in [`deployments/unichain-sepolia`](deployments/unichain-sepolia/README.md).

## Routers and aggregators

**Quoting.** Use the canonical `V4Quoter` (`quoteExactInputSingle` / `quoteExactOutputSingle`, or the multi-hop variants). It simulates the hook, so the quote includes the charge, and it equals settlement to the wei in the same block (`test_quoteEqualsSettlement_exactIn`, `test_quoteEqualsSettlement_exactOut`, and live on every swap in the deployment logs).

**Slippage.** Allow a normal tolerance; never set `amountOutMin` to the quote exactly. When a pool's window closed long ago, the next swap's collapse folds the idle time into σ, so a charged quote drifts down by about 2e-6 of the output per minute (PWT-12). Uncharged swaps never drift.

**Swap parameters.** There is no `hookData`, and none is read. Exact input and exact output both work, in either direction, and so does native ETH as currency0. The charge is taken in the **unspecified** currency: an exact-input swap receives less output, and an exact-output swap pays more input. It never exceeds `capPips` (40 bps by default) of that amount.

**Gas.** On top of a plain v4 swap: 15.4k for a swap inside the dead zone, 24.1k for the first swap of a window, and 29.6k for a later charged swap (measured with cold storage, and the same on a fork of the live deployment).

**Splitting.** Splitting an order within a window does not lower the total charge (`testFuzz_splitInvariance*`), so there is nothing to gain by splitting against a Pawtom pool.

## Routing allowlist checklist

Hooks that return a swap delta need Uniswap's routing allowlist. What it asks for, and where Pawtom shows it:

| Requirement | Pawtom |
|---|---|
| Quote equals settlement | Yes: the V4Quoter result equals settlement to the wei in the same block (tests above, live logs) |
| No `hookData` needed | Yes: `hookData` is ignored |
| Not upgradeable; no admin over live pools | Yes: no proxy, no `delegatecall`. The owner can set a pool's parameters only **before** it is initialised (`test_setPoolParams_frozenAfterInitialise`) |
| No external dependencies | Yes: no oracle, keeper or off-chain service. The hook calls only the PoolManager |
| Deterministic, bounded behaviour | Yes: the charge is between 0 and the cap (`testFuzz_boundsExactIn`, `testFuzz_boundsExactOut`), and valid swaps never revert (`testFuzz_randomSequenceNeverReverts`) |
| Source verified | Yes, on Blockscout |

## Indexers

Pawtom emits no per-swap charge event; the PoolManager's events already carry the charge.

| Event | Emitter | Meaning |
|---|---|---|
| `Swap(id, sender, amount0, amount1, sqrtPriceX96, liquidity, tick, fee)` | PoolManager | The swap, **before** the charge. `sender` is the router or contract that called the PoolManager |
| `Donate(id, sender, amount0, amount1)` with `sender == hook` | PoolManager | **A charge donated to in-range LPs in that swap** (amounts in the unspecified currency), or held charges paid out at a collapse (see `Donated`) |
| `ChargeHeld(id, amount0, amount1)` | hook | A charge held because the swap left no liquidity in range |
| `Donated(id, amount0, amount1)` | hook | Held charges donated at a collapse; it is followed by a PoolManager `Donate` with the same amounts |
| `Collapse(id, muC, sigmaPerSecond, interval)` | hook | A new window: the reference log-price, σ per second (1e18) and the window in seconds |
| `PoolParamsSet(id, params)` | hook | The owner set a pool's own parameters before initialisation |

**Charge per swap** = the PoolManager's `Donate` amounts with `sender == hook` in that transaction, plus `ChargeHeld`, minus the hook's `Donated`. **avgK** = charge / (cap × |unspecified|), where |unspecified| is the output side of the `Swap` event for an exact-input swap. [`model/verify_replay.py`](model/verify_replay.py) and [`script/live/pawtom_live.py`](script/live/pawtom_live.py) implement this, and still read the `CollapseCharge` event of hooks v1–v4.

**Views.** `state(id)` returns `(lastCollapse, interval, muC, sigma2)`. `params(id)` and `defaultParams()` return the parameters. `widths(key)` returns the current packet width w and dead zone z, and `logPrice(sqrtPriceX96)` converts a price to u. All values are 1e18 fixed point except seconds and pips.

## LPs

Positions are ordinary v4 positions minted through the PositionManager. Charges are donated to the liquidity in range at the swap, so they accrue as fees and are collected like fees. A position must be in range when a charged swap trades through it to earn its share: a JIT position added afterwards gets nothing (`test_jitAfterChargeCannotSnipeIt`).
