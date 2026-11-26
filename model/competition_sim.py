#!/usr/bin/env python3
"""Does Pawtom leave its LPs better off when it competes for routed flow?

Two pools of equal in-range liquidity trade the same pair on the same real price path (Binance ETH/USDC one-second
closes, Nov 19-25 2026). One is a plain 5 bps pool, the rival; the other is the pool under test. Retail orders arrive
at random and are routed whole to whichever pool returns more (a router quotes both, charges included). Arbitrageurs
trade each pool towards the exchange price whenever it pays, competitively (strategic_arb.py's model, priority
included). The rival's LPs are the benchmark: per dollar of capital, does the pool under test earn more?

Markets: plain 5 bps vs plain 5 bps (status quo), vs plain 4.5 bps (undercutting alone), vs Pawtom v7 momentum and
Pawtom v8 at 4.5 bps (undercut plus charges) and at 5 bps (charges alone). Retail volume is swept, because it is the
unknown that decides whether undercutting pays.

Usage: python3 model/competition_sim.py            synthetic retail, swept (writes results/competition_sim.json)
       python3 model/competition_sim.py --replay   real order flow of three weeks (results/competition_replay.json)
"""
import json
import math
import os
import random

import strategic_arb as sa
from pawtom_model import V7_DEFAULTS

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "results", "competition_sim.json")


def make(kind, price):
    if kind == "plain 5 bps":
        return sa.Pool(price, 0.0005)
    if kind == "plain 4.5 bps":
        return sa.Pool(price, 0.00045)
    fee = 0.0005 if kind.endswith("at 5 bps") else 0.00045
    prio = (0.001, 0.001, 0.1) if kind.startswith("Pawtom v8") else None
    return sa.Pool(price, fee, pawtom=dict(V7_DEFAULTS, fee=fee, k_p=0.0), priority=prio)


def quote(pool, F, usd, up, t):
    """What a retail order of `usd` would receive (USD at F) from this pool, without trading."""
    pool.begin(t)
    r = pool.momentum(t, up)
    f, s = pool.fee, pool.s
    if up:
        s_new = s + usd * (1 - f) / sa.L
        return sa.L * (1 / s - 1 / s_new) * (1 - r) * F
    x_in = usd / F
    s_new = 1.0 / (1.0 / s + x_in * (1 - f) / sa.L)
    return sa.L * (s - s_new) * (1 - r)


def arb(pool, F, t):
    pool.begin(t)
    up = F > pool.s ** 2
    r = pool.momentum(t, up)
    s_new = pool.target(F, up, r)
    if not ((s_new > pool.s) if up else (s_new < pool.s)):
        return
    gas = sa.GAS_UNITS * sa.BASE_FEE_GWEI * 1e-9 * F
    state = (pool.s, pool.lp, pool.charges)
    profit, out_usd, _ = pool.trade(F, up, s_new, r)
    if profit < gas + sa.MIN_PROFIT:
        pool.s, pool.lp, pool.charges = state
        return
    to_lps = sa.priority_to_lps(pool, sa.PSI * profit, out_usd, F)
    pool.lp += to_lps
    pool.charges += to_lps


def run(path, test_kind, retail_rate, seed=5):
    rng = random.Random(seed)
    rival, test = make("plain 5 bps", path[0][1]), make(test_kind, path[0][1])
    won = [0, 0.0]
    total = 0.0
    for t, F in path:
        arb(rival, F, t)
        arb(test, F, t)
        if rng.random() < retail_rate:
            usd = sa.RETAIL_MEDIAN * math.exp(sa.RETAIL_SIGMA * rng.gauss(0, 1))
            up = rng.random() < 0.5
            qt, qr = quote(test, F, usd, up, t), quote(rival, F, usd, up, t)
            if abs(qt - qr) <= 1e-9 * max(qt, qr):  # a tie: either pool, at random
                pick = test if rng.random() < 0.5 else rival
            else:
                pick = test if qt > qr else rival
            pick.retail(F, usd, up, t)
            total += usd
            if pick is test:
                won[0] += 1
                won[1] += usd
    return {"test": test_kind, "retail_rate": retail_rate,
            "rival_lp_usd": round(rival.lp, 2), "test_lp_usd": round(test.lp, 2),
            "test_vs_rival_pct": round(100 * (test.lp - rival.lp) / abs(rival.lp), 2) if rival.lp else None,
            "test_retail_share_pct": round(100 * won[1] / total, 1) if total else 0.0,
            "test_charges_usd": round(test.charges, 2)}


def main():
    path = sa.price_path()
    out = []
    kinds = ["plain 5 bps", "plain 4.5 bps", "Pawtom v7 momentum", "Pawtom v8", "Pawtom v8 at 5 bps"]
    for rate in (0.05, 0.1, 0.2, 0.4):
        print(f"retail {rate} orders/s:")
        for k in kinds:
            r = run(path, k, rate)
            out.append(r)
            print(f"  vs {k:<20} test LPs ${r['test_lp_usd']:>9,.0f}  rival ${r['rival_lp_usd']:>9,.0f}  "
                  f"test - rival {r['test_vs_rival_pct']:+6.1f}%  retail share {r['test_retail_share_pct']:5.1f}%  "
                  f"charges ${r['test_charges_usd']:>6,.0f}")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump({"results": out}, open(OUT, "w"), indent=2)


if __name__ == "__main__" and "--replay" not in __import__("sys").argv:
    main()


# ------------------------------------------------------------------------------------- real order flow, routed

def run_replay(test_kind, horizon=10, seed=5, kinds=None, dataset="unichain-ethusdc-nov19"):
    """Real order flow only. Each pool holds half the real liquidity, so the two together are as deep as the real
    pool, and the real swaps (arbitrage included) are routed between them by quote: no synthetic arbitrage, so the
    flow's own information is all there is. Every order is scored against the exchange price `horizon` seconds later."""
    import flow_eval as fe
    rng = random.Random(seed)
    ds, swaps, _ = fe.prepare(dataset)
    cex = fe.read_binance(ds.binance)
    full_L = sa.L
    sa.L = full_L / 2
    try:
        mk = kinds or make
        p0 = swaps[0].price
        rival, test = mk("plain 5 bps", p0), mk(test_kind, p0)
        res = {id(rival): [0.0, 0.0, 0.0], id(test): [0.0, 0.0, 0.0]}  # LP at horizon, volume, charges
        for s in swaps:
            usd, up = s.vol, s.quote_amt < 0
            if usd <= 0:
                continue
            F = s.price  # the order's own execution reference: the real pool's price after it
            Fh = fe.fair_at(cex, s.t + horizon)
            if Fh is None:
                continue
            Fh *= math.exp(math.log(s.price / (fe.fair_at(cex, s.t) or s.price)))  # keep the pool-exchange basis
            qt, qr = quote(test, F, usd, up, s.t), quote(rival, F, usd, up, s.t)
            pick = (test if rng.random() < 0.5 else rival) if abs(qt - qr) <= 1e-9 * max(qt, qr) else (test if qt > qr else rival)
            c0 = pick.charges
            pick.begin(s.t)
            r = pick.momentum(s.t, up)
            prio = 0.0
            if pick.priority and s.prio is not None and s.prio > pick.priority[2] * 1e9:
                prio = min(pick.priority[1], pick.priority[0] * (s.prio - pick.priority[2] * 1e9) / 1e9)
            f, sp = pick.fee, pick.s
            if up:
                s_new = sp + usd * (1 - f) / sa.L
                x_out = sa.L * (1 / sp - 1 / s_new) * (1 - r - prio)
                gain_h = x_out * Fh - usd
            else:
                x_in = usd / F
                s_new = 1.0 / (1.0 / sp + x_in * (1 - f) / sa.L)
                y_out = sa.L * (sp - s_new) * (1 - r - prio)
                gain_h = y_out - x_in * Fh
            charge = (r + prio) * (sa.L * ((1 / sp - 1 / s_new) * Fh if up else (sp - s_new)))
            pick.s = s_new
            res[id(pick)][0] -= gain_h
            res[id(pick)][1] += usd
            res[id(pick)][2] += charge
        tr, rr = res[id(test)], res[id(rival)]
        return {"test": test_kind, "horizon": horizon, "test_lp_usd": round(tr[0], 2), "rival_lp_usd": round(rr[0], 2),
                "test_minus_rival_usd": round(tr[0] - rr[0], 2), "test_share_pct": round(100 * tr[1] / (tr[1] + rr[1]), 1),
                "test_charges_usd": round(tr[2], 2)}
    finally:
        sa.L = full_L


VARIANTS = {  # all at the rival's 5 bps fee, so only the charges differ
    "plain 5 bps": None,
    "momentum only": (0.0002, False),
    "priority only": (0.0, True),
    "Pawtom v8": (0.0002, True),
}


def make_variant(kind, price):
    v = VARIANTS.get(kind)
    if v is None:
        return make(kind, price)
    cap, prio = v
    return sa.Pool(price, 0.0005, pawtom=dict(V7_DEFAULTS, fee=0.0005, cap_m=cap, k_p=0.0),
                   priority=(0.001, 0.001, 0.1) if prio else None)


def main_replay(seeds=8):
    """Every variant against a plain 5 bps rival, on each out-of-sample ETH/USDC week, over several routing seeds
    (ties between equal quotes are broken at random, which is where the noise comes from)."""
    import statistics
    out = []
    for ds in ("unichain-ethusdc-nov01", "unichain-ethusdc-nov08", "unichain-ethusdc-nov19"):
        print(ds)
        for k in VARIANTS:
            d = [run_replay(k, horizon=10, seed=sd, kinds=make_variant, dataset=ds)["test_minus_rival_usd"]
                 for sd in range(1, seeds + 1)]
            row = {"dataset": ds, "test": k, "seeds": seeds, "mean_usd": round(statistics.fmean(d), 2),
                   "sd_usd": round(statistics.stdev(d), 2), "min_usd": min(d), "max_usd": max(d)}
            out.append(row)
            print(f"   {k:<14} test LPs - rival LPs, a week: mean ${row['mean_usd']:+8,.0f}  sd ${row['sd_usd']:6,.0f}"
                  f"  [{row['min_usd']:+,.0f} .. {row['max_usd']:+,.0f}]")
    json.dump({"horizon": 10, "results": out}, open(os.path.join(HERE, "results", "competition_replay.json"), "w"),
              indent=2)


if __name__ == "__main__" and len(__import__("sys").argv) > 1 and __import__("sys").argv[1] == "--replay":
    main_replay()
