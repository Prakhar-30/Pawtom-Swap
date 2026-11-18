#!/usr/bin/env python3
"""Pawtom in one command, against the live v6 deployment on Unichain Sepolia.

    python3 script/live/demo.py          # read-only: no key, no gas. Shows what each trade size would pay.
    python3 script/live/demo.py --live   # sends a short tour of real swaps (needs DEPLOYER_PRIVATE_KEY and the
                                         # test tokens: anyone can claim them from the tokens' faucet())

Needs Foundry's `cast` on PATH. Defaults to the v6 USDC/WETH main pool; HOOK, TOKEN0, TOKEN1 and TICK_SPACING
override it.
"""
import argparse
import math
import os
import sys
import time

os.environ.setdefault("HOOK", "0x4c252FC4735909D935e1BdD29C82ab3E130510c4")  # PawtomHook v6
os.environ.setdefault("TOKEN0", "0x577CC3ab9650832658029E3C9dd051A035f8eD23")  # test USDC, 6 decimals
os.environ.setdefault("TOKEN1", "0x6e28800a4f656E30C03B3d26cF097C624a3932B1")  # test WETH, 18 decimals
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "model"))

import pawtom_live as P  # noqa: E402
from pawtom_model import away_int  # noqa: E402

EXPLORER = "https://unichain-sepolia.blockscout.com"
WAD = 1e18


def header(title):
    print(f"\n{title}\n{'-' * len(title)}")


def pool_view():
    sq, tick, liq = P.pool()
    st = P.hook_state()
    now = int(P.cast("block", "latest", "-f", "timestamp", "--rpc-url", P.RPC))
    w, z = (int(x.split()[0]) / WAD for x in P.cast(
        "call", P.HOOK, f"widths({P.KEY_T})(int256,int256)", P.KEY, "--rpc-url", P.RPC).split("\n"))
    cap = int(P.cast("call", P.HOOK, "params(bytes32)(uint24,uint64,uint64,uint64,uint32,uint32,uint64,uint64,uint64,"
                     "uint64)", P.POOL_ID, "--rpc-url", P.RPC).split("\n")[0].split()[0]) / 1e6
    u = P.logp(sq)
    window_open = now < st["lastCollapse"] + st["interval"]
    mu = st["muC"] / WAD if window_open else u  # the next swap collapses at the current price
    header("The pool")
    print(f"  hook          {P.HOOK}  ({EXPLORER}/address/{P.HOOK})")
    print(f"  pair          {P.SYM[P.QUOTE]}/{P.SYM[P.BASE]}, LP fee {P.FEE / 100:.2f} bps, charge cap {cap * 1e4:.0f} bps")
    print(f"  price         {P.price(sq):,.2f} {P.SYM[P.QUOTE]} per {P.SYM[P.BASE]}")
    print(f"  reference     {P.price_from_u(mu):,.2f}" + ("" if window_open else "  (window closed: the next swap "
                                                             "re-measures it at the current price)"))
    print(f"  volatility    {st['sigma'] * math.sqrt(60) * 1e4:.2f} bps a minute; window {st['interval']} s")
    print(f"  dead zone     {z * 1e4:.2f} bps; packet width {w * 1e4:.2f} bps")
    return sq, u, mu, w, z, cap


def what_trades_pay(u, mu, w, z, cap):
    header(f"What a {P.SYM[P.BASE]} purchase would pay now (V4Quoter; nothing is sent)")
    print(f"  {'moves price':>12}  {'pays':>16}  {'gets (quoted)':>18}  {'charge':>10}  {'= bps of output':>15}")
    for bps in (1, 4, 10, 30, 100):
        zfo, amt = _move(bps)
        out = P.quote(zfo, amt, True)
        u1 = u + P.SIGN * bps / 1e4
        rate = cap * away_int(u, u1, mu, w, z) / abs(u1 - u)
        charge = out * rate / (1 - rate) if out else 0
        print(f"  {'+' + str(bps) + ' bps':>12}  {P.fmt(P.QUOTE, amt):>16}  {P.fmt(P.BASE, out):>18}  "
              f"{P.fmt(P.BASE, int(charge)).split()[0]:>10}  {rate * 1e4:15.2f}")
    print("\n  Small trades stay inside the dead zone and pay only the LP fee. Larger moves away from the reference")
    print("  pay a growing share, never above the cap. Moves back toward the reference are free.")


def _move(bps):
    import extreme
    return extreme.move(True, float(bps))


def live_tour():
    import extreme
    if not P.PK:
        sys.exit("--live needs DEPLOYER_PRIVATE_KEY (and test tokens: call faucet() on both)")
    header("Live tour (real swaps on Unichain Sepolia)")
    extreme.approve_router()
    P.wait_window()
    steps = [
        ("opens a window, inside the dead zone: LP fee only", True, 2.0),
        ("+30 bps away from the reference: charged, donated to LPs in the same swap", True, 30.0),
        ("back toward the reference: LP fee only", False, 25.0),
    ]
    rows = []
    for label, up, bps in steps:
        r = extreme.go(up, bps, label)
        rate, _ = extreme.charge_rate(r)
        ok = all(c[1] for c in r["checks"])
        rows.append((label, r["tx"], rate, ok))
    header("Summary")
    for label, tx, rate, ok in rows:
        print(f"  [{'PASS' if ok else 'FAIL'}] {label}\n         charge {rate:.2f} bps   {EXPLORER}/tx/{tx}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--live", action="store_true", help="send a short tour of real swaps")
    a = ap.parse_args()
    sq, u, mu, w, z, cap = pool_view()
    what_trades_pay(u, mu, w, z, cap)
    if a.live:
        live_tour()


if __name__ == "__main__":
    main()
