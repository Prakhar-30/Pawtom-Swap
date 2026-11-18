#!/usr/bin/env python3
"""Check an on-chain history replay (script/04_ReplayHistory.s.sol) against the model, step by step.

Reads forge's broadcast receipts, takes each PoolManager Swap event as one day of history, and compares the hook's
CollapseCharge in the same transaction with the model. The model is re-run with the real block timestamps of the
pool's creation and of every swap (fetched over RPC), because the hook folds the actually elapsed seconds into its
volatility estimate. Also checks that every swap landed in a later block than the one before.

Usage: python3 model/verify_replay.py --rpc <url> broadcast/04_ReplayHistory.s.sol/<chain>/run-*.json ...
       Pass every run of the replay, in order, starting with the one that created the pool.
"""
import argparse
import csv
import json
import os
import urllib.request

from history import simulate

HERE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(HERE, "history", "eth_usdc_daily.csv")
SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f"
INITIALIZE = "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438"
COLLAPSE_CHARGE = "0xe8602b0f068c4ba5c17a2b58f71f1587b902ce91f23d8a369b45caf2697b8824"


def rpc(url, method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(url, body, {"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)["result"]


def receipts(files):
    out = []
    for path in files:
        with open(path) as f:
            out += json.load(f)["receipts"]
    return sorted(out, key=lambda r: (int(r["blockNumber"], 16), int(r["transactionIndex"], 16)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rpc", required=True)
    ap.add_argument("files", nargs="+")
    a = ap.parse_args()

    init_block, swaps = None, []
    for r in receipts(a.files):
        topics = [lg["topics"][0] for lg in r.get("logs", [])]
        if INITIALIZE in topics:
            init_block = int(r["blockNumber"], 16)
        if SWAP in topics:
            charge = 0
            for lg in r["logs"]:
                if lg["topics"][0] == COLLAPSE_CHARGE:
                    charge += int.from_bytes(bytes.fromhex(lg["data"][2:])[32:64], "big")  # (currency, amount, avgK)
            swaps.append((int(r["blockNumber"], 16), r["transactionHash"], charge))
    if init_block is None:
        raise SystemExit("no pool initialisation in these runs: pass every run, starting with the first")

    ts = {}
    for b in {init_block, *(s[0] for s in swaps)}:
        ts[b] = int(rpc(a.rpc, "eth_getBlockByNumber", [hex(b), False])["timestamp"], 16)

    with open(CSV) as f:
        rows = [(int(r["day_unix"]), float(r["close"]), int(r["sqrt_price_x96"])) for r in csv.DictReader(f)]
    n = len(swaps)
    model = simulate(rows[: n + 1], [ts[init_block]] + [ts[s[0]] for s in swaps])

    bad, same_block, prev_block = 0, 0, init_block
    total_want = total_got = 0
    for i, (block, tx, got) in enumerate(swaps):
        want = model[i + 1][5]
        ok = (got == 0) if want == 0 else abs(got - want) <= 1e-6 * want
        if not ok:
            bad += 1
            if bad <= 10:
                print(f"step {i + 1} (day {rows[i + 1][0]}) tx {tx}: charge {got}, model {want}")
        if block <= prev_block:
            same_block += 1
        prev_block = block
        total_want += want
        total_got += got
    print(f"{n} swaps checked (days 1..{n}); {n - bad} match the model, {bad} differ; "
          f"{same_block} shared a block with the previous swap")
    if total_want:
        print(f"total collapse charge on chain {total_got}, model {total_want} "
              f"({100 * total_got / total_want:.6f}%)")
    raise SystemExit(1 if bad or same_block else 0)


if __name__ == "__main__":
    main()
