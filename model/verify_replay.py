#!/usr/bin/env python3
"""Check an on-chain history replay (script/04_ReplayHistory.s.sol) against the model, step by step.

Reads forge's broadcast receipts, takes each PoolManager Swap event as one day of history, and compares the charge in
the same transaction with the model. The charge is the PoolManager's Donate sent by the hook, plus the hook's ChargeHeld,
minus its Donated (held charges paid out); hooks deployed before the event was dropped emit CollapseCharge instead. The model is re-run with the real block timestamps of the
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
COLLAPSE_CHARGE = "0xe8602b0f068c4ba5c17a2b58f71f1587b902ce91f23d8a369b45caf2697b8824"  # hooks v1-v4
PM_DONATE = "0x29ef05caaff9404b7cb6d1c0e9bbae9eaa7ab2541feba1a9c4248594c08156cb"  # Donate(bytes32,address,uint256,uint256)
CHARGE_HELD = "0x3aea73074c93dd8a9d9473ac6ca40b8a2295d05c43084fc6abbaa2cff2cd9788"
DONATED = "0x71bcbe130500f48d1ab573d85084501763aa82b68198d289065de28db3cee786"


def words(data):
    raw = bytes.fromhex(data[2:])
    return [int.from_bytes(raw[i:i + 32], "big") for i in range(0, len(raw), 32)]


def charge_of(logs):
    """The charge in one swap transaction."""
    old = [words(lg["data"])[1] for lg in logs if lg["topics"][0] == COLLAPSE_CHARGE]  # (currency, amount, avgK)
    if old:
        return sum(old)
    hooks = {lg["address"].lower() for lg in logs if lg["topics"][0] in (CHARGE_HELD, DONATED)}
    charge = 0
    for lg in logs:
        t = lg["topics"][0]
        if t == PM_DONATE:
            sender = "0x" + lg["topics"][2][-40:]
            # The replay's transactions only swap, so every donation is the hook's; with a known hook, check it.
            if not hooks or sender.lower() in hooks:
                charge += sum(words(lg["data"]))
        elif t == CHARGE_HELD:
            charge += sum(words(lg["data"]))
        elif t == DONATED:
            charge -= sum(words(lg["data"]))
    return charge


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
            swaps.append((int(r["blockNumber"], 16), r["transactionHash"], charge_of(r["logs"])))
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
