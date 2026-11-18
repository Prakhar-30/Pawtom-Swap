#!/usr/bin/env python3
"""Who would pay Pawtom's charge? Real swaps from the live Uniswap v4 ETH/USDC pool on Unichain, re-priced.

Fetches every swap of the native-ETH/USDC 5 bps v4 pool on Unichain mainnet over a span of blocks, then walks the real
price path with Pawtom's own state machine (60 s collapse windows by block timestamp, the volatility EWMA with the 4σ
sample cap, the dead zone and the path-averaged kernel, ETH/USDC defaults) and computes the charge each swap would
have paid. The charge is broken down by the swap's caller (the PoolManager Swap event's `sender`: a router, an
aggregator or a bot contract) and by swap size.

This is a static re-pricing: it takes the real flow as given. With the charge in place, some of it (large moves away
from the reference, mostly arbitrage) would have traded less or elsewhere, so the totals are what the observed flow
would have paid, not a forecast of revenue.

Usage: python3 model/real_swaps.py [--days 3] [--end-block N]
Writes model/data/unichain_ethusdc_swaps.csv (cache, untracked) and model/results/real_swaps.json.
"""
import argparse
import csv
import json
import math
import os
import time
import urllib.error
import urllib.request
from collections import defaultdict

from pawtom_model import away_int

HERE = os.path.dirname(os.path.abspath(__file__))
RPC = "https://mainnet.unichain.org"
POOL_MANAGER = "0x1F98400000000000000000000000000000000004"
# PoolId of (native ETH, USDC 0x078D782b..., fee 500, tick spacing 10, no hook)
POOL_ID = "0x3258f413c7a88cda2fa8709a589d221a80f6574f63df5a5b6774485d8acc39d9"
SWAP_TOPIC = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f"
CACHE = os.path.join(HERE, "data", "unichain_ethusdc_swaps.csv")
OUT = os.path.join(HERE, "results", "real_swaps.json")

# Pawtom ETH/USDC defaults (script/base/PawtomConfig.sol), per second where relevant.
FEE = 0.00045
CAP = 0.004
K_W = K_Z = 1.0
WINDOW = 60
ADAPTIVE = None  # (T_min, T_max): the hook's adaptive window, T = clamp((k_T z / sigma)^2); None = fixed WINDOW
K_T = 1.5
SIGMA0 = 0.0007 / math.sqrt(60)
ALPHA = 0.005 / 60
SIZE_BUCKETS = [(0, 1_000, "< $1k"), (1_000, 10_000, "$1k-10k"), (10_000, 100_000, "$10k-100k"),
                (100_000, float("inf"), "> $100k")]


def rpc(method, params, retries=5):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    for i in range(retries):
        try:
            req = urllib.request.Request(RPC, body, {"content-type": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                out = json.load(r)
            if "error" in out:
                raise RuntimeError(out["error"])
            return out["result"]
        except Exception:  # noqa: BLE001 - public RPC hiccups: retry with backoff
            if i == retries - 1:
                raise
            time.sleep(2 ** i)


def signed(word, bits=256):
    v = int(word, 16)
    return v - (1 << bits) if v >> (bits - 1) else v


def fetch(start, end):
    """Swaps in [start, end] as (block, log index, ts, sender, amount0, amount1, sqrtPriceX96, liquidity)."""
    anchors = {}

    def ts(block):  # Unichain blocks are 1 s apart; anchor every 3,600 blocks and interpolate
        a = block - block % 3600
        if a not in anchors:
            anchors[a] = int(rpc("eth_getBlockByNumber", [hex(a), False])["timestamp"], 16)
        return anchors[a] + (block - a)

    rows = []
    for lo in range(start, end + 1, 1000):
        hi = min(lo + 999, end)
        logs = rpc("eth_getLogs", [{"fromBlock": hex(lo), "toBlock": hex(hi), "address": POOL_MANAGER,
                                    "topics": [SWAP_TOPIC, POOL_ID]}])
        for lg in logs:
            d = lg["data"][2:]
            w = [d[i:i + 64] for i in range(0, len(d), 64)]
            b = int(lg["blockNumber"], 16)
            rows.append((b, int(lg["logIndex"], 16), ts(b), "0x" + lg["topics"][2][-40:], signed(w[0]),
                         signed(w[1]), int(w[2], 16), int(w[3], 16), lg["transactionHash"]))
        print(f"\rblocks {lo - start + 1000:>7}/{end - start + 1}, swaps {len(rows)}", end="", flush=True)
    print()
    rows.sort()
    return rows


def eth_usd(sqrt_p):
    """USDC (6 decimals) per ETH (18 decimals) from sqrtPriceX96 of the ETH/USDC pool."""
    return (sqrt_p / 2 ** 96) ** 2 * 1e12


def basis_series(rows, cex, hours=1.0):
    """Trailing median of (pool - Binance) log-price, per minute: the pool quotes ETH/USDC and Binance ETH/USDT, and
    the two differ by a slowly drifting basis (median -6.7 bps over Nov 15-17, 2026) that must not count as
    information."""
    import bisect
    import statistics
    pts = []
    for r in rows:
        m = cex.get(r[2] - r[2] % 60)
        if m:
            pts.append((r[2], 2.0 * math.log(r[6] / 2 ** 96) - math.log(m * 1e-12)))
    times = [p[0] for p in pts]
    out = {}
    span = int(hours * 3600)
    for minute in sorted({t - t % 60 for t in times}):
        lo = bisect.bisect_left(times, minute - span)
        hi = bisect.bisect_left(times, minute)
        window = [pts[i][1] for i in range(max(lo, hi - 2000), hi)]
        if len(window) >= 20:
            out[minute] = statistics.median(window)
    return out


def analyse(rows, cex=None, basis=None):
    u_prev = None
    mu = None
    sigma2 = SIGMA0 ** 2
    smin2, smax2 = (SIGMA0 / 3) ** 2, (SIGMA0 * 3) ** 2
    last = None
    window = WINDOW
    by_sender = defaultdict(lambda: [0, 0.0, 0.0, 0])  # swaps, volume USD, charge USD, charged swaps
    by_size = defaultdict(lambda: [0, 0.0, 0.0, 0])
    total = [0, 0.0, 0.0, 0]
    # informed: the swap moved the pool's price toward the exchange price of that minute (an arbitrage); else not
    by_informed = defaultdict(lambda: [0, 0.0, 0.0, 0])
    by_kind_informed = defaultdict(lambda: [0, 0.0, 0.0, 0])
    for (_b, _i, t, sender, a0, a1, sqrt_p, liq, _tx) in rows:
        u1 = 2.0 * math.log(sqrt_p / 2 ** 96)
        if u_prev is None:
            u_prev, mu, last = u1, u1, t
            continue
        u0 = u_prev
        # Collapse at the first swap of a new window (the pool always has liquidity in range here).
        if t >= last + window:
            dt = min(t - last, 7 * 86400)
            d = u0 - mu
            keep = (1.0 - ALPHA) ** dt
            sigma2 = keep * sigma2 + (1.0 - keep) * min(d * d / dt, 16.0 * sigma2)
            sigma2 = min(max(sigma2, smin2), smax2)
            mu, last = u0, t
            if ADAPTIVE:
                window = min(max((K_T * K_Z * FEE) ** 2 / sigma2, ADAPTIVE[0]), ADAPTIVE[1])
        price = eth_usd(sqrt_p)
        # The Swap event's amounts are the swapper's delta: negative = paid in, positive = received. The charge is
        # taken in the output (as for an exact-input swap, the common case).
        out_eth = a0 > 0
        out_usd = (a0 / 1e18) * price if out_eth else a1 / 1e6
        vol_usd = abs(a1) / 1e6
        rate = 0.0
        if u1 != u0:
            w = K_W * math.sqrt(sigma2) * math.sqrt(window)
            rate = CAP * away_int(u0, u1, mu, w, K_Z * FEE) / abs(u1 - u0)
        charge = rate * max(out_usd, 0.0)
        info = None
        if cex is not None:
            # Markout: Binance's close of the swap's own minute (0-60 s after it), shifted by the trailing basis.
            m = cex.get(t - t % 60)
            b = basis.get(t - t % 60) if basis is not None else 0.0
            if m is not None and b is not None:
                u_cex = math.log(m * 1e-12) + b  # u = ln(USDC raw per wei) for this pool's token order
                info = "informed (toward exchange price)" if abs(u1 - u_cex) < abs(u0 - u_cex) else \
                    "uninformed (away from exchange price)"
        keys = [(by_sender, sender.lower()), (by_size, _size(vol_usd)), (None, None)]
        if info:
            keys += [(by_informed, info), (by_kind_informed, (sender.lower(), info))]
        for bucket, key in keys:
            acc = total if bucket is None else bucket[key]
            acc[0] += 1
            acc[1] += vol_usd
            acc[2] += charge
            acc[3] += charge > 0
        u_prev = u1
    return total, by_sender, by_size, by_informed, by_kind_informed


BINANCE = "https://data.binance.vision/data/spot/daily/klines/ETHUSDT/1m/ETHUSDT-1m-{day}.zip"


def cex_minutes(t0, t1):
    """Binance ETH/USDT minute closes covering [t0, t1], keyed by minute start (unix seconds)."""
    import datetime as dt
    import io
    import zipfile
    out = {}
    day = dt.datetime.fromtimestamp(t0, dt.timezone.utc).date()
    last = dt.datetime.fromtimestamp(t1, dt.timezone.utc).date()
    while day <= last:
        path = os.path.join(HERE, "data", f"ETHUSDT-1m-{day}.zip")
        if not os.path.exists(path):
            try:
                with urllib.request.urlopen(BINANCE.format(day=day), timeout=120) as r:
                    data = r.read()
            except urllib.error.HTTPError as e:  # Binance publishes a day's file the next day
                if e.code != 404:
                    raise
                day += dt.timedelta(days=1)
                continue
            with open(path, "wb") as f:
                f.write(data)
        with zipfile.ZipFile(path) as z:
            for line in io.TextIOWrapper(z.open(z.namelist()[0])):
                c = line.split(",")
                t = int(c[0])
                t = t // 1000000 if t > 1e14 else t // 1000  # Binance switched to microseconds in 2025
                out[t] = float(c[4])
        day += dt.timedelta(days=1)
    return out


SIGNERS = os.path.join(HERE, "data", "unichain_signers.json")
SAMPLE = 40


def classify(rows):
    """Caller type from the distinct transaction signers behind it: a public router or aggregator serves many
    wallets, a bot contract is driven by one operator's keys. Samples up to SAMPLE transactions per caller."""
    cache = json.load(open(SIGNERS)) if os.path.exists(SIGNERS) else {}
    txs = defaultdict(list)
    for r in rows:
        txs[r[3].lower()].append(r[8])
    for sender, hashes in txs.items():
        if sender in cache:
            continue
        step = max(1, len(hashes) // SAMPLE)
        sample = hashes[::step][:SAMPLE]
        froms = {rpc("eth_getTransactionByHash", [h])["from"].lower() for h in sample}
        cache[sender] = {"sampled": len(sample), "signers": len(froms)}
        with open(SIGNERS, "w") as f:
            json.dump(cache, f)
    out = {}
    for sender, c in cache.items():
        # Many signers among the sampled transactions: routed user flow. One or two: a single operator's bot.
        out[sender] = "routed (many signers)" if c["signers"] >= max(3, c["sampled"] // 4) else \
            "single operator (bot)" if c["signers"] <= 2 else "few signers"
    return out, cache


def _by_type(by_ki, kinds):
    out = defaultdict(lambda: [0, 0.0, 0.0, 0])
    for (sender, info), v in by_ki.items():
        acc = out[(kinds[sender], info)]
        for i in range(4):
            acc[i] += v[i]
    return out


def _size(v):
    for lo, hi, name in SIZE_BUCKETS:
        if lo <= v < hi:
            return name
    return SIZE_BUCKETS[-1][2]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=float, default=3.0)
    ap.add_argument("--end-block", type=int, default=None)
    ap.add_argument("--refresh", action="store_true", help="refetch even if the cache exists")
    a = ap.parse_args()
    if os.path.exists(CACHE) and not a.refresh:
        with open(CACHE) as f:
            rows = [tuple(x if i in (3, 8) else int(x) for i, x in enumerate(r)) for r in csv.reader(f)]
    else:
        end = a.end_block or int(rpc("eth_blockNumber", []), 16)
        start = end - int(a.days * 86400)
        rows = fetch(start, end)
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        with open(CACHE, "w", newline="") as f:
            csv.writer(f).writerows(rows)
    kinds, signers = classify(rows)
    cex = cex_minutes(rows[0][2] - 120, rows[-1][2])
    basis = basis_series(rows, cex)
    total, by_sender, by_size, by_informed, by_ki = analyse(rows, cex, basis)
    by_kind = defaultdict(lambda: [0, 0.0, 0.0, 0, 0])  # swaps, volume, charge, charged, callers
    for sender, v in by_sender.items():
        k = by_kind[kinds[sender]]
        for i in range(4):
            k[i] += v[i]
        k[4] += 1
    days = (rows[-1][2] - rows[0][2]) / 86400
    top = sorted(by_sender.items(), key=lambda kv: -kv[1][2])
    result = {
        "pool": "Unichain v4 native ETH/USDC 5 bps",
        "first_block": rows[0][0], "last_block": rows[-1][0], "days": days,
        "first_ts": rows[0][2], "last_ts": rows[-1][2],
        "swaps": total[0], "volume_usd": total[1], "charge_usd": total[2], "charged_swaps": total[3],
        "by_size": {k: dict(zip(("swaps", "volume_usd", "charge_usd", "charged_swaps"), v))
                    for k, v in sorted(by_size.items(), key=lambda kv: [b[2] for b in SIZE_BUCKETS].index(kv[0]))},
        "by_informedness": {k: dict(zip(("swaps", "volume_usd", "charge_usd", "charged_swaps"), v))
                            for k, v in sorted(by_informed.items())},
        "by_caller_type_and_informedness": {
            f"{kt} / {info}": dict(zip(("swaps", "volume_usd", "charge_usd", "charged_swaps"), v))
            for (kt, info), v in sorted(_by_type(by_ki, kinds).items())},
        "by_caller_type": {k: dict(zip(("swaps", "volume_usd", "charge_usd", "charged_swaps", "callers"), v))
                           for k, v in sorted(by_kind.items())},
        "top_senders": [dict(zip(("swaps", "volume_usd", "charge_usd", "charged_swaps"), v), sender=s,
                             kind=kinds[s], **signers[s]) for s, v in top[:15]],
        "senders": len(by_sender),
    }
    # How the informed / uninformed split depends on the dead zone and the window.
    sweep = []
    k_z0, window0 = K_Z, WINDOW
    for kz in (1.0, 2.0):
        for win in (6, 12, 30, 60, 120, 300):
            globals()["K_Z"], globals()["WINDOW"] = kz, win
            t, _, _, inf, _ = analyse(rows, cex, basis)
            i, u = inf["informed (toward exchange price)"], inf["uninformed (away from exchange price)"]
            sweep.append({"k_z": kz, "window_s": win, "all_bps": 1e4 * t[2] / t[1],
                          "informed_bps": 1e4 * i[2] / i[1], "uninformed_bps": 1e4 * u[2] / u[1],
                          "informed_share_of_charge": i[2] / (i[2] + u[2])})
    globals()["K_Z"], globals()["WINDOW"] = k_z0, window0
    result["sweep"] = sweep
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(result, f, indent=2)
    print(f"{total[0]:,} swaps over {days:.2f} days, ${total[1]:,.0f} volume; Pawtom would have charged "
          f"${total[2]:,.0f} ({1e4 * total[2] / total[1]:.2f} bps of volume) on {total[3]:,} swaps "
          f"({100 * total[3] / total[0]:.1f}%)")
    print("\nby size:")
    for k, v in result["by_size"].items():
        print(f"  {k:>10}: {v['swaps']:>6,} swaps  ${v['volume_usd']:>14,.0f}  charge ${v['charge_usd']:>10,.0f} "
              f"({1e4 * v['charge_usd'] / v['volume_usd']:.2f} bps)  charged {100 * v['charged_swaps'] / v['swaps']:.1f}%")
    print("\nby informedness (did the swap move the pool toward Binance's close of its minute, less the basis?):")
    for k, v in result["by_informedness"].items():
        print(f"  {k:>38}: {v['swaps']:>6,} swaps  ${v['volume_usd']:>12,.0f}  charge ${v['charge_usd']:>8,.0f} "
              f"({1e4 * v['charge_usd'] / v['volume_usd']:.2f} bps)  share {100 * v['charge_usd'] / total[2]:.1f}%")
    print("\ndead zone and window (bps of each group's volume):")
    for r in sweep:
        print(f"  k_z {r['k_z']:.0f}  T {r['window_s']:>3} s: all {r['all_bps']:5.2f}  informed {r['informed_bps']:5.2f}  "
              f"uninformed {r['uninformed_bps']:5.2f}  ratio {r['informed_bps'] / r['uninformed_bps']:.2f}")
    print("\nby caller type and informedness:")
    for k, v in result["by_caller_type_and_informedness"].items():
        print(f"  {k:>62}: {v['swaps']:>6,} swaps  ${v['volume_usd']:>11,.0f}  charge ${v['charge_usd']:>7,.0f} "
              f"({1e4 * v['charge_usd'] / v['volume_usd']:.2f} bps)")
    print("\nby caller type (distinct signers of sampled transactions):")
    for k, v in result["by_caller_type"].items():
        print(f"  {k:>22}: {v['callers']:>3} callers {v['swaps']:>6,} swaps  ${v['volume_usd']:>12,.0f}  "
              f"charge ${v['charge_usd']:>8,.0f} ({1e4 * v['charge_usd'] / v['volume_usd']:.2f} bps)  "
              f"share {100 * v['charge_usd'] / total[2]:.1f}%  charged {100 * v['charged_swaps'] / v['swaps']:.1f}%")
    print(f"\nby caller ({len(by_sender)} callers), top 15 by charge:")
    for s in result["top_senders"]:
        print(f"  {s['sender']} {s['kind'][:6]:6s} {s['signers']:>2}/{s['sampled']:<2} {s['swaps']:>6,} swaps  ${s['volume_usd']:>13,.0f}  charge ${s['charge_usd']:>9,.0f} "
              f"({1e4 * s['charge_usd'] / max(s['volume_usd'], 1):.2f} bps)  share {100 * s['charge_usd'] / total[2]:.1f}%")


if __name__ == "__main__":
    main()
