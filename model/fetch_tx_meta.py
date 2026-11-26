#!/usr/bin/env python3
"""Per-swap transaction metadata for the real Unichain ETH/USDC swaps in data/unichain_ethusdc_swaps.csv.

For every swap's transaction: the signer, the target contract, its position in the block, and the priority fee it
paid per gas (effective gas price minus the block's base fee). Unichain orders transactions within a block by
priority fee, so the fee a swap bid is something a hook can read (tx.gasprice - block.basefee) without any oracle.

Writes data/unichain_tx_meta.csv (cache, untracked): tx hash, from, to, tx index, priority fee per gas (wei),
base fee (wei), gas used.

Usage: python3 model/fetch_tx_meta.py
"""
import csv
import json
import os
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
RPC = "https://mainnet.unichain.org"
SWAPS = os.path.join(HERE, "data", "unichain_ethusdc_swaps.csv")
OUT = os.path.join(HERE, "data", "unichain_tx_meta.csv")
BATCH = 10


def batch(calls, retries=6):
    body = json.dumps([{"jsonrpc": "2.0", "id": i, "method": m, "params": p} for i, (m, p) in enumerate(calls)])
    for i in range(retries):
        try:
            req = urllib.request.Request(RPC, body.encode(), {"content-type": "application/json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                out = json.load(r)
            res = {o["id"]: o.get("result") for o in out}
            if any(res.get(k) is None for k in range(len(calls))):
                raise RuntimeError("missing results")
            return [res[k] for k in range(len(calls))]
        except Exception:  # noqa: BLE001 - public RPC rate limits: back off and retry
            if i == retries - 1:
                raise
            time.sleep(2 ** i)


def main():
    swaps = list(csv.reader(open(SWAPS)))
    done = {}
    if os.path.exists(OUT):
        for r in csv.reader(open(OUT)):
            done[r[0]] = r
    hashes = sorted({r[8] for r in swaps} - set(done))
    blocks = {}
    print(f"{len(done)} cached, {len(hashes)} to fetch")
    with open(OUT, "a", newline="") as f:
        w = csv.writer(f)
        for k in range(0, len(hashes), BATCH):
            chunk = hashes[k:k + BATCH]
            receipts = batch([("eth_getTransactionReceipt", [h]) for h in chunk])
            need = sorted({r["blockNumber"] for r in receipts} - set(blocks))
            for j in range(0, len(need), BATCH):
                got = batch([("eth_getBlockByNumber", [b, False]) for b in need[j:j + BATCH]])
                for b, blk in zip(need[j:j + BATCH], got):
                    blocks[b] = int(blk["baseFeePerGas"], 16)
            for h, r in zip(chunk, receipts):
                base = blocks[r["blockNumber"]]
                prio = int(r["effectiveGasPrice"], 16) - base
                w.writerow([h, r["from"].lower(), (r["to"] or "").lower(), int(r["transactionIndex"], 16), prio, base,
                            int(r["gasUsed"], 16)])
            f.flush()
            print(f"\r{k + len(chunk)}/{len(hashes)}", end="", flush=True)
    print()


if __name__ == "__main__":
    main()
