"""pawtom-judge: score swap-fee mechanisms on real swap flow.

    pawtom-judge datasets                         the built-in datasets (plus any --pools file)
    pawtom-judge fetch NAME                       download a dataset's swaps, priority fees and reference prices
    pawtom-judge score NAME [options]             judge every mechanism on it (and yours, with --mechanism)
    pawtom-judge export                           write results/benchmark.json from the scored datasets

Options for fetch / score:
    --pools FILE        a JSON file defining extra pools and datasets (and chains), see README.md
    --home DIR          where data and results live (default: the repository's model/ when run inside it,
                        else ~/.pawtom-judge; or $PAWTOM_JUDGE_HOME)
Options for score:
    --horizon S         markout horizon in seconds (0, 2, 10 or 60; default 10)
    --bootstrap N       hour-block bootstrap draws for 90% intervals (default 500; 0 to skip)
    --mechanism FILE    a Python file defining make(ds, swaps, sigma0) -> rate_fn(swap) -> fraction of output
    --fee-field         also judge the LP fee each swap actually paid (the Swap event's fee): for dynamic-fee hooks
    --save              write the results to results/flows/<name>_h<horizon>.json (export reads them)
"""
import argparse
import importlib.util
import json
import os
import sys

ENGINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "engine")
sys.path.insert(0, ENGINE)  # the engine's modules import each other by plain name

import flow_data  # noqa: E402
import flow_eval as fe  # noqa: E402
import export_benchmark  # noqa: E402


def find_repo_model():
    d = os.getcwd()
    while True:
        cand = os.path.join(d, "model")
        if os.path.exists(os.path.join(cand, "flow_eval.py")) and os.path.exists(os.path.join(cand, "PREREGISTRATION.md")):
            return cand
        up = os.path.dirname(d)
        if up == d:
            return None
        d = up


def setup_home(home):
    """Point the engine at a workspace: data/ (fetched flows and prices) and results/ (judgements)."""
    repo = find_repo_model()
    home = home or os.environ.get("PAWTOM_JUDGE_HOME") or repo or os.path.expanduser("~/.pawtom-judge")
    home = os.path.abspath(home)
    flow_data.FLOWS = os.path.join(home, "data", "flows")
    flow_data.BINANCE = os.path.join(home, "data", "binance")
    fe.HERE = home
    fe.OUT = os.path.join(home, "results", "flow_eval_h{horizon}.json")
    fe.OUT_DATASET = os.path.join(home, "results", "flows", "{name}_h{horizon}.json")
    export_benchmark.FLOWS = os.path.join(home, "results", "flows")
    export_benchmark.OUT = os.path.join(home, "results", "benchmark.json")
    if not os.path.exists(os.path.join(home, "data", "unichain_ethusdc_swaps.csv")):
        fe.DEV = "__none__"  # outside the repository the dev span is fetched like any other dataset
    return home


def load_pools(path):
    """Extra chains, pools and datasets from a JSON file:
    {"chains": {...}, "pools": {"name": {chain, pool_id, dec, base, eth, symbol, fee, label}},
     "datasets": {"name": {"pool": "...", "days": ["YYYY-MM-DD", "YYYY-MM-DD"], "role": "..."}}}"""
    if not path:
        return
    spec = json.load(open(path))
    flow_data.CHAINS.update(spec.get("chains", {}))
    for name, p in spec.get("pools", {}).items():
        p = dict(p)
        p["dec"] = tuple(p["dec"])
        flow_data.POOLS[name] = p
    for name, d in spec.get("datasets", {}).items():
        first, last = d["days"][0], d["days"][-1]
        flow_data.DATASETS[name] = dict(pool=d["pool"], days=flow_data.days(first, last), role=d.get("role", "custom"))


def load_mechanism(path):
    spec = importlib.util.spec_from_file_location("user_mechanism", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if not hasattr(mod, "make"):
        raise SystemExit(f"{path} must define make(ds, swaps, sigma0) -> rate_fn")
    name = getattr(mod, "NAME", os.path.splitext(os.path.basename(path))[0])
    return name, mod.make


def cmd_datasets(_a):
    for n, d in flow_data.DATASETS.items():
        s = flow_data.spec(n)
        print(f"{n:<30} {s['label']:<34} {d['days'][0]} .. {d['days'][-1]}  {d.get('role', '')}")


def cmd_fetch(a):
    flow_data.fetch(a.name, True if a.meta else None)


def cmd_score(a):
    ds, swaps, sigma0 = fe.prepare(a.name)
    mechs = dict(fe.mechanisms(ds, sigma0))
    if a.fee_field:
        mechs["pool's own LP fee (Swap event)"] = lambda: (lambda s: s.lp_fee or 0.0)
    for path in a.mechanism or []:
        name, make = load_mechanism(path)
        mechs[name] = lambda make=make: make(ds, swaps, sigma0)
    print(f"{ds.spec['label']}, {ds.spec['days'][0]}..{ds.spec['days'][-1]}: {len(swaps):,} swaps with markouts; "
          f"markout {a.horizon}s")
    results = []
    for name, f in mechs.items():
        ch = fe.charges(swaps, f())
        r = dict(mechanism=name, **fe.summarize(swaps, ch, a.horizon), auc=fe.auc(swaps, ch, a.horizon))
        if a.bootstrap:
            r["ci90"] = fe.bootstrap(swaps, ch, a.horizon, a.bootstrap)
        results.append(r)
        ci = r.get("ci90", {}).get("ratio")
        print(f"  {name:<40} informed/uninformed {r['ratio']:5.2f}" + (f" [{ci[0]:.2f}, {ci[1]:.2f}]" if ci else "")
              + f"  AUC {r['auc']:.3f}  recovered {100 * r['recovered']:5.1f}%  priced out {100 * r['killed_share']:5.1f}%"
              f"  small swaps {r['small_bps']:5.2f} bps")
    if not a.save:
        return
    out = fe.OUT_DATASET.format(name=ds.name, horizon=a.horizon)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump({"dataset": ds.name, "horizon": a.horizon, "swaps": len(swaps), "sigma0": sigma0, "results": results},
              open(out, "w"), indent=2)
    print(f"-> {out}")


def cmd_export(_a):
    export_benchmark.main()


def main(argv=None):
    ap = argparse.ArgumentParser(prog="pawtom-judge", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--home")
    ap.add_argument("--pools")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("datasets")
    f = sub.add_parser("fetch")
    f.add_argument("name")
    f.add_argument("--meta", action="store_true", help="fetch priority fees even without an ETH side")
    s = sub.add_parser("score")
    s.add_argument("name")
    s.add_argument("--horizon", type=int, default=10, choices=fe.HORIZONS)
    s.add_argument("--bootstrap", type=int, default=500)
    s.add_argument("--mechanism", action="append")
    s.add_argument("--fee-field", action="store_true")
    s.add_argument("--save", action="store_true")
    sub.add_parser("export")
    a = ap.parse_args(argv)
    home = setup_home(a.home)
    load_pools(a.pools)
    print(f"workspace: {home}", file=sys.stderr)
    {"datasets": cmd_datasets, "fetch": cmd_fetch, "score": cmd_score, "export": cmd_export}[a.cmd](a)


if __name__ == "__main__":
    main()
