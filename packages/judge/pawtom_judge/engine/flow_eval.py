#!/usr/bin/env python3
"""Judge a charge mechanism on real flow: does it charge the swaps that take value from LPs, and spare the rest?

Ground truth comes from outside the pool. For every real swap of a pool (a dataset in flow_data.py; by default the
dev span, Unichain ETH/USDC 5 bps, Nov 15-18 2026) the swapper's markout at horizon h is

    markout_h = base * F(t + h) + quote          (in quote units, ~USD; amounts are the swapper's deltas)

with F the reference exchange's one-second close (Binance), shifted by the trailing one-hour median basis between the
pool and that exchange. A positive markout means the swapper gained against fair value and the LPs lost the same
amount: the swap was toxic (informed). A negative markout means it paid LPs more than its price impact was worth:
benign (uninformed).

No mechanism sees F. Each one only sees what a hook can see: the pool's own prices, the swap, the block, the time, and
the transaction's priority fee per gas (tx.gasprice - block.basefee), which Unichain's builder orders blocks by.

Reported per mechanism, on a static re-pricing of the observed flow:
- charge on toxic and on benign flow, in bps of each group's volume, and their ratio (discrimination);
- the share of toxic profit the charge recovers for LPs, and the share of toxic volume it prices out (a charge above
  the swap's profit: that arbitrage would not happen, and the pool's price would stay stale);
- the charge paid by small swaps (< $1k), the closest proxy for retail;
- AUC: the chance that a random toxic dollar is charged a higher rate than a random benign dollar (0.5 = blind),
  which measures discrimination independently of how much is charged;
- with --bootstrap N, 90% intervals from resampling whole hours (keeps the within-hour dependence of real flow).

Usage:
  python3 model/flow_eval.py [--horizon 10]                       dev span (writes model/results/flow_eval_h<h>.json)
  python3 model/flow_eval.py --dataset unichain-ethusdc-nov19 --bootstrap 1000
"""
import argparse
import bisect
import csv
import io
import json
import math
import os
import random
import statistics
import zipfile
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "results", "flow_eval_h{horizon}.json")
OUT_DATASET = os.path.join(HERE, "results", "flows", "{name}_h{horizon}.json")
HORIZONS = (0, 2, 10, 60)
DEV = "unichain-ethusdc-nov15"


# ----------------------------------------------------------------------------------------------------- the data

class Dataset:
    """Where a dataset's files are and how to read its pool. The dev span keeps its original paths."""

    def __init__(self, name):
        import flow_data
        self.spec = flow_data.spec(name)
        self.name = name
        s = self.spec
        if name == DEV:
            self.swaps = os.path.join(HERE, "data", "unichain_ethusdc_swaps.csv")
            self.meta = os.path.join(HERE, "data", "unichain_tx_meta.csv")
            self.binance = [os.path.join(HERE, "data", f"ETHUSDC-1s-{d}.zip") for d in s["days"]]
            self.binance_past = []
        else:
            self.swaps = os.path.join(s["dir"], "swaps.csv")
            self.meta = os.path.join(s["dir"], "meta.csv")
            days = flow_data.binance_days(s)
            past, span = days[:len(days) - len(s["days"])], s["days"]
            self.binance = [os.path.join(flow_data.BINANCE, f"{s['symbol']}-1s-{d}.zip") for d in span]
            self.binance_past = [os.path.join(flow_data.BINANCE, f"{s['symbol']}-1s-{d}.zip") for d in past]
        # A cross pair's quote (e.g. WBTC) is valued in dollars at a second reference, so sizes are in USD.
        q = s.get("quote_usd")
        self.quote_usd = [os.path.join(flow_data.BINANCE, f"{q}-1s-{d}.zip") for d in s["days"]] if q else None
        self.dec0, self.dec1 = s["dec"]
        self.base, self.eth = s["base"], s["eth"]
        # Pawtom undercuts the pool it would replace by 10%: 4.5 bps on a 5 bps pool, as on the dev span.
        self.pawtom_fee = round(0.9 * s["fee"], 8)

    def price(self, u_raw):
        """Quote per base, whole units, from u = ln(token1 raw per token0 raw)."""
        p = math.exp(u_raw + (self.dec0 - self.dec1) * math.log(10))  # token1 per token0, whole units
        return p if self.base == 0 else 1.0 / p


def read_binance(paths):
    """One-second closes keyed by unix second."""
    out = {}
    for path in paths:
        with zipfile.ZipFile(path) as z:
            for line in io.TextIOWrapper(z.open(z.namelist()[0])):
                c = line.split(",")
                t = int(c[0])
                t = t // 1000000 if t > 1e14 else t // 1000
                out[t] = float(c[4])
    return out


def robust_sigma(cex):
    """Per-second volatility from one-minute log returns: 1.4826 x the median absolute return, / sqrt(60)."""
    ts = sorted(t for t in cex if t % 60 == 0)
    rets = [math.log(cex[b] / cex[a]) for a, b in zip(ts, ts[1:]) if b - a == 60]
    return 1.4826 * statistics.median(abs(r) for r in rets) / math.sqrt(60.0)


def fair_at(cex, t):
    """The last close at or before t (a quiet second has no candle)."""
    for k in range(0, 30):
        if t - k in cex:
            return cex[t - k]
    return None


class Swap:
    __slots__ = ("block", "idx", "t", "sender", "a0", "a1", "u0", "u1", "liq", "tx", "frm", "txi", "prio", "lp_fee",
                 "base_amt", "quote_amt", "price", "vol", "out_q", "out_usd", "out_token", "markout", "first_in_block")


def load(ds):
    meta = {}
    if os.path.exists(ds.meta):
        for r in csv.reader(open(ds.meta)):
            meta[r[0]] = r
    swaps = []
    u_prev = None
    last_block = None
    for r in csv.reader(open(ds.swaps)):
        s = Swap()
        s.block, s.idx, s.t = int(r[0]), int(r[1]), int(r[2])
        s.sender, s.a0, s.a1 = r[3].lower(), int(r[4]), int(r[5])
        s.u1 = 2.0 * math.log(int(r[6]) / 2 ** 96)
        s.liq, s.tx = int(r[7]), r[8]
        s.lp_fee = int(r[9]) / 1e6 if len(r) > 9 else None
        s.u0 = s.u1 if u_prev is None else u_prev
        u_prev = s.u1
        m = meta.get(s.tx)
        s.frm = m[1] if m else None
        s.txi = int(m[3]) if m else None
        s.prio = int(m[4]) if m else None
        s.first_in_block = s.block != last_block
        last_block = s.block
        a = (s.a0 / 10 ** ds.dec0, s.a1 / 10 ** ds.dec1)
        s.base_amt, s.quote_amt = a[ds.base], a[1 - ds.base]
        s.out_token = 0 if s.a0 > 0 else 1
        swaps.append(s)
    return swaps


def attach_markouts(swaps, cex, ds, usd=None):
    """Fair value at each horizon (the reference close, shifted by the trailing median pool-reference basis) and the
    swapper's markout against it. Sizes and markouts are in quote units, times the quote's dollar price when the
    quote is not a dollar stablecoin (`usd`: its one-second closes)."""
    pts = []
    for s in swaps:
        s.price = ds.price(s.u1)
        f = fair_at(cex, s.t)
        if f:
            pts.append((s.t, math.log(s.price / f)))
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
        k = 1.0
        if usd is not None:
            k = fair_at(usd, s.t)
            if k is None:
                continue
        s.vol = abs(s.quote_amt) * k
        s.out_q = s.base_amt * s.price if s.base_amt > 0 else s.quote_amt
        s.out_usd = s.out_q * k
        s.markout = {}
        ok = True
        for h in HORIZONS:
            f = fair_at(cex, s.t + h)
            if f is None:
                ok = False
                break
            s.markout[h] = (s.base_amt * f * math.exp(b) + s.quote_amt) * k
        if ok:
            kept.append(s)
    return kept


# ------------------------------------------------------------------------------------------------------ the judge

def charges(swaps, rate_fn):
    """The mechanism's charge on each swap, in quote units (rate_fn is called in order and may keep state)."""
    return [rate_fn(s) * max(s.out_usd, 0.0) for s in swaps]


def summarize(swaps, ch, horizon, idx=None):
    """The judge's metrics over the swaps at positions idx (all when None)."""
    tox = [0, 0.0, 0.0, 0.0]  # swaps, volume, charge, profit
    ben = [0, 0.0, 0.0, 0.0]
    small = [0, 0.0, 0.0]
    recovered = 0.0
    killed = [0, 0.0]
    for i in (range(len(swaps)) if idx is None else idx):
        s, c = swaps[i], ch[i]
        m = s.markout[horizon]
        g = tox if m > 0 else ben
        g[0] += 1
        g[1] += s.vol
        g[2] += c
        g[3] += m
        if m > 0:
            # LPs can only recover what a toxic swap made: a charge above its markout stops the trade (killed).
            if c > m:
                killed[0] += 1
                killed[1] += s.vol
            else:
                recovered += c
        if s.vol < 1000:
            small[0] += 1
            small[1] += s.vol
            small[2] += c
    tb = 1e4 * tox[2] / tox[1] if tox[1] else 0.0
    bb = 1e4 * ben[2] / ben[1] if ben[1] else 0.0
    return {
        "toxic_bps": tb, "benign_bps": bb, "ratio": tb / bb if bb > 0 else float("inf"),
        "capture": tox[2] / tox[3] if tox[3] > 0 else 0.0,
        "recovered": recovered / tox[3] if tox[3] > 0 else 0.0,
        "killed_share": killed[1] / tox[1] if tox[1] > 0 else 0.0,
        "small_bps": 1e4 * small[2] / small[1] if small[1] else 0.0,
        "total_charge": tox[2] + ben[2],
        "toxic_profit": tox[3], "toxic_swaps": tox[0], "benign_swaps": ben[0],
        "toxic_volume": tox[1], "benign_volume": ben[1],
    }


def auc(swaps, ch, horizon):
    """Dollar-weighted AUC of the charge rate as a score for 'toxic': P(rate_toxic > rate_benign), ties count half."""
    tox, ben = defaultdict(float), defaultdict(float)
    for s, c in zip(swaps, ch):
        if s.vol <= 0:
            continue
        r = round(c / s.out_usd, 12) if s.out_usd > 0 else 0.0  # the rate charged on the output
        (tox if s.markout[horizon] > 0 else ben)[r] += s.vol
    T, B = sum(tox.values()), sum(ben.values())
    if not T or not B:
        return float("nan")
    acc, below = 0.0, 0.0
    for r in sorted(set(tox) | set(ben)):
        acc += tox.get(r, 0.0) * (below + 0.5 * ben.get(r, 0.0))
        below += ben.get(r, 0.0)
    return acc / (T * B)


def bootstrap(swaps, ch, horizon, n, seed=7, keys=("ratio", "recovered", "killed_share", "small_bps")):
    """90% intervals from resampling whole hours with replacement."""
    hours = defaultdict(list)
    for i, s in enumerate(swaps):
        hours[s.t // 3600].append(i)
    groups = list(hours.values())
    rng = random.Random(seed)
    draws = defaultdict(list)
    for _ in range(n):
        idx = [i for _ in groups for i in rng.choice(groups)]
        m = summarize(swaps, ch, horizon, idx)
        for k in keys:
            draws[k].append(m[k])
    out = {}
    for k, v in draws.items():
        v.sort()
        out[k] = (v[int(0.05 * n)], v[int(0.95 * n) - 1])
    return out


def evaluate(name, swaps, rate_fn, horizon):
    ch = charges(swaps, rate_fn)
    return dict(mechanism=name, **summarize(swaps, ch, horizon))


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
    """The previous design: 60 s collapse windows, path-averaged away-from-mu kernel."""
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


def v7_params(ds, sigma0=None, **over):
    """V7_DEFAULTS for this pool: the dead zone's fee is the pool's Pawtom fee, sigma0 the pair's (the clamp keeps
    the defaults' sigma0/3 .. 3 sigma0 band around it), and the priority charge is off without an ETH side."""
    from pawtom_model import V7_DEFAULTS
    p = dict(V7_DEFAULTS, fee=ds.pawtom_fee, eth_is=ds.eth)
    if sigma0 is not None:
        p.update(sigma0=sigma0, sigma_min=sigma0 / 3, sigma_max=sigma0 * 3)
    if ds.eth is None:
        p.update(k_p=0.0)
    p.update(over)
    return p


def pawtom_v7(ds, **params):
    """v7 on the real flow, through the hook's own state machine (pawtom_model.PawtomV7). The priority charge is
    priced in ETH and converted at the pool price into the unspecified (here: output) currency."""
    from pawtom_model import PawtomV7
    h = PawtomV7(**params)
    whole = (ds.dec0 - ds.dec1) * math.log(10)

    def rate(s):
        h.begin(s.block, s.t, s.u0, s.liq > 0)
        r = h.momentum_rate(s.t, s.u0, s.u1)
        if h.k_p and s.prio is not None and s.out_usd > 0:
            out_is_eth = s.out_token == ds.eth
            charge = h.priority_charge(s.tx, s.prio, s.u1 + whole, out_is_eth)  # output-token whole units
            in_quote = charge * s.price if s.out_token == ds.base else charge
            r += min(in_quote / s.out_q, h.cap_p)
        return r
    return rate


def pawtom_v8(ds, rate_per_gwei=0.001, cap_p=0.001, floor=1e8, **params):
    """The v8 candidate (PREREGISTRATION.md, amendment 3): v7's momentum charge, plus a priority charge that is a rate
    of the output, rate_per_gwei per gwei of tip above the floor, capped at cap_p, on every swap. Needs no ETH side."""
    from pawtom_model import PawtomV7
    h = PawtomV7(**dict(params, k_p=0.0, floor=floor, cap_p=cap_p, prio_rate=rate_per_gwei / 1e9))

    def rate(s):
        h.begin(s.block, s.t, s.u0, s.liq > 0)
        return h.momentum_rate(s.t, s.u0, s.u1) + (h.priority_rate(s.prio) if s.prio is not None else 0.0)
    return rate


def mechanisms(ds, sigma0):
    out = {"flat 10 bps (reference)": lambda: flat(0.001)}
    if ds.name == DEV or ds.spec["pool"] == "unichain-ethusdc-5":
        out["Pawtom v6 (deployed)"] = pawtom_v6
    out["Pawtom v7 momentum only"] = lambda: pawtom_v7(ds, **v7_params(ds, sigma0, k_p=0.0))
    if ds.eth is not None:
        out["Pawtom v7 (momentum + priority)"] = lambda: pawtom_v7(ds, **v7_params(ds, sigma0))
    if os.path.exists(ds.meta):
        out["Pawtom v8 candidate (priority rate)"] = lambda: pawtom_v8(ds, **v7_params(ds, sigma0, k_p=0.0))
    if ds.spec["pool"] == "ethereum-volatilepair-ethusdc":
        # PREREGISTRATION.md amendment 4: the fee each swap actually paid, and its part above the week's floor.
        floor = min(s.lp_fee for s in load(ds))
        out["VolatilePair, actual fee"] = lambda: (lambda s: s.lp_fee)
        out["VolatilePair, above its floor"] = lambda: (lambda s: s.lp_fee - floor)
        out["Pawtom v8 on VolatilePair's floor"] = lambda: (
            lambda f=pawtom_v8(ds, **v7_params(ds, sigma0, k_p=0.0)): (lambda s: floor + f(s)))()
        out["Pawtom v8, momentum only (no priority)"] = lambda: pawtom_v7(ds, **v7_params(ds, sigma0, k_p=0.0))
    return out


def prepare(name):
    """The dataset, its swaps with markouts, and sigma0 for v7 (ETH/USDC: the defaults; other pairs: the fixed rule
    on the seven days of reference prices before the span)."""
    ds = Dataset(name)
    cex = read_binance(ds.binance)
    usd = read_binance(ds.quote_usd) if ds.quote_usd else None
    swaps = attach_markouts(load(ds), cex, ds, usd)
    sigma0 = None
    if ds.spec["pool"] != "unichain-ethusdc-5" and ds.binance_past:
        sigma0 = robust_sigma(read_binance(ds.binance_past))
    return ds, swaps, sigma0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--horizon", type=int, default=10)
    ap.add_argument("--dataset", default=DEV)
    ap.add_argument("--bootstrap", type=int, default=0, help="hour-block bootstrap draws for 90%% intervals")
    a = ap.parse_args()
    ds, swaps, sigma0 = prepare(a.dataset)
    print(f"{ds.spec['label']}, {ds.spec['days'][0]}..{ds.spec['days'][-1]}: {len(swaps):,} swaps with markouts; "
          f"horizon {a.horizon}s" + (f"; sigma0 {sigma0 * math.sqrt(60) * 1e4:.2f} bps/min (past week)" if sigma0 else ""))
    results = []
    for n, f in mechanisms(ds, sigma0).items():
        ch = charges(swaps, f())
        r = dict(mechanism=n, **summarize(swaps, ch, a.horizon), auc=auc(swaps, ch, a.horizon))
        if a.bootstrap:
            r["ci90"] = bootstrap(swaps, ch, a.horizon, a.bootstrap)
        results.append(r)
        ci = r.get("ci90", {}).get("ratio")
        print(f"  {n:<36} toxic {r['toxic_bps']:5.2f}  benign {r['benign_bps']:5.2f} bps  ratio {r['ratio']:5.2f}"
              + (f" [{ci[0]:.2f}, {ci[1]:.2f}]" if ci else "")
              + f"  AUC {r['auc']:.3f}  recovered {100 * r['recovered']:5.1f}%  killed {100 * r['killed_share']:5.1f}%"
              f"  small {r['small_bps']:5.2f} bps")
    out = {"dataset": ds.name, "horizon": a.horizon, "swaps": len(swaps), "sigma0": sigma0, "results": results,
           "features": describe(swaps, a.horizon)}
    path = OUT.format(horizon=a.horizon) if ds.name == DEV and not a.bootstrap else \
        OUT_DATASET.format(name=ds.name, horizon=a.horizon)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(out, open(path, "w"), indent=2)


if __name__ == "__main__":
    main()
