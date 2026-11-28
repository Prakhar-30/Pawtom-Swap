# Pawtom v8: the mechanism

Full text, with each property linked to the test that checks it: `MECHANISM.md` in the repository, or the MCP
resource `pawtom://mechanism`.

## Measurement, once per block

At the first swap of each block, before it runs, the hook reads the price u = ln P:

```
delta  = u - u_b                        # the last active block's net move (log-price)
sample = min(delta^2 / dt, 16 sigma^2)  # one block counts at most 4 sigma
sigma^2 <- EWMA(sigma^2, sample), clamped to [sigmaMin, sigmaMax]
```

A block is a measurement only if it began and ended with liquidity in range. Every swap in a block faces the same
measurement, so splitting a trade inside a block saves nothing.

## Momentum charge

A swap that continues delta (raises the price after an up-move, lowers it after a down-move) pays, while the
measurement is at most `gap` (60) seconds old:

```
x        = |delta| - z,           z = kZ * fee   (0.111 x 4.5 bps = 0.5 bps)
K(x)     = 1 - exp(-x^2 / 2w^2),  w = kW * sigma (1.1 sigma)
momentum = ceil(cap * K(x) * |unspecified amount|),   cap = 2 bps
```

K is 0 at the dead zone's edge, ~0.39 one width beyond it, 1 beyond ~9 widths. `capPips = 0` turns it off for a pool.

## Priority charge

```
b        = tx.gasprice - block.basefee        (0 if at or below the base fee)
priority = ceil(min(r_p * (b - floor), cap_p) * |unspecified amount|)
           r_p = 10 bps per gwei, floor = 0.1 gwei, cap_p = 0.1%
```

On every swap (not once per transaction, which a dust swap could absorb). `priorityRate = 0` turns it off.

## Settlement

Both charges are taken from the **unspecified** amount (the output of an exact-input swap, the input of an
exact-output swap) through `afterSwapReturnDelta`, donated to in-range LPs in the same swap, with one
`Charged(id, inCurrency0, momentum, priority)` event. If the swap left no liquidity in range, the charge is held and
donated at the next measurement.

## Worked example

ETH/USDC, sigma ~ 0.9 bps/s so w ~ 1 bp. After a block that moved the price +1.5 bps, a swap pushing it further up
pays 0.8 bps on top of the 4.5 bps LP fee; after a +20 bps block, the full 2 bps; a swap against either move pays
4.5 bps. A swap tipping 0.7 gwei pays a further 6 bps.

## Views

`momentumRates(key)` -> (upRate, downRate) for a swap now; `priorityRateFor(key, tip)`; `state(id)`; `params(id)`.
Rates are 1e18 fixed point (1e14 = 1 bp).
