#!/usr/bin/env python3
"""Split-invariance: the same price move made in one swap or split into n swaps within one window.

Pawtom charges cap * avgK * output, with avgK averaged over the swap's price path, so the total over n swaps through
the same prices equals the one-swap charge (proved on-chain by the testFuzz_splitInvariance* tests). A per-swap
surcharge measured from a fixed anchor (as in an Ekubo MEVCapture-style linear surcharge) charges each swap by its
own end point, so early pieces pay less and splitting cuts the total, by up to half for a fine split.

Usage: python3 model/split_invariance.py   (prints the table; model/figures.py draws the chart)
"""
import math

from backtest import Pool

P0 = 3000.0
MOVE_BPS = 40.0


def totals(n, move_bps=MOVE_BPS):
    """Total charge (USD) over n equal price steps of one window, for Pawtom and the linear anchor surcharge."""
    out = {}
    for name, kwargs in (("pawtom", dict(cap=0.004)), ("linear", dict(mech="linear"))):
        pool = Pool(name, 0.00045, P0, **kwargs)
        pool.touch(0)  # opens the window: mu / the anchor = the current price
        s_end = pool.s * math.exp(move_bps / 2e4)
        total = 0.0
        for i in range(1, n + 1):
            s1 = pool.s + (s_end - pool.s) / (n - i + 1)
            _, _, ch = pool.quote_buy_eth_to(s1)  # charge in ETH, the output
            total += ch * P0
            pool.s = s1
        out[name] = total
    return out


def series(ns=range(1, 21)):
    base = totals(1)
    return [(n, totals(n)["pawtom"] / base["pawtom"], totals(n)["linear"] / base["linear"]) for n in ns]


if __name__ == "__main__":
    one = totals(1)
    print(f"+{MOVE_BPS:g} bps in one swap: Pawtom {one['pawtom']:.2f} USD, linear anchor surcharge {one['linear']:.2f} USD")
    print(" n  Pawtom/one-swap  linear/one-swap")
    for n, a, b in series():
        print(f"{n:2d}  {a:15.6f}  {b:15.4f}")
