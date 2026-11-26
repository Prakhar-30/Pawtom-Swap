#!/usr/bin/env python3
"""Pooled out-of-sample result (PREREGISTRATION.md criterion 2): the three unseen ETH/USDC weeks together.

Each week runs through its own mechanism state (as a deployed hook would), then the swaps and charges are pooled and
resampled by whole hours for 90% intervals.

Usage: python3 model/pooled.py   (writes model/results/flows/pooled_oos.json)
"""
import json
import os

import flow_eval as fe

WEEKS = ["unichain-ethusdc-nov01", "unichain-ethusdc-nov08", "unichain-ethusdc-nov19"]
MECHS = ["Pawtom v7 (momentum + priority)", "Pawtom v8 candidate (priority rate)", "Pawtom v7 momentum only",
         "Pawtom v6 (deployed)"]


def main():
    data = [fe.prepare(w) for w in WEEKS]
    out = {}
    for name in MECHS:
        swaps, ch = [], []
        for ds, sw, sigma0 in data:
            ch += fe.charges(sw, fe.mechanisms(ds, sigma0)[name]())
            swaps += sw
        res = {}
        for h in (0, 10, 60):
            m = fe.summarize(swaps, ch, h)
            m["auc"] = fe.auc(swaps, ch, h)
            m["ci90"] = fe.bootstrap(swaps, ch, h, 1000)
            res[h] = m
        out[name] = res
        r = res[10]
        print(f"{name:<36} pooled 10 s: ratio {r['ratio']:.2f} [{r['ci90']['ratio'][0]:.2f}, {r['ci90']['ratio'][1]:.2f}]"
              f"  recovered {100 * r['recovered']:.1f}% [{100 * r['ci90']['recovered'][0]:.1f}, {100 * r['ci90']['recovered'][1]:.1f}]"
              f"  priced out {100 * r['killed_share']:.1f}%  small {r['small_bps']:.2f} bps  AUC {r['auc']:.3f}"
              f"   (0 s {res[0]['ratio']:.2f}, 60 s {res[60]['ratio']:.2f})")
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results", "flows", "pooled_oos.json")
    json.dump({"weeks": WEEKS, "swaps": sum(len(d[1]) for d in data), "results": out}, open(path, "w"), indent=2)


if __name__ == "__main__":
    main()
