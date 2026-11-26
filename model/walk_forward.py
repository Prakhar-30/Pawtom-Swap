#!/usr/bin/env python3
"""Walk-forward: are v7's frozen parameters robust, or would tuning them each week do better on the next week?

For each pair of consecutive spans (train, test) of the Unichain ETH/USDC pool, a grid of v7 parameter sets is run on
the train span; the set chosen by a fixed rule is then run on the test span, next to the frozen defaults.

Selection rule (fixed in PREREGISTRATION.md before running): on the train span, among the sets with
  ratio >= 1 at 0, 10 and 60 s,  small swaps <= 1.5 bps,  priced out <= 15% at 10 s,
choose the one that recovers the most informed profit at 10 s.

If tuned sets beat the defaults on the following week by a clear margin, the defaults are a weak point and per-pool
tuning belongs in the product. If not, the defaults are robust and tuning is overfitting.

Usage: python3 model/walk_forward.py     (writes model/results/walk_forward.json)
"""
import itertools
import json
import os

import flow_eval as fe

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "results", "walk_forward.json")
SPANS = ["unichain-ethusdc-nov01", "unichain-ethusdc-nov08", "unichain-ethusdc-nov15", "unichain-ethusdc-nov19"]
H = (0, 10, 60)

GRID = dict(
    cap_m=[0.0001, 0.0002, 0.0003, 0.0004],
    k_w=[0.7, 1.1, 1.6],
    k_z=[0.0, 0.111, 0.333],
    floor=[5e7, 1e8, 2.5e8, 5e8],
    k_p=[1e5, 3e5, 1e6],
    cap_p=[0.0005, 0.001],
)


def run(ds, swaps, sigma0, over):
    ch = fe.charges(swaps, fe.pawtom_v7(ds, **fe.v7_params(ds, sigma0, **over)))
    return {h: fe.summarize(swaps, ch, h) for h in H}


def eligible(m):
    return all(m[h]["ratio"] >= 1 for h in H) and m[10]["small_bps"] <= 1.5 and m[10]["killed_share"] <= 0.15


def brief(m):
    return {f"h{h}": {k: round(m[h][k], 4) for k in ("ratio", "recovered", "killed_share", "small_bps")} for h in H}


def main():
    data = {n: fe.prepare(n) for n in SPANS}
    keys = list(GRID)
    combos = [dict(zip(keys, v)) for v in itertools.product(*GRID.values())]
    out = []
    for train, test in zip(SPANS, SPANS[1:]):
        ds, swaps, sigma0 = data[train]
        scored = []
        for c in combos:
            m = run(ds, swaps, sigma0, c)
            if eligible(m):
                scored.append((m[10]["recovered"], c, m))
        scored.sort(key=lambda x: -x[0])
        best = scored[0][1] if scored else {}
        tds, tswaps, tsigma0 = data[test]
        tuned = run(tds, tswaps, tsigma0, best)
        frozen = run(tds, tswaps, tsigma0, {})
        row = {"train": train, "test": test, "eligible_sets": len(scored), "of": len(combos), "chosen": best,
               "train_chosen": brief(scored[0][2]) if scored else None,
               "test_tuned": brief(tuned), "test_frozen": brief(frozen),
               "test_tuned_passes": eligible(tuned), "test_frozen_passes": eligible(frozen)}
        out.append(row)
        print(f"{train} -> {test}: {len(scored)}/{len(combos)} sets eligible; chosen {best}")
        for label, m in (("tuned", tuned), ("frozen", frozen)):
            print(f"   {label:<7} ratio " + " ".join(f"{m[h]['ratio']:.2f}" for h in H)
                  + f"  recovered@10 {100 * m[10]['recovered']:.1f}%  killed@10 {100 * m[10]['killed_share']:.1f}%"
                  f"  small {m[10]['small_bps']:.2f} bps  passes {eligible(m)}")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump({"grid": GRID, "rule": "max recovered@10 s.t. ratio>=1 @0/10/60, small<=1.5bps, killed@10<=15%",
               "steps": out}, open(OUT, "w"), indent=2)


if __name__ == "__main__":
    main()
