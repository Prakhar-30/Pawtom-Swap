#!/usr/bin/env python3
"""Adaptive arbitrage: what survives when arbitrageurs know Pawtom's rules and try to avoid them?

A second-by-second simulation on a real price path (Binance ETH/USDC one-second closes, Nov 19-25 2026, out of
sample for v7): one pool of constant in-range liquidity L (the real Unichain pool's median, so ~$74 moves the price
1 bp), one block per second, retail orders arriving at random, and arbitrageurs who trade the pool towards the
exchange price whenever that pays after the LP fee, Pawtom's charges and gas.

Arbitrage strategies:
  competitive   trades every block in which a trade pays (the baseline; what competition forces)
  wait-out      a monopolist that, whenever its trade would continue the measured move (so pays the momentum
                charge), waits for the measurement to expire or reset instead; with competition c, each second it
                waits another arbitrageur takes the trade (and pays the charge) with probability c
  merge         trades only in blocks where it pays no momentum charge, never splitting a correction across
                blocks: the arbitrageur's best response to 'continuations are charged'

Priority: competing arbitrageurs bid for position. Real Unichain flow shows informed swaps tipping above 0.1 gwei
spend a median 6% of (profit + tip) on the tip (model/flow_eval data, Nov 19-25). With Pawtom's priority rate, a bid b
costs gas*b + rate(b)*output, so the same payment buys a lower tip and the part rate(b)*output goes to LPs. A
monopolist bids nothing.

Reported per (mechanism, strategy): LP P&L against the exchange price (fees + charges - what traders gain), charges,
the time-average gap between pool and exchange price (staleness), and what retail pays.

Usage: python3 model/strategic_arb.py    (writes model/results/strategic_arb.json)
"""
import json
import math
import os
import random

import flow_eval as fe
from pawtom_model import PawtomV7, V7_DEFAULTS

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "results", "strategic_arb.json")

L = 36_330.0            # sqrt(ETH * USDC): the real pool's median in-range liquidity (3.633e16 raw)
GAS_UNITS = 152_000     # median gas of real swap transactions
BASE_FEE_GWEI = 0.0005  # Unichain base fee
PSI = 0.06              # share of (profit + tip) informed swaps pay as priority, from real flow
RETAIL_RATE = 0.10      # retail orders per second
RETAIL_MEDIAN = 120.0   # USD, lognormal
RETAIL_SIGMA = 1.0
MIN_PROFIT = 0.01       # USD an arbitrageur needs on top of gas


def price_path():
    ds = fe.Dataset("unichain-ethusdc-nov19")
    cex = fe.read_binance(ds.binance)
    t0, t1 = min(cex), max(cex)
    path, last = [], None
    for t in range(t0, t1 + 1):
        last = cex.get(t, last)
        path.append((t, last))
    return path


class Pool:
    def __init__(self, price, fee, pawtom=None, priority=None):
        self.s = math.sqrt(price)
        self.fee = fee
        self.h = PawtomV7(**pawtom) if pawtom else None
        self.priority = priority  # (rate per gwei, cap, floor gwei) or None
        self.lp = 0.0
        self.charges = 0.0
        self.retail_paid = [0.0, 0.0]  # USD lost by retail vs exchange price, USD volume
        self.block = None

    def u(self):
        return 2.0 * math.log(self.s)

    def begin(self, t):
        if self.h and self.block != t:
            self.h.begin(t, t, self.u(), True)
        self.block = t

    def momentum(self, t, up):
        if not self.h:
            return 0.0
        u0 = self.u()
        return self.h.momentum_rate(t, u0, u0 + (1e-9 if up else -1e-9))

    def target(self, F, up, r):
        """Sqrt price an arbitrageur trades to: where the marginal unit stops paying (closed form for constant L)."""
        return math.sqrt((1 - r) * (1 - self.fee) * F) if up else math.sqrt(F / ((1 - self.fee) * (1 - r)))

    def trade(self, F, up, s_new, r):
        """Move to s_new; returns (trader profit at F before priority, output value in USD, charge in USD)."""
        s0, f = self.s, self.fee
        if up:  # trader pays USDC, receives ETH
            y_in = L * (s_new - s0) / (1 - f)
            x_out = L * (1 / s0 - 1 / s_new)
            out_usd = x_out * F
            charge = r * out_usd
            profit = out_usd - charge - y_in
        else:  # trader pays ETH, receives USDC
            x_in = L * (1 / s_new - 1 / s0) / (1 - f)
            y_out = L * (s0 - s_new)
            out_usd = y_out
            charge = r * out_usd
            profit = y_out - charge - x_in * F
        self.s = s_new
        self.lp -= profit
        self.charges += charge
        return profit, out_usd, charge

    def retail(self, F, usd, up, t):
        self.begin(t)
        r = self.momentum(t, up)
        f = self.fee
        if up:
            s_new = self.s + usd * (1 - f) / L
        else:
            x_in = usd / F
            s_new = 1.0 / (1.0 / self.s + x_in * (1 - f) / L)
        profit, _, _ = self.trade(F, up, s_new, r)
        self.retail_paid[0] += -profit
        self.retail_paid[1] += usd


def priority_to_lps(pool, payment, out_usd, F):
    """Of a competitive priority payment (USD), the part that reaches LPs through the priority rate."""
    if not pool.priority or payment <= 0:
        return 0.0
    rate, cap, floor = pool.priority
    gas_per_gwei = GAS_UNITS * 1e-9 * F  # USD per gwei of tip
    tax_per_gwei = rate * out_usd
    # Bid b > floor: gas*b + min(cap, rate*(b - floor))*out = payment. Solve, respecting the cap.
    b = (payment + tax_per_gwei * floor) / (gas_per_gwei + tax_per_gwei)
    if b <= floor:
        return 0.0
    lp = min(cap * out_usd, rate * (b - floor) * out_usd)
    return min(lp, payment)


def run(path, mech, strategy, competition=1.0, seed=11):
    rng = random.Random(seed)
    if mech == "plain 5 bps":
        pool = Pool(path[0][1], 0.0005)
    else:
        fee = 0.0005 if mech.endswith("at 5 bps") else 0.00045
        pool = Pool(path[0][1], fee, pawtom=dict(V7_DEFAULTS, fee=fee, k_p=0.0),
                    priority=(0.001, 0.001, 0.1) if mech.startswith("Pawtom v8") else None)
    gap_sum = 0.0
    arb_profit = 0.0
    waiting = False
    for t, F in path:
        pool.begin(t)
        up = F > pool.s ** 2
        r_m = pool.momentum(t, up)
        r = r_m
        s_new = pool.target(F, up, r)
        pays = (s_new > pool.s) if up else (s_new < pool.s)
        gas_usd = GAS_UNITS * BASE_FEE_GWEI * 1e-9 * F
        if pays:
            act = True
            if strategy in ("wait-out", "merge") and r_m > 0:
                act = False
                if strategy == "wait-out" and rng.random() < competition:
                    act = True  # a competitor takes it, charge and all
            if act:
                state = (pool.s, pool.lp, pool.charges)
                profit, out_usd, charge = pool.trade(F, up, s_new, r)
                if profit < gas_usd + MIN_PROFIT:
                    pool.s, pool.lp, pool.charges = state  # not worth sending
                else:
                    competitive = strategy == "competitive" or (strategy == "wait-out" and competition > 0)
                    pay = PSI * profit if competitive else 0.0
                    to_lps = priority_to_lps(pool, pay, out_usd, F)
                    pool.lp += to_lps
                    pool.charges += to_lps
                    arb_profit += profit - pay - gas_usd
        # retail arrives after the block's arbitrage
        if rng.random() < RETAIL_RATE:
            usd = RETAIL_MEDIAN * math.exp(RETAIL_SIGMA * rng.gauss(0, 1))
            pool.retail(F, usd, rng.random() < 0.5, t)
        gap_sum += abs(2 * math.log(pool.s) - math.log(F))
    n = len(path)
    return {
        "mechanism": mech, "strategy": strategy, "competition": competition,
        "lp_pnl_usd": round(pool.lp, 2), "charges_usd": round(pool.charges, 2), "arb_profit_usd": round(arb_profit, 2),
        "staleness_bps": round(1e4 * gap_sum / n, 3),
        "retail_bps": round(1e4 * pool.retail_paid[0] / pool.retail_paid[1], 3),
    }


def main():
    path = price_path()
    print(f"{len(path):,} seconds of Binance ETH/USDC (Nov 19-25)")
    cases = [("plain 5 bps", "competitive", 1.0), ("Pawtom v7 momentum", "competitive", 1.0),
             ("Pawtom v8", "competitive", 1.0), ("Pawtom v8 at 5 bps", "competitive", 1.0)]
    for mech in ("Pawtom v7 momentum", "Pawtom v8"):
        for c in (0.0, 0.1, 0.5):
            cases.append((mech, "wait-out", c))
        cases.append((mech, "merge", 0.0))
    out = []
    for mech, strat, c in cases:
        r = run(path, mech, strat, c)
        out.append(r)
        print(f"  {mech:<20} {strat:<12} c={c:<4} LP P&L ${r['lp_pnl_usd']:>10,.0f}  charges ${r['charges_usd']:>8,.0f}  "
              f"arb ${r['arb_profit_usd']:>9,.0f}  stale {r['staleness_bps']:6.2f} bps  retail {r['retail_bps']:5.2f} bps")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump({"assumptions": {"L": L, "gas_units": GAS_UNITS, "psi": PSI, "retail_rate": RETAIL_RATE,
                               "retail_median": RETAIL_MEDIAN}, "results": out}, open(OUT, "w"), indent=2)


if __name__ == "__main__":
    main()
