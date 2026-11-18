#!/usr/bin/env python3
"""Calibrate Pawtom's parameters for any pair from Binance minute prices.

    python3 model/calibrate.py ETHUSDT --fee-pips 450
    python3 model/calibrate.py BTCUSDT --fee-pips 450
    python3 model/calibrate.py UNIUSDT --fee-pips 2700 --cap-pips 6000

What it derives (everything else keeps the ETH/USDC defaults' meaning):
  sigma0          robust per-minute volatility over the period (1.4826 x the median absolute minute return, so a few
                  crash minutes do not set the everyday level), stored per second as the hook expects
  sigmaMin/Max    sigma0 / 3 and 3 x sigma0, the defaults' band; the report shows how much of the period's daily
                  volatility falls inside it
  dead zone       k_z = 1: the pool's own LP fee, as in the defaults
  window          a fixed 60 s, plus the k_T that makes the adaptive window equal 60 s at sigma0, for pools that
                  want T = clamp((k_T z / sigma)^2)
  cap             --cap-pips (default 4000 = 40 bps)

It also reports how the dead zone and the packet width compare with the pair's typical minute moves, which is what
decides who pays: moves inside the dead zone are free, moves several widths beyond it pay the cap.

Downloads monthly files from data.binance.vision into model/data (untracked) and writes
model/results/params_<SYMBOL>.json.
"""
import argparse
import datetime as dt
import io
import json
import math
import os
import statistics
import urllib.error
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "https://data.binance.vision/data/spot/monthly/klines/{sym}/1m/{sym}-1m-{ym}.zip"
WAD = 10 ** 18
ALPHA_PER_MIN = 0.005


def months(n, end=None):
    d = (end or dt.date.today()).replace(day=1)
    out = []
    for _ in range(n):
        d = (d - dt.timedelta(days=1)).replace(day=1)
        out.append(d.strftime("%Y-%m"))
    return sorted(out)


def closes(sym, n_months):
    """Minute closes (unix seconds, price) for the last n complete months."""
    rows = []
    for ym in months(n_months):
        path = os.path.join(HERE, "data", f"{sym}-1m-{ym}.zip")
        if not os.path.exists(path):
            try:
                with urllib.request.urlopen(URL.format(sym=sym, ym=ym), timeout=180) as r:
                    data = r.read()
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    continue
                raise
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(data)
        with zipfile.ZipFile(path) as z:
            for line in io.TextIOWrapper(z.open(z.namelist()[0])):
                c = line.split(",")
                t = int(c[0])
                rows.append((t // 1000000 if t > 1e14 else t // 1000, float(c[4])))
    rows.sort()
    return rows


def calibrate(sym, fee_pips, cap_pips, n_months):
    data = closes(sym, n_months)
    if len(data) < 10_000:
        raise SystemExit(f"not enough data for {sym}: {len(data)} minutes")
    r = [math.log(b[1] / a[1]) for a, b in zip(data, data[1:]) if b[0] - a[0] == 60 and a[1] > 0 and b[1] > 0]
    mad = statistics.median(abs(x) for x in r)
    sigma_min = 1.4826 * mad  # robust per-minute sigma
    sigma_std = statistics.pstdev(r)
    # Daily realised per-minute volatility, to see how often the clamp band binds.
    daily = []
    for i in range(0, len(r) - 1440, 1440):
        daily.append(statistics.pstdev(r[i:i + 1440]))
    lo, hi = sigma_min / 3, sigma_min * 3
    inside = sum(lo <= d <= hi for d in daily) / len(daily)

    fee = fee_pips / 1e6
    z = fee  # k_z = 1
    w = sigma_min  # k_w = 1, T = 60 s: w = sigma per second * sqrt(60) = the per-minute sigma
    abs_r = sorted(abs(x) for x in r)
    free = sum(x <= z for x in abs_r) / len(abs_r)
    near_cap = sum(x >= z + 2 * w for x in abs_r) / len(abs_r)

    sigma0 = int(sigma_min / math.sqrt(60) * WAD)
    k_t = math.sqrt(60) * (sigma0 / WAD) / z  # adaptive window equals 60 s at sigma0
    params = {
        "capPips": cap_pips,
        "kW": WAD,
        "kZ": WAD,
        "alpha": int(ALPHA_PER_MIN / 60 * WAD),
        "intervalMin": 60,
        "intervalMax": 60,
        "kT": int(k_t * WAD),
        "sigma0": sigma0,
        "sigmaMin": sigma0 // 3,
        "sigmaMax": sigma0 * 3,
    }
    report = {
        "symbol": sym,
        "from": dt.datetime.fromtimestamp(data[0][0], dt.timezone.utc).date().isoformat(),
        "to": dt.datetime.fromtimestamp(data[-1][0], dt.timezone.utc).date().isoformat(),
        "minutes": len(r),
        "fee_pips": fee_pips,
        "sigma_per_minute_bps_robust": 1e4 * sigma_min,
        "sigma_per_minute_bps_stdev": 1e4 * sigma_std,
        "dead_zone_bps": 1e4 * z,
        "packet_width_bps": 1e4 * w,
        "minutes_inside_dead_zone": free,
        "minutes_two_widths_beyond_dead_zone": near_cap,
        "days_with_volatility_inside_band": inside,
        "params": params,
    }
    return report


def solidity(sym, p):
    return f"""    /// @notice {sym}: calibrated by model/calibrate.py.
    function {sym.lower()}() internal pure returns (PawtomHook.Params memory) {{
        return PawtomHook.Params({{
            capPips: {p['capPips']},
            kW: {p['kW']},
            kZ: {p['kZ']},
            alpha: {p['alpha']},
            intervalMin: {p['intervalMin']},
            intervalMax: {p['intervalMax']},
            kT: {p['kT']},
            sigma0: {p['sigma0']},
            sigmaMin: {p['sigmaMin']},
            sigmaMax: {p['sigmaMax']}
        }});
    }}"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("symbol", help="Binance spot symbol, e.g. ETHUSDT")
    ap.add_argument("--fee-pips", type=int, default=450, help="the pool's static LP fee (450 = 4.5 bps)")
    ap.add_argument("--cap-pips", type=int, default=4000, help="the charge cap (4000 = 40 bps)")
    ap.add_argument("--months", type=int, default=12)
    a = ap.parse_args()
    rep = calibrate(a.symbol, a.fee_pips, a.cap_pips, a.months)
    os.makedirs(os.path.join(HERE, "results"), exist_ok=True)
    with open(os.path.join(HERE, "results", f"params_{a.symbol}.json"), "w") as f:
        json.dump(rep, f, indent=2)
    print(f"{rep['symbol']} {rep['from']} .. {rep['to']} ({rep['minutes']:,} minutes)")
    print(f"  minute volatility: {rep['sigma_per_minute_bps_robust']:.2f} bps robust "
          f"({rep['sigma_per_minute_bps_stdev']:.2f} bps standard deviation)")
    print(f"  dead zone {rep['dead_zone_bps']:.2f} bps, packet width {rep['packet_width_bps']:.2f} bps at sigma0")
    print(f"  minutes inside the dead zone: {100 * rep['minutes_inside_dead_zone']:.1f}%; "
          f"two widths beyond it: {100 * rep['minutes_two_widths_beyond_dead_zone']:.1f}%")
    print(f"  days whose volatility falls inside sigma0/3 .. 3 sigma0: "
          f"{100 * rep['days_with_volatility_inside_band']:.1f}%")
    print()
    print(solidity(a.symbol, rep["params"]))


if __name__ == "__main__":
    main()
