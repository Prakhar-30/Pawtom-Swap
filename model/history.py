#!/usr/bin/env python3
"""Six years of daily ETH/USDC closes as a replay for the deployed hook, with expected on-chain results.

Each step moves a Pawtom pool's price to that day's Binance close (an arbitrage that tracks the market), with
history time-compressed so one day becomes one collapse window of 1 second on chain. The replay pool uses the
parameters in REPLAY_PARAMS (daily volatility, 1 s window). For every step this script simulates exactly what the
contract does (collapse, sigma EWMA, swap to the close, charge rounded up) and records the expected output and
collapse charge, so test/PawtomHistory.t.sol and the Unichain Sepolia replay can check the contract step by step.

Usage: python3 model/history.py   (needs model/data/ETHUSDT-1m.csv from model/fetch_binance.py)
Writes model/history/eth_usdc_daily.csv:
  day_unix, close, sqrt_price_x96, zero_for_one, expected_out, expected_charge   (token amounts in 1e18 units)
"""
import csv
import math
import os

from pawtom_model import away_int, erf_as

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "data", "ETHUSDT-1m.csv")
OUT_DIR = os.path.join(HERE, "history")
OUT = os.path.join(OUT_DIR, "eth_usdc_daily.csv")

Q96 = 2 ** 96
LIQUIDITY = 10 ** 24  # full-range liquidity of the replay pool (both tokens 18 decimals)

# Must match replayParams() in script/base/PawtomConfig.sol.
REPLAY_PARAMS = dict(cap_pips=4000, k_w=1.0, k_z=1.0, alpha=0.005, interval=1,
                     sigma0=0.035, sigma_min=0.035 / 3, sigma_max=0.105, fee_pips=450)


def daily_closes():
    """Last minute close of each UTC day."""
    closes = {}
    with open(SRC) as f:
        r = csv.reader(f)
        next(r)
        for row in r:
            day = int(row[0]) // 86400 * 86400
            closes[day] = float(row[1])
    return sorted(closes.items())


def sqrt_price_x96(price: float) -> int:
    return int(math.isqrt(int(price * 2 ** 64)) * 2 ** 64)  # sqrt(price) * 2^96, exact to ~1e-19


def simulate(rows, times=None):
    """Mirror PawtomHook for: init at day 0, then one swap to each close.

    times[i] is the block timestamp of step i (times[0] = pool initialisation). By default each step is exactly
    one 1 s window after the previous one, as in test/PawtomHistory.t.sol.
    """
    p = REPLAY_PARAMS
    cap = p["cap_pips"] / 1e6
    z = p["k_z"] * p["fee_pips"] / 1e6
    sigma2 = p["sigma0"] ** 2
    smin2, smax2 = p["sigma_min"] ** 2, p["sigma_max"] ** 2
    if times is None:
        times = list(range(len(rows)))
    last = times[0]

    s = rows[0][2] / Q96
    mu = 2.0 * math.log(s)
    out_rows = [(rows[0][0], rows[0][1], rows[0][2], "", 0, 0)]
    for (day, close, sp), t in zip(rows[1:], times[1:]):
        u0 = 2.0 * math.log(s)
        if t >= last + p["interval"]:
            # collapse: fold the elapsed seconds into the sigma EWMA, then mu_c <- current price
            dt = t - last
            keep = (1.0 - p["alpha"]) ** dt
            d = u0 - mu
            # A window's move counts at most 4 sigma (MAX_SAMPLE_RATIO in the hook, PWT-13).
            sigma2 = keep * sigma2 + (1.0 - keep) * min(d * d / dt, 16.0 * sigma2)
            sigma2 = min(max(sigma2, smin2), smax2)
            mu = u0
            last = t
        s1 = sp / Q96
        u1 = 2.0 * math.log(s1)
        zero_for_one = s1 < s
        if zero_for_one:  # price down: token0 in, token1 out
            out = LIQUIDITY * (s - s1)
        else:  # price up: token1 in, token0 out
            out = LIQUIDITY * (1.0 / s - 1.0 / s1)
        w = p["k_w"] * math.sqrt(sigma2) * math.sqrt(p["interval"])
        a = away_int(u0, u1, mu, w, z, erf_as)
        avg_k = min(a / abs(u1 - u0), 1.0) if u1 != u0 else 0.0
        charge = math.ceil(cap * avg_k * out) if avg_k > 0 else 0
        out_rows.append((day, close, sp, int(zero_for_one), int(out), charge))
        s = s1
    return out_rows


def main():
    closes = daily_closes()
    rows = [(day, close, sqrt_price_x96(close)) for day, close in closes]
    sim = simulate(rows)
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OUT, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["day_unix", "close", "sqrt_price_x96", "zero_for_one", "expected_out", "expected_charge"])
        for r in sim:
            w.writerow(r)
    total_out = sum(r[4] for r in sim[1:])
    total_charge = sum(r[5] for r in sim[1:])
    charged = sum(1 for r in sim[1:] if r[5] > 0)
    print(f"{len(sim)} days ({sim[0][1]:.2f} -> {sim[-1][1]:.2f}); {charged} of {len(sim) - 1} steps charged; "
          f"charge = {1e4 * total_charge / total_out:.2f} bps of arbitrage output")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
