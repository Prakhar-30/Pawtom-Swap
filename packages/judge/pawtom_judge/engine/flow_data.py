#!/usr/bin/env python3
"""Real-flow datasets for judging charge mechanisms: any Uniswap v4 pool, any span of days.

A dataset is one pool over one span of UTC days. For it this script fetches, into model/data/flows/<name>/ (untracked):

  swaps.csv   every Swap of the pool: block, log index, block time, sender, amount0, amount1 (the swapper's deltas,
              raw units), sqrtPriceX96, liquidity, tx hash, and the LP fee the swap paid (pips; dynamic-fee pools vary)
  meta.csv    per transaction: signer, target, index in the block, priority fee per gas (wei), base fee, gas used.
              Only fetched for pools with an ETH side (the priority charge needs one), unless --meta is given.

and the reference exchange's one-second closes for those days into model/data/binance/ (untracked).

Every pool is described by on-chain facts only (its PoolManager, pool id, token decimals and which side is the base
asset); the Binance symbol is the fair-value reference the judge uses, never something a mechanism sees.

Usage:
  python3 model/flow_data.py --list
  python3 model/flow_data.py unichain-ethusdc-nov19
  python3 model/flow_data.py --all
"""
import argparse
import concurrent.futures as cf
import csv
import datetime as dt
import json
import os
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
FLOWS = os.path.join(HERE, "data", "flows")
BINANCE = os.path.join(HERE, "data", "binance")
SWAP_TOPIC = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f"

CHAINS = {
    "unichain": {"rpc": "https://mainnet.unichain.org", "pool_manager": "0x1F98400000000000000000000000000000000004",
                 "block_time": 1},
    # 12 s slots, but a missed slot shifts every later block: timestamps are read per block, not interpolated.
    "ethereum": {"rpc": "https://ethereum-rpc.publicnode.com", "pool_manager": "0x000000000004444c5dc75cB358380D2e3dE08A90",
                 "block_time": 12, "chunk": 500, "workers": 1,
                 "log_window": 9_900},  # this public node serves eth_getLogs for only the last ~10,000 blocks
}

# The pools. `base` is the side priced against the quote (fair value = Binance <symbol> close); `eth` is the side that
# is ETH or WETH, if any (the priority charge is priced in ETH, so it is off without one, as in the hook).
POOLS = {
    "unichain-ethusdc-5": dict(chain="unichain", pool_id="0x3258f413c7a88cda2fa8709a589d221a80f6574f63df5a5b6774485d8acc39d9",
                               dec=(18, 6), base=0, eth=0, symbol="ETHUSDC", fee=0.0005,
                               label="ETH/USDC 5 bps (Unichain)"),
    "unichain-solusdc-3": dict(chain="unichain", pool_id="0x75b19237e8069600566be945953c5fd815cdfb26bd3972821d0ae8d6b7d5e51d",
                               dec=(6, 9), base=1, eth=None, symbol="SOLUSDC", fee=0.0003,
                               label="SOL/USDC 3 bps (Unichain)"),
    "unichain-wbtcusdt0-5": dict(chain="unichain", pool_id="0x05dbb214bd7b9461f9c2f6690b612629b65b9f81d7312fdd3e552d2dda85f771",
                                 dec=(8, 6), base=0, eth=None, symbol="BTCUSDT", fee=0.0005,
                                 label="WBTC/USDT0 5 bps (Unichain)"),
    "unichain-usdchype-5": dict(chain="unichain", pool_id="0xc4f393785b36430779a93eedd52dd20857a46142bbe48c88d4c655303a53279c",
                                dec=(6, 18), base=1, eth=None, symbol="HYPEUSDC", fee=0.0005,
                                label="HYPE/USDC 5 bps (Unichain)"),
    # A cross pair: fair value is Binance ETHBTC (BTC per ETH), and the quote (WBTC) is valued in dollars at Binance
    # BTCUSDT so sizes and markouts are in USD like every other pool.
    "unichain-ethwbtc-5": dict(chain="unichain", pool_id="0x51f9d63dda41107d6513047f7ed18133346ce4f3f4c4faf899151d8939b3496e",
                               dec=(18, 8), base=0, eth=0, symbol="ETHBTC", quote_usd="BTCUSDT", fee=0.0005,
                               label="ETH/WBTC 5 bps (Unichain)"),
    # Uniswap Labs' VolatilePair hook (hooklist: VolatilePairHook, 0x000022Ec4eBD6b12294396E852E4C3876b253Cc0): a dynamic
    # LP fee set by trade direction from recent price moves. Native ETH / USDC, tick spacing 4. The Swap event's fee
    # field is the fee each swap actually paid.
    "ethereum-volatilepair-ethusdc": dict(chain="ethereum",
                                          pool_id="0x98316e8405502774a5d0a0761276b5d26505a8195c1905169864008d5e7a3eea",
                                          dec=(18, 6), base=0, eth=0, symbol="ETHUSDC", fee=0.0005,
                                          label="ETH/USDC VolatilePair (Ethereum)"),
    "unichain-ethusdt0-5": dict(chain="unichain", pool_id="0x04b7dd024db64cfbe325191c818266e4776918cd9eaf021c26949a859e654b16",
                                dec=(18, 6), base=0, eth=0, symbol="ETHUSDT", fee=0.0005,
                                label="ETH/USDT0 5 bps (Unichain)"),
}


def days(first, last):
    d0, d1 = dt.date.fromisoformat(first), dt.date.fromisoformat(last)
    return [(d0 + dt.timedelta(n)).isoformat() for n in range((d1 - d0).days + 1)]


# Datasets: a pool over a span of days. "dev" is the span the v7 design and its parameters were chosen on; every other
# span is out of sample for v7's frozen parameters.
DATASETS = {
    "unichain-ethusdc-nov15": dict(pool="unichain-ethusdc-5", days=days("2026-11-15", "2026-11-18"), role="dev"),
    "unichain-ethusdc-nov01": dict(pool="unichain-ethusdc-5", days=days("2026-11-01", "2026-11-07"), role="oos"),
    "unichain-ethusdc-nov08": dict(pool="unichain-ethusdc-5", days=days("2026-11-08", "2026-11-14"), role="oos"),
    "unichain-ethusdc-nov19": dict(pool="unichain-ethusdc-5", days=days("2026-11-19", "2026-11-25"), role="oos"),
    "unichain-solusdc-nov19": dict(pool="unichain-solusdc-3", days=days("2026-11-19", "2026-11-25"), role="oos"),
    "unichain-wbtcusdt0-nov19": dict(pool="unichain-wbtcusdt0-5", days=days("2026-11-19", "2026-11-25"), role="oos"),
    "unichain-usdchype-nov19": dict(pool="unichain-usdchype-5", days=days("2026-11-19", "2026-11-25"), role="oos"),
    "unichain-ethwbtc-nov19": dict(pool="unichain-ethwbtc-5", days=days("2026-11-19", "2026-11-25"), role="oos"),
    "unichain-ethusdt0-nov19": dict(pool="unichain-ethusdt0-5", days=days("2026-11-19", "2026-11-25"), role="oos"),
    "ethereum-volatilepair-nov19": dict(pool="ethereum-volatilepair-ethusdc", days=days("2026-11-19", "2026-11-25"),
                                        role="competitor"),
    # PREREGISTRATION.md amendment 4a: what the RPC's log window covers of Nov 25.
    "ethereum-volatilepair-nov25": dict(pool="ethereum-volatilepair-ethusdc", days=["2026-11-25"], role="competitor"),
}


def spec(name):
    d = dict(DATASETS[name])
    d.update(POOLS[d["pool"]])
    d.update(CHAINS[d["chain"]])
    d["name"] = name
    d["dir"] = os.path.join(FLOWS, name)
    return d


# --------------------------------------------------------------------------------------------------------- JSON-RPC

def rpc(url, method, params, retries=7):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    for i in range(retries):
        try:
            req = urllib.request.Request(url, body, {"content-type": "application/json", "user-agent": "pawtom-flow-data/1"})
            with urllib.request.urlopen(req, timeout=90) as r:
                out = json.load(r)
            if "error" in out:
                raise RuntimeError(out["error"])
            return out["result"]
        except Exception:  # noqa: BLE001 - public RPC hiccups and rate limits: back off and retry
            if i == retries - 1:
                raise
            time.sleep(min(60, 2 ** i))


def rpc_batch(url, calls, retries=8):
    body = json.dumps([{"jsonrpc": "2.0", "id": i, "method": m, "params": p} for i, (m, p) in enumerate(calls)])
    for i in range(retries):
        try:
            req = urllib.request.Request(url, body.encode(), {"content-type": "application/json", "user-agent": "pawtom-flow-data/1"})
            with urllib.request.urlopen(req, timeout=120) as r:
                out = json.load(r)
            res = {o["id"]: o.get("result") for o in out}
            if any(res.get(k) is None for k in range(len(calls))):
                raise RuntimeError("missing results")
            return [res[k] for k in range(len(calls))]
        except Exception:  # noqa: BLE001
            if i == retries - 1:
                raise
            time.sleep(min(60, 2 ** i))


def block_at(url, ts):
    """The first block with timestamp >= ts (binary search)."""
    head = int(rpc(url, "eth_blockNumber", []), 16)
    lo, hi = max(1, head - 4_000_000), head  # public nodes prune old history; 4M blocks is >46 days even at 1 s
    while lo < hi:
        mid = (lo + hi) // 2
        t = int(rpc(url, "eth_getBlockByNumber", [hex(mid), False])["timestamp"], 16)
        if t < ts:
            lo = mid + 1
        else:
            hi = mid
    return lo


def signed(word):
    v = int(word, 16)
    return v - (1 << 256) if v >> 255 else v


# ------------------------------------------------------------------------------------------------------------ swaps

def fetch_swaps(s, workers=None):
    workers = workers or s.get("workers", 3)
    path = os.path.join(s["dir"], "swaps.csv")
    if os.path.exists(path):
        print(f"{s['name']}: swaps cached")
        return
    os.makedirs(s["dir"], exist_ok=True)
    url = s["rpc"]
    t0 = int(dt.datetime.fromisoformat(s["days"][0] + "T00:00:00+00:00").timestamp())
    t1 = int(dt.datetime.fromisoformat(s["days"][-1] + "T00:00:00+00:00").timestamp()) + 86400
    b0, b1 = block_at(url, t0), block_at(url, t1) - 1
    if s.get("log_window"):  # the node's log history is limited: start where it begins, and record that
        b0 = max(b0, int(rpc(url, "eth_blockNumber", []), 16) - s["log_window"])
    anchor_t = {}

    def ts(block):  # blocks are block_time apart; anchor every 3,600 blocks and check the anchors agree
        a = block - block % 3600
        if a not in anchor_t:
            anchor_t[a] = int(rpc(url, "eth_getBlockByNumber", [hex(a), False])["timestamp"], 16)
        return anchor_t[a] + (block - a) * s["block_time"]

    def chunk(lo):
        hi = min(lo + step - 1, b1)
        logs = rpc(url, "eth_getLogs", [{"fromBlock": hex(lo), "toBlock": hex(hi), "address": s["pool_manager"],
                                         "topics": [SWAP_TOPIC, s["pool_id"]]}])
        out = []
        for lg in logs:
            w = [lg["data"][2 + i:2 + i + 64] for i in range(0, len(lg["data"]) - 2, 64)]
            b = int(lg["blockNumber"], 16)
            out.append((b, int(lg["logIndex"], 16), "0x" + lg["topics"][2][-40:], signed(w[0]), signed(w[1]),
                        int(w[2], 16), int(w[3], 16), lg["transactionHash"], int(w[5], 16)))
        return out

    rows = []
    step = s.get("chunk", 1000)
    starts = list(range(b0, b1 + 1, step))
    with cf.ThreadPoolExecutor(workers) as ex:
        for n, part in enumerate(ex.map(chunk, starts), 1):
            rows.extend(part)
            if n % 50 == 0 or n == len(starts):
                print(f"\r{s['name']}: blocks {n * step:>8}/{b1 - b0 + 1}, swaps {len(rows)}", end="", flush=True)
    print()
    rows.sort()
    if s["block_time"] != 1:
        exact = {}
        blocks = sorted({r[0] for r in rows})
        for k in range(0, len(blocks), 10):
            part = blocks[k:k + 10]
            for b, blk in zip(part, rpc_batch(url, [("eth_getBlockByNumber", [hex(b), False]) for b in part])):
                exact[b] = int(blk["timestamp"], 16)
        ts = exact.__getitem__
    # timestamps after the parallel fetch, so anchors are fetched once
    with open(path + ".tmp", "w", newline="") as f:
        w = csv.writer(f)
        for r in rows:
            w.writerow([r[0], r[1], ts(r[0]), *r[2:]])
    os.replace(path + ".tmp", path)
    # Check the 1 s block-time assumption against real timestamps at the span's ends.
    for b in ((b0, b1) if s["block_time"] == 1 else ()):
        real = int(rpc(url, "eth_getBlockByNumber", [hex(b), False])["timestamp"], 16)
        assert real == ts(b), f"block time drift at {b}: {real} vs {ts(b)}"
    json.dump({"first_block": b0, "last_block": b1, "swaps": len(rows),
               "first_time": ts(rows[0][0]) if rows else None, "last_time": ts(rows[-1][0]) if rows else None},
              open(os.path.join(s["dir"], "span.json"), "w"))


# ------------------------------------------------------------------------------------------------- tx metadata

def fetch_meta(s, workers=3, batch=10):
    path = os.path.join(s["dir"], "meta.csv")
    swaps = list(csv.reader(open(os.path.join(s["dir"], "swaps.csv"))))
    done = set()
    if os.path.exists(path):
        done = {r[0] for r in csv.reader(open(path))}
    hashes = sorted({r[8] for r in swaps} - done)
    print(f"{s['name']}: {len(done)} tx cached, {len(hashes)} to fetch")
    url = s["rpc"]
    base_fee = {}

    def work(chunk):
        receipts = rpc_batch(url, [("eth_getTransactionReceipt", [h]) for h in chunk])
        need = sorted({r["blockNumber"] for r in receipts} - set(base_fee))
        for j in range(0, len(need), batch):
            got = rpc_batch(url, [("eth_getBlockByNumber", [b, False]) for b in need[j:j + batch]])
            for b, blk in zip(need[j:j + batch], got):
                base_fee[b] = int(blk["baseFeePerGas"], 16)
        rows = []
        for h, r in zip(chunk, receipts):
            base = base_fee[r["blockNumber"]]
            rows.append([h, r["from"].lower(), (r["to"] or "").lower(), int(r["transactionIndex"], 16),
                         int(r["effectiveGasPrice"], 16) - base, base, int(r["gasUsed"], 16)])
        return rows

    chunks = [hashes[k:k + batch] for k in range(0, len(hashes), batch)]
    with open(path, "a", newline="") as f, cf.ThreadPoolExecutor(workers) as ex:
        w = csv.writer(f)
        for n, rows in enumerate(ex.map(work, chunks), 1):
            w.writerows(rows)
            if n % 100 == 0 or n == len(chunks):
                f.flush()
                print(f"\r{s['name']}: tx {n * batch}/{len(hashes)}", end="", flush=True)
    print()


# ----------------------------------------------------------------------------------------------- Binance 1 s

def fetch_binance(symbol, day):
    os.makedirs(BINANCE, exist_ok=True)
    path = os.path.join(BINANCE, f"{symbol}-1s-{day}.zip")
    if os.path.exists(path):
        return path
    url = f"https://data.binance.vision/data/spot/daily/klines/{symbol}/1s/{symbol}-1s-{day}.zip"
    for i in range(6):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                data = r.read()
            with open(path + ".tmp", "wb") as f:
                f.write(data)
            os.replace(path + ".tmp", path)
            return path
        except Exception:  # noqa: BLE001
            if i == 5:
                raise
            time.sleep(2 ** i)


def binance_days(s, before=7):
    """The dataset's days plus `before` days ahead of it, for volatility calibrated on the past only."""
    first = dt.date.fromisoformat(s["days"][0])
    return [(first - dt.timedelta(n)).isoformat() for n in range(before, 0, -1)] + s["days"]


def fetch(name, meta=None):
    s = spec(name)
    for day in binance_days(s):
        fetch_binance(s["symbol"], day)
        if s.get("quote_usd"):
            fetch_binance(s["quote_usd"], day)
    fetch_swaps(s)
    if meta or (meta is None and s["eth"] is not None):
        fetch_meta(s)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--meta", action="store_true", help="fetch tx metadata even without an ETH side")
    a = ap.parse_args()
    if a.list:
        for n, d in DATASETS.items():
            s = spec(n)
            print(f"{n:<28} {s['label']:<28} {d['days'][0]} .. {d['days'][-1]}  {d['role']}")
        return
    for n in (DATASETS if a.all else a.names):
        if n == "unichain-ethusdc-nov15":
            continue  # the dev span lives in model/data/ (flow_eval.py reads it from there)
        fetch(n, True if a.meta else None)


if __name__ == "__main__":
    main()
