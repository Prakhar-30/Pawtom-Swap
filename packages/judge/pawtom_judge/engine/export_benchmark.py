#!/usr/bin/env python3
"""Export the judge's results as one scoreboard: model/results/benchmark.json.

For every dataset judged at a 10 s markout (model/results/flows/<dataset>_h10.json) and the pooled out-of-sample
ETH/USDC weeks (model/results/flows/pooled_oos.json), one row per mechanism: informed / uninformed charge per dollar
with its 90% interval, AUC, recovered, priced out, the charge on swaps under $1k, and the dataset's role and
eligibility (PREREGISTRATION.md). The SDK's MCP server and the REST API serve this file.

Usage: python3 model/export_benchmark.py
"""
import glob
import json
import os

import flow_data

HERE = os.path.dirname(os.path.abspath(__file__))
FLOWS = os.path.join(HERE, "results", "flows")
OUT = os.path.join(HERE, "results", "benchmark.json")

# Datasets that cannot test a mechanism (PREREGISTRATION.md, amendment 1): one bot's dust flow, under $1M a week.
INELIGIBLE = {"unichain-solusdc-nov19": "one bot's dust flow ($79k a week)",
              "unichain-wbtcusdt0-nov19": "one bot's dust flow ($51k a week)"}


def row(m):
    ci = m.get("ci90", {})
    r = lambda x: round(x, 4) if isinstance(x, float) else x
    return {
        "mechanism": m["mechanism"],
        "ratio": r(m["ratio"]), "ratio_ci90": [r(v) for v in ci.get("ratio", [])] or None,
        "auc": r(m.get("auc")) if m.get("auc") is not None else None,
        "recovered": r(m["recovered"]), "priced_out": r(m["killed_share"]), "small_swaps_bps": r(m["small_bps"]),
        "informed_bps": r(m["toxic_bps"]), "uninformed_bps": r(m["benign_bps"]),
    }


def main():
    out = {"horizon_s": 10, "metric": "charge per dollar on informed flow / on uninformed flow, labelled by markout "
           "against Binance's one-second price", "datasets": []}
    for path in sorted(glob.glob(os.path.join(FLOWS, "*_h10.json"))):
        name = os.path.basename(path)[: -len("_h10.json")]
        d = json.load(open(path))
        spec = flow_data.spec(name) if name in flow_data.DATASETS else {}
        out["datasets"].append({
            "dataset": name,
            "pool": spec.get("label"),
            "days": [spec["days"][0], spec["days"][-1]] if spec.get("days") else None,
            "role": spec.get("role"),
            "eligible": name not in INELIGIBLE,
            "note": INELIGIBLE.get(name),
            "swaps": d.get("swaps"),
            "results": [row(m) for m in d["results"]],
        })
    pooled = os.path.join(FLOWS, "pooled_oos.json")
    if os.path.exists(pooled):
        p = json.load(open(pooled))
        out["pooled_oos"] = {"weeks": p["weeks"], "swaps": p["swaps"],
                             "results": [dict(row(dict(v["10"], mechanism=k))) for k, v in p["results"].items()]}
    json.dump(out, open(OUT, "w"), indent=2)
    print(f"{len(out['datasets'])} datasets -> {OUT}")


if __name__ == "__main__":
    main()
