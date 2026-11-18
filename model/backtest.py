#!/usr/bin/env python3
"""Six-year competition backtest of the Pawtom hook on real ETH/USDT minute prices.

Method (after the product overview, section 3.2):
  * Pools are constant-product with equal LP capital, concentrated 40x around the price (virtual reserves = 40x
    capital, re-centred); LP fees and collapse charges accrue outside the curve (as in Uniswap v4: fees are not
    compounded, charges are donated).
  * Every minute, one CEX-DEX arbitrage per pool trades against the Binance close. On a plain pool it pushes the
    price to the no-arbitrage band p(1-f) .. p/(1-f); on the Pawtom pool it picks the size that maximises its profit
    after the collapse charge.
  * Retail orders of 0.02% of pool value, Poisson with intensity scaled by Binance volume (one per minute on
    average), random direction, routed to whichever pool quotes the better output.
  * Experiment A: Pawtom (4.5 bps + charge) vs a plain 5 bps rival. Experiment B (control): plain 4.5 bps vs the
    same rival, so A - B is what the collapse charge adds beyond undercutting the rival's fee. Experiment C (status
    quo): a second plain 5 bps pool vs the same rival, i.e. the market without Pawtom.
  * The collapse window is the minute (the backtest's measurement), sigma is an EWMA per window, as in the hook.

LP P&L is marked to the CEX price at each trade: what the pool receives minus what it pays out, fees and charges
included. Summed as a fraction of pool value, this is the LP's return over a continuously rebalanced portfolio
holding the same assets (fees + charges - LVR), independent of ETH's price trend.

Usage: python3 model/backtest.py [--seeds 3] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
Writes model/results/backtest.json and model/results/backtest_monthly.json.
"""
import argparse
import csv
import datetime as dt
import json
import math
import os
import random
from multiprocessing import Pool as Workers

from pawtom_model import away_int

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data", "ETHUSDT-1m.csv")
RESULTS = os.path.join(HERE, "results")

CAPITAL = 10_000_000.0  # USD of LP capital per pool
# Concentrated liquidity: the curve's virtual reserves are CONCENTRATION x the LP capital (an actively re-centred
# position). 40x makes a 0.02%-of-capital retail order move the price ~0.2 bps, as in the overview's worked example;
# a full-range pool (1x) would move it ~8 bps, past the 4.5 bps dead zone.
CONCENTRATION = 40.0
RETAIL_FRACTION = 0.0002  # order size: 0.02% of pool value
RETAIL_PER_MINUTE = 1.0  # average Poisson intensity, scaled by relative Binance volume
SIGMA0 = 0.0007  # per minute (7 bps)
ALPHA = 0.005  # EWMA weight per minute


TICK_SPACING_LOG = 10 * math.log(1.0001)  # tick spacing of the 5 bps tier, in log-price units


class Pool:
    """mech: "plain"; "pawtom" (collapse charge, needs cap); "linear" (Ekubo MEVCapture-style surcharge: base fee
    times the ticks moved from the window-start anchor over the tick spacing, uncapped); "directional" (directional
    fee as modelled here: a swap continuing the previous window's move pays the base fee plus that move, one against
    it the base fee minus it, floored at 0)."""

    def __init__(self, name, fee, price, cap=0.0, k_w=1.0, k_z=1.0, mech=None, adaptive=None):
        self.name = name
        self.fee = fee
        self.cap = cap
        self.mech = mech or ("pawtom" if cap > 0.0 else "plain")
        self.last_move = 0.0  # directional: the previous window's log-price move
        # adaptive: (T_min, T_max) in minutes; the window is clamp((k_T z / sigma)^2), sigma per minute, k_T = 1.5.
        # Minute data cannot resolve windows under a minute, so T_min is at least 1.
        self.adaptive = adaptive
        self.interval = 1
        self.k_w, self.k_z = k_w, k_z
        self.s = math.sqrt(price)
        self.L = CONCENTRATION * CAPITAL / (2.0 * self.s)
        self.mu = self.u()
        self.sigma2 = SIGMA0 ** 2
        self.smin2, self.smax2 = (SIGMA0 / 3) ** 2, (SIGMA0 * 3) ** 2
        self.last_window = None
        # statistics
        self.pnl_frac = 0.0  # sum of per-trade LP P&L / pool value at that time
        self.fees = 0.0  # USD, fraction-of-value summed like pnl_frac
        self.charges = 0.0
        self.arb_pnl = 0.0
        self.retail_n = 0
        self.retail_notional = 0.0
        self.retail_cost = 0.0  # USD paid above CEX mid by retail
        self.arb_n = 0

    def u(self):
        return 2.0 * math.log(self.s)

    def value(self, p):
        """LP capital at CEX price p (virtual reserves / concentration)."""
        return (self.L / self.s * p + self.L * self.s) / CONCENTRATION

    # -- collapse (measurement) at the first swap of a window --------------------------------------
    def touch(self, window):
        if self.mech == "plain" or window == self.last_window:
            return
        if self.adaptive and self.last_window is not None and window < self.last_window + self.interval:
            return
        if self.mech in ("linear", "directional"):  # a new anchor each window; no volatility estimate
            if self.last_window is not None:
                self.last_move = self.u() - self.mu
            self.mu = self.u()
            self.last_window = window
            return
        if self.last_window is not None:
            gap = max(1, window - self.last_window)
            d = self.u() - self.mu
            keep = (1.0 - ALPHA) ** gap
            # A window's move counts at most 4 sigma (MAX_SAMPLE_RATIO in the hook, PWT-13).
            self.sigma2 = keep * self.sigma2 + (1.0 - keep) * min(d * d / gap, 16.0 * self.sigma2)
            self.sigma2 = min(max(self.sigma2, self.smin2), self.smax2)
        self.mu = self.u()
        self.last_window = window
        if self.adaptive:
            t = (1.5 * self.k_z * self.fee) ** 2 / self.sigma2  # minutes
            self.interval = int(round(min(max(t, self.adaptive[0]), self.adaptive[1])))

    def rate(self, u0, u1):
        """Charge beyond the base fee, as a fraction of output, for a move u0 -> u1."""
        if self.mech == "plain" or u1 == u0:
            return 0.0
        if self.mech == "linear":
            return self.fee * abs(u1 - self.mu) / TICK_SPACING_LOG
        if self.mech == "directional":
            # Positive in the direction of the previous window's move, negative (a rebate on the base fee) against
            # it; the total fee never goes below zero.
            same = (u1 > u0) == (self.last_move > 0)
            extra = abs(self.last_move) if same else -min(abs(self.last_move), self.fee)
            return extra
        w = self.k_w * math.sqrt(self.sigma2 * self.interval)
        z = self.k_z * self.fee
        return self.cap * away_int(u0, u1, self.mu, w, z) / abs(u1 - u0)

    # -- swaps: return (trader_in, trader_out_net, charge, new_s) ----------------------------------
    def quote_buy_eth_to(self, s1):
        """Trader pays USD, receives ETH; price moves up to s1."""
        y_in = self.L * (s1 - self.s) / (1.0 - self.fee)
        x_out = self.L * (1.0 / self.s - 1.0 / s1)
        ch = self.rate(self.u(), 2.0 * math.log(s1)) * x_out
        return y_in, x_out - ch, ch

    def quote_sell_eth_to(self, s1):
        """Trader pays ETH, receives USD; price moves down to s1."""
        x_in = self.L * (1.0 / s1 - 1.0 / self.s) / (1.0 - self.fee)
        y_out = self.L * (self.s - s1)
        ch = self.rate(self.u(), 2.0 * math.log(s1)) * y_out
        return x_in, y_out - ch, ch

    def s_after_usd_in(self, y):
        return self.s + y * (1.0 - self.fee) / self.L

    def s_after_eth_in(self, x):
        return 1.0 / (1.0 / self.s + x * (1.0 - self.fee) / self.L)

    def execute(self, buy_eth, s1, p, is_arb):
        v = self.value(p)
        if buy_eth:
            y_in, x_net, ch = self.quote_buy_eth_to(s1)
            pnl = y_in - x_net * p
            fee_usd = y_in * self.fee
            ch_usd = ch * p
            notional, cost = y_in, y_in - x_net * p
        else:
            x_in, y_net, ch = self.quote_sell_eth_to(s1)
            pnl = x_in * p - y_net
            fee_usd = x_in * self.fee * p
            ch_usd = ch
            notional, cost = x_in * p, x_in * p - y_net
        self.s = s1
        self.pnl_frac += pnl / v
        self.fees += fee_usd / v
        self.charges += ch_usd / v
        if is_arb:
            self.arb_n += 1
            self.arb_pnl += pnl / v
        else:
            self.retail_n += 1
            self.retail_notional += notional / v
            self.retail_cost += cost / v


def _split_quote(pool, buy, s1, n):
    """(paid, received) for a move to s1 made as n equal price steps; restores the pool's price."""
    s0, paid, got = pool.s, 0.0, 0.0
    for i in range(1, n + 1):
        nxt = s0 + (s1 - s0) * i / n
        if buy:
            y_in, x_net, _ = pool.quote_buy_eth_to(nxt)
            paid, got = paid + y_in, got + x_net
        else:
            x_in, y_net, _ = pool.quote_sell_eth_to(nxt)
            paid, got = paid + x_in, got + y_net
        pool.s = nxt
    pool.s = s0
    return paid, got


def arbitrage(pool, p):
    """One profit-maximising CEX-DEX arbitrage against CEX price p. Against a pool with `arb_splits` > 1 (a surcharge
    measured per swap from an anchor), the arbitrageur makes the move as that many equal price steps, which a
    rational arbitrageur does wherever splitting lowers the charge."""
    s0 = pool.s
    # A directional rebate can make a trade worth doing inside the base-fee band: widen the search to cover it.
    f_lo = pool.fee - (min(abs(pool.last_move), pool.fee) if pool.mech == "directional" else 0.0)
    lo, hi = math.sqrt(p * (1.0 - f_lo)), math.sqrt(p / (1.0 - f_lo))
    if s0 < lo:
        buy, target = True, lo
    elif s0 > hi:
        buy, target = False, hi
    else:
        return
    if pool.mech == "plain":
        pool.execute(buy, target, p, True)
        return

    n = getattr(pool, "arb_splits", 1)

    def profit(s1):
        if n > 1:
            paid, got = _split_quote(pool, buy, s1, n)
            return got * p - paid if buy else got - paid * p
        if buy:
            y_in, x_net, _ = pool.quote_buy_eth_to(s1)
            return x_net * p - y_in
        x_in, y_net, _ = pool.quote_sell_eth_to(s1)
        return y_net - x_in * p

    # Golden-section search over the end price between s0 and the plain-pool target.
    a, b = s0, target
    g = (math.sqrt(5.0) - 1.0) / 2.0
    c, d = b - g * (b - a), a + g * (b - a)
    fc, fd = profit(c), profit(d)
    for _ in range(40):
        if fc > fd:
            b, d, fd = d, c, fc
            c = b - g * (b - a)
            fc = profit(c)
        else:
            a, c, fc = c, d, fd
            d = a + g * (b - a)
            fd = profit(d)
    s1 = (a + b) / 2.0
    if profit(s1) > 0.0:
        s0 = pool.s
        for i in range(1, n + 1):
            pool.execute(buy, s0 + (s1 - s0) * i / n, p, True)


def retail(pools, p, notional, buy_eth, rng):
    """Route one retail order of `notional` USD to the pool with the better output."""
    best, best_out, best_s1 = None, -1.0, None
    order = list(pools)
    rng.shuffle(order)  # ties go to a random pool
    for pool in order:
        if buy_eth:
            y = notional
            s1 = pool.s_after_usd_in(y)
            _, out, _ = pool.quote_buy_eth_to(s1)
            out_per_in = out / y
        else:
            x = notional / p
            s1 = pool.s_after_eth_in(x)
            _, out, _ = pool.quote_sell_eth_to(s1)
            out_per_in = out / x
        if out_per_in > best_out:
            best, best_out, best_s1 = pool, out_per_in, s1
    best.execute(buy_eth, best_s1, p, False)


def load(path, start, end):
    t0 = int(dt.datetime.fromisoformat(start).replace(tzinfo=dt.timezone.utc).timestamp()) if start else 0
    t1 = int(dt.datetime.fromisoformat(end).replace(tzinfo=dt.timezone.utc).timestamp()) if end else 1 << 62
    ts, ps, vs = [], [], []
    with open(path) as f:
        r = csv.reader(f)
        next(r)
        for row in r:
            t = int(row[0])
            if t0 <= t < t1:
                ts.append(t)
                ps.append(float(row[1]))
                vs.append(float(row[2]))
    return ts, ps, vs


def _snapshot(month, mine, rival):
    """Cumulative state at the end of a month: LP P&L, retail cost and notional (fractions of pool value), trades."""
    return [month] + [x for pool in (mine, rival)
                      for x in (pool.pnl_frac, pool.retail_cost, pool.retail_notional, pool.retail_n)]


def run(args):
    experiment, seed, start, end, retail_per_minute = args
    ts, ps, vs = load(DATA, start, end)
    mean_vol = sum(vs) / len(vs)
    rng = random.Random(seed)
    p0 = ps[0]
    rival = Pool("plain 5 bps (rival)", 0.0005, p0)
    if experiment == "A":
        mine = Pool("Pawtom 4.5 bps + collapse charge", 0.00045, p0, cap=0.004)
    elif experiment == "B":
        mine = Pool("plain 4.5 bps (control)", 0.00045, p0)
    elif experiment == "F":
        mine = Pool("Pawtom adaptive window 1-5 min", 0.00045, p0, cap=0.004, adaptive=(1, 5))
    elif experiment == "G":
        mine = Pool("linear anchor surcharge, arbitrage split 10x", 0.00045, p0, mech="linear")
        mine.arb_splits = 10
    elif experiment == "D":
        mine = Pool("linear anchor surcharge 4.5 bps (Ekubo-style)", 0.00045, p0, mech="linear")
    elif experiment == "E":
        mine = Pool("directional fee 4.5 bps (Nezlobin-style)", 0.00045, p0, mech="directional")
    else:  # C: status quo, a second standard 5 bps pool
        mine = Pool("plain 5 bps (status quo)", 0.0005, p0)
    pools = (mine, rival)
    monthly = []
    month = None
    for t, p, v in zip(ts, ps, vs):
        window = t // 60
        m = dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m")
        if m != month:
            if month is not None:
                monthly.append(_snapshot(month, mine, rival))
            month = m
        for pool in pools:
            pool.touch(window)
            arbitrage(pool, p)
        lam = retail_per_minute * v / mean_vol
        # Poisson draw (Knuth; lam is small)
        n, prod, limit = 0, rng.random(), math.exp(-lam)
        while prod > limit:
            n += 1
            prod *= rng.random()
        # Same order for every pool: 0.02% of the starting capital, grown like a full-range pool (sqrt of price).
        notional = RETAIL_FRACTION * CAPITAL * math.sqrt(p / p0)
        for _ in range(n):
            retail(pools, p, notional, rng.random() < 0.5, rng)
    monthly.append(_snapshot(month, mine, rival))
    years = (ts[-1] - ts[0]) / (365.25 * 86400)
    out = {}
    for pool in pools:
        out[pool.name] = {
            "lp_pnl_pct": 100 * pool.pnl_frac,
            "lp_pnl_pct_per_year": 100 * pool.pnl_frac / years,
            "fees_pct": 100 * pool.fees,
            "charges_pct": 100 * pool.charges,
            "arb_pnl_pct": 100 * pool.arb_pnl,
            "arb_trades": pool.arb_n,
            "retail_trades": pool.retail_n,
            "retail_cost_bps": 1e4 * pool.retail_cost / pool.retail_notional if pool.retail_notional else 0.0,
        }
    total_retail = sum(pl.retail_n for pl in pools)
    for pool in pools:
        out[pool.name]["retail_share_pct"] = 100 * pool.retail_n / total_retail
    return {"experiment": experiment, "seed": seed, "retail_per_minute": retail_per_minute, "years": years, "minutes": len(ts), "pools": out,
            "monthly": monthly, "first": ts[0], "last": ts[-1], "p_first": ps[0], "p_last": ps[-1]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", type=int, default=3)
    ap.add_argument("--from", dest="start", default=None)
    ap.add_argument("--to", dest="end", default=None)
    ap.add_argument("--workers", type=int, default=os.cpu_count())
    ap.add_argument("--retail", type=float, nargs="+", default=[RETAIL_PER_MINUTE],
                    help="average retail orders per minute (one run per value)")
    ap.add_argument("--experiments", nargs="+", default=["A", "B", "C"],
                    help="A Pawtom, B plain 4.5 bps, C status quo, D linear anchor surcharge, E directional fee, "
                         "F Pawtom with an adaptive 1-5 minute window, G linear anchor surcharge against an "
                         "arbitrageur who splits each move into 10 swaps")
    ap.add_argument("--out", default="backtest", help="results file stem in model/results")
    a = ap.parse_args()
    jobs = [(e, s, a.start, a.end, lam) for lam in a.retail for e in a.experiments for s in range(1, a.seeds + 1)]
    with Workers(min(a.workers, len(jobs))) as w:
        results = w.map(run, jobs)
    os.makedirs(RESULTS, exist_ok=True)
    with open(os.path.join(RESULTS, f"{a.out}.json"), "w") as f:
        json.dump([{k: v for k, v in r.items() if k != "monthly"} for r in results], f, indent=2)
    # Monthly cumulative series of every run (for the progression charts).
    with open(os.path.join(RESULTS, f"{a.out}_monthly.json"), "w") as f:
        json.dump({"columns": ["month"] + [f"{who}_{k}" for who in ("mine", "rival")
                                           for k in ("lp_pnl", "retail_cost", "retail_notional", "retail_n")],
                   "runs": [{"experiment": r["experiment"], "seed": r["seed"],
                             "retail_per_minute": r["retail_per_minute"], "monthly": r["monthly"]}
                            for r in results]}, f)
    r0 = results[0]
    print(f"{r0['minutes']} minutes, {r0['years']:.2f} years, ETH {r0['p_first']:.0f} -> {r0['p_last']:.0f}")
    for r in results:
        print(f"\nretail {r['retail_per_minute']}/min, experiment {r['experiment']} seed {r['seed']}:")
        for name, s in r["pools"].items():
            print(f"  {name:34s} LP P&L {s['lp_pnl_pct']:8.2f}% ({s['lp_pnl_pct_per_year']:6.2f}%/yr)  "
                  f"fees {s['fees_pct']:7.2f}%  charges {s['charges_pct']:6.2f}%  arb {s['arb_pnl_pct']:8.2f}%  "
                  f"retail share {s['retail_share_pct']:5.1f}%  retail cost {s['retail_cost_bps']:5.2f} bps")


if __name__ == "__main__":
    main()
