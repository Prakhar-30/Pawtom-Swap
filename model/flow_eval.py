#!/usr/bin/env python3
"""Judge a charge mechanism on real flow: does it charge the swaps that take value from LPs, and spare the rest?

Ground truth comes from outside the pool. For every real swap of the Unichain v4 ETH/USDC 5 bps pool (30,620 swaps,
Nov 15-18 2026, data/unichain_ethusdc_swaps.csv) the swapper's markout at horizon h is

    markout_h = amount0 * F(t + h) + amount1          (USD; amounts are the swapper's deltas, after the LP fee)

with F Binance's ETH/USDC one-second close, shifted by the trailing one-hour median basis between the pool and
Binance. A positive markout means the swapper gained against fair value and the LPs lost the same amount: the swap was
toxic (informed). A negative markout means it paid LPs more than its price impact was worth: benign (uninformed).

No mechanism sees F. Each one only sees what a hook can see: the pool's own prices, the swap, the block, the time, and
the transaction's priority fee per gas (tx.gasprice - block.basefee), which Unichain's builder orders blocks by.

Reported per mechanism, on a static re-pricing of the observed flow:
- charge on toxic and on benign flow, in bps of each group's volume, and their ratio (discrimination);
- the share of toxic flow's profit the charge recovers for LPs (capture);
- the charge paid by small swaps (< $1k), the closest proxy for retail.

Usage: python3 model/flow_eval.py [--horizon 10]   (writes model/results/flow_eval_h<horizon>.json)
"""
import argparse
import bisect
import csv
import io
import json
import math
import os
import statistics
import zipfile
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
SWAPS = os.path.join(HERE, "data", "unichain_ethusdc_swaps.csv")
META = os.path.join(HERE, "data", "unichain_tx_meta.csv")
OUT = os.path.join(HERE, "results", "flow_eval_h{horizon}.json")
DAYS = ["2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18"]
HORIZONS = (0, 2, 10, 60)


def binance_1s():
    """Binance ETH/USDC one-second closes keyed by unix second."""
    out = {}
    for day in DAYS:
        path = os.path.join(HERE, "data", f"ETHUSDC-1s-{day}.zip")
        with zipfile.ZipFile(path) as z:
            for line in io.TextIOWrapper(z.open(z.namelist()[0])):
                c = line.split(",")
                t = int(c[0])
                t = t // 1000000 if t > 1e14 else t // 1000
                out[t] = float(c[4])
    return out


def fair_at(cex, t):
    """The last close at or before t (a quiet second has no candle)."""
    for k in range(0, 30):
        if t - k in cex:
            return cex[t - k]
    return None


class Swap:
    __slots__ = ("block", "idx", "t", "sender", "a0", "a1", "u0", "u1", "liq", "tx", "frm", "txi", "prio",
                 "vol", "out_usd", "markout", "first_in_block")


def load():
    rows = [r for r in csv.reader(open(SWAPS))]
    meta = {}
    if os.path.exists(META):
        for r in csv.reader(open(META)):
            meta[r[0]] = r
    swaps = []
    u_prev = None
    last_block = None
    for r in rows:
        s = Swap()
        s.block, s.idx, s.t = int(r[0]), int(r[1]), int(r[2])
        s.sender, s.a0, s.a1 = r[3].lower(), int(r[4]), int(r[5])
        s.u1 = 2.0 * math.log(int(r[6]) / 2 ** 96)
        s.liq, s.tx = int(r[7]), r[8]
        s.u0 = s.u1 if u_prev is None else u_prev
        u_prev = s.u1
        m = meta.get(s.tx)
        s.frm = m[1] if m else None
        s.txi = int(m[3]) if m else None
        s.prio = int(m[4]) if m else None
        s.first_in_block = s.block != last_block
        last_block = s.block
        swaps.append(s)
    return swaps


def attach_markouts(swaps, cex):
    """Fair value at each horizon (Binance, shifted by the trailing median pool-Binance basis) and the swapper's
    markout against it."""
    pts = []
    for s in swaps:
        f = fair_at(cex, s.t)
        if f:
            pts.append((s.t, s.u1 - math.log(f * 1e-12)))
    times = [p[0] for p in pts]
    basis_cache = {}

    def basis(t):
        h = t - t % 300
        if h not in basis_cache:
            lo = bisect.bisect_left(times, h - 3600)
            hi = bisect.bisect_left(times, h)
            w = [pts[i][1] for i in range(lo, hi)]
            basis_cache[h] = statistics.median(w) if len(w) >= 50 else None
        return basis_cache[h]

    kept = []
    for s in swaps:
        b = basis(s.t)
        if b is None:
            continue
        price = math.exp(s.u1) * 1e12  # USDC per ETH after the swap
        s.vol = abs(s.a1) / 1e6
        s.out_usd = (s.a0 / 1e18) * price if s.a0 > 0 else s.a1 / 1e6
        s.markout = {}
        ok = True
        for h in HORIZONS:
            f = fair_at(cex, s.t + h)
            if f is None:
                ok = False
                break
            fair = f * math.exp(b)  # in pool terms
            s.markout[h] = (s.a0 / 1e18) * fair + s.a1 / 1e6
        if ok:
            kept.append(s)
    return kept


def evaluate(name, swaps, rate_fn, horizon):
    """rate_fn(swap) -> charge as a fraction of the swap's output (called in order; may keep state).

    LPs can only recover what a toxic swap actually made: a charge above its markout would have stopped the trade, so
    it is counted as `killed` (the arbitrage does not happen and the pool's price is left stale) and recovers nothing.
    """
    tox = [0, 0.0, 0.0, 0.0]  # swaps, volume, charge, profit
    ben = [0, 0.0, 0.0, 0.0]
    small = [0, 0.0, 0.0]
    recovered = 0.0
    killed = [0, 0.0]  # toxic swaps whose charge exceeded their profit, and their volume
    for s in swaps:
        rate = rate_fn(s)
        charge = rate * max(s.out_usd, 0.0)
        m = s.markout[horizon]
        g = tox if m > 0 else ben
        g[0] += 1
        g[1] += s.vol
        g[2] += charge
        g[3] += m
        if m > 0:
            if charge > m:
                killed[0] += 1
                killed[1] += s.vol
            else:
                recovered += charge
        if s.vol < 1000:
            small[0] += 1
            small[1] += s.vol
            small[2] += charge
    tb = 1e4 * tox[2] / tox[1]
    bb = 1e4 * ben[2] / ben[1]
    return {
        "mechanism": name,
        "toxic_bps": tb, "benign_bps": bb, "ratio": tb / bb if bb > 0 else float("inf"),
        "capture": tox[2] / tox[3] if tox[3] > 0 else 0.0,
        "recovered": recovered / tox[3] if tox[3] > 0 else 0.0,
        "killed_share": killed[1] / tox[1] if tox[1] > 0 else 0.0,
        "small_bps": 1e4 * small[2] / small[1],
        "total_charge": tox[2] + ben[2],
        "toxic_profit": tox[3], "toxic_swaps": tox[0], "benign_swaps": ben[0],
        "toxic_volume": tox[1], "benign_volume": ben[1],
    }


def describe(swaps, horizon):
    """What toxic and benign flow look like from inside the pool: the features a hook could use."""
    feats = defaultdict(lambda: defaultdict(list))
    for s in swaps:
        g = "toxic" if s.markout[horizon] > 0 else "benign"
        feats[g]["vol"].append(s.vol)
        if s.prio is not None:
            feats[g]["prio_gwei"].append(s.prio / 1e9)
            feats[g]["txi"].append(s.txi)
        feats[g]["first_in_block"].append(1.0 if s.first_in_block else 0.0)
        feats[g]["move_bps"].append(1e4 * abs(s.u1 - s.u0))
    out = {}
    for g, d in feats.items():
        out[g] = {k: {"median": statistics.median(v), "mean": statistics.fmean(v), "n": len(v)} for k, v in d.items()}
    return out


# --------------------------------------------------------------------------------------------- mechanisms (pluggable)

def flat(rate):
    return lambda s: rate


def pawtom_v6(fee=0.00045, cap=0.004, k_w=1.0, k_z=1.0, window=60, sigma0=0.0007 / math.sqrt(60), alpha=0.005 / 60):
    """The deployed mechanism: 60 s collapse windows, path-averaged away-from-mu kernel."""
    from pawtom_model import away_int
    st = {"mu": None, "last": None, "s2": sigma0 ** 2}
    smin2, smax2 = (sigma0 / 3) ** 2, (sigma0 * 3) ** 2

    def rate(s):
        if st["mu"] is None:
            st["mu"], st["last"] = s.u0, s.t
        if s.t >= st["last"] + window:
            dt = min(s.t - st["last"], 7 * 86400)
            d = s.u0 - st["mu"]
            keep = (1 - alpha) ** dt
            st["s2"] = min(max(keep * st["s2"] + (1 - keep) * min(d * d / dt, 16 * st["s2"]), smin2), smax2)
            st["mu"], st["last"] = s.u0, s.t
        if s.u1 == s.u0:
            return 0.0
        w = k_w * math.sqrt(st["s2"] * window)
        return cap * away_int(s.u0, s.u1, st["mu"], w, k_z * fee) / abs(s.u1 - s.u0)
    return rate


def pawtom_v7(**over):
    """v7 on the real flow, through the hook's own state machine (pawtom_model.PawtomV7). Currency 0 of this pool is
    ETH, so a priority charge is ETH when the output is ETH and USDC (ETH valued at the pool price) otherwise."""
    from pawtom_model import PawtomV7, V7_DEFAULTS
    h = PawtomV7(**dict(V7_DEFAULTS, eth_is=0, **over))

    def rate(s):
        h.begin(s.block, s.t, s.u0, s.liq > 0)
        r = h.momentum_rate(s.t, s.u0, s.u1)
        if s.prio is not None and s.out_usd > 0:
            out_is_eth = s.a0 > 0
            # whole-token price: u1 is ln(USDC raw per wei), so USDC per ETH = e^u1 * 1e12
            charge = h.priority_charge(s.tx, s.prio, s.u1 + math.log(1e12), out_is_eth)
            usd = charge * math.exp(s.u1) * 1e12 if out_is_eth else charge
            r += min(usd / s.out_usd, h.cap_p)
        return r
    return rate


MECHANISMS = {
    "flat 10 bps (reference)": lambda: flat(0.001),
    "Pawtom v6 (deployed)": pawtom_v6,
    "Pawtom v7 momentum only": lambda: pawtom_v7(k_p=0.0),
    "Pawtom v7 (momentum + priority)": pawtom_v7,
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--horizon", type=int, default=10)
    a = ap.parse_args()
    cex = binance_1s()
    swaps = attach_markouts(load(), cex)
    print(f"{len(swaps):,} swaps with markouts; horizon {a.horizon}s")
    results = [evaluate(n, swaps, f(), a.horizon) for n, f in MECHANISMS.items()]
    for r in results:
        print(f"  {r['mechanism']:<44} toxic {r['toxic_bps']:6.2f}  benign {r['benign_bps']:6.2f} bps  "
              f"ratio {r['ratio']:5.2f}  recovered {100 * r['recovered']:5.1f}%  killed {100 * r['killed_share']:5.1f}%  "
              f"small {r['small_bps']:5.2f} bps")
    out = {"horizon": a.horizon, "swaps": len(swaps), "results": results, "features": describe(swaps, a.horizon)}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(out, open(OUT.format(horizon=a.horizon), "w"), indent=2)


if __name__ == "__main__":
    main()
