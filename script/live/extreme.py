#!/usr/bin/env python3
"""Edge and extreme-edge scenarios for a Pawtom deployment with real-style decimals (USDC 6, WETH 18).

    python3 script/live/extreme.py <scenario>

Env as for pawtom_live.py; TICK_SPACING picks the pool (10 main, 60 narrow, 200 full range). Swap sizes are derived
from the pool's live liquidity so that each one moves the price by a chosen number of basis points.
"""
import json, math, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pawtom_live as P  # noqa: E402
from pawtom_live import (BASE, CAP_PIPS, DEC, FEE, KEY, KEY_T, ME, PK, POOL_MANAGER, QUOTE, ROUTER, RPC, SYM, T0,  # noqa: E402
                         T1, analyze, cast, fmt, pool, simulate, summary, swap, wait_window)

Q96 = 2 ** 96


def whole(token, x):
    return int(round(x * 10 ** DEC[token]))


def move(base_up, bps):
    """(zeroForOne, exact-in amount incl. LP fee) that moves the base's price by `bps` within one liquidity range."""
    sq, _, liq = pool()
    zero_for_one = (QUOTE == T0) == base_up  # buying the base with the quote, or selling it
    f = math.exp(bps / 2e4)  # sqrt-price factor for a bps move in price
    if zero_for_one:  # token0 in, sqrt price falls
        new = sq / f
        net = liq * (Q96 / new - Q96 / sq)
    else:  # token1 in, sqrt price rises
        new = sq * f
        net = liq * (new - sq) / Q96
    return zero_for_one, int(net / (1 - FEE / 1e6)) + 1


def go(base_up, bps, label):
    zfo, amt = move(base_up, bps)
    return swap(zfo, amt, label=label)


def charge_rate(r):
    c = [e for e in r["events"] if e["ev"] == "CollapseCharge"]
    if not c or "swap" not in r:
        return 0.0, 0.0
    unspec = abs(r["swap"]["a1"] if (r["exact"] == "in") == (r["dir"] == "0->1") else r["swap"]["a0"])
    return c[0]["amount"] / unspec * 1e4, c[0]["avgK"] / 1e18


def approve_router():
    for t in (T0, T1):
        if P.is_native(t):
            continue
        cast("send", t, "approve(address,uint256)", ROUTER, cast("max-uint"), "--private-key", PK, "--rpc-url", RPC)


def mint(token, raw):
    """Tops the wallet up to `raw` (owner-only test tokens)."""
    have = P.bal(token)
    if have < raw:
        cast("send", token, "mint(address,uint256)", ME, str(raw - have), "--private-key", PK, "--rpc-url", RPC)


# ---------------------------------------------------------------------------------------------------------------
# Scenarios
# ---------------------------------------------------------------------------------------------------------------


def dust():
    """Smallest possible swaps in every direction and mode: must not revert; charges round up, never down."""
    approve_router()
    summary()
    wait_window()
    swap(QUOTE == T0, 1, label=f"1 raw unit of {SYM[QUOTE]} in (1e-{DEC[QUOTE]}): first swap of the window")
    swap(QUOTE != T0, 1, label=f"1 wei of {SYM[BASE]} in")
    swap(QUOTE == T0, 1, exact_in=False, label=f"exact-out 1 wei of {SYM[BASE]}")
    swap(QUOTE != T0, 1, exact_in=False, label=f"exact-out 1 raw unit of {SYM[QUOTE]}")
    summary()


def boundary():
    """The dead zone's edge and the ramp to the cap, all in one window, then all the way back."""
    summary()
    wait_window()
    rows = []
    r = go(True, 4.0, "+4.0 bps: inside the 4.5 bps dead zone (opens the window)")
    rows.append(("0 -> +4.0",) + charge_rate(r))
    for target, prev in [(4.6, 4.0), (6.0, 4.6), (10.0, 6.0), (20.0, 10.0), (50.0, 20.0), (150.0, 50.0), (400.0, 150.0)]:
        r = go(True, target - prev, f"+{target - prev:g} bps: from +{prev:g} to +{target:g} bps away from mu_c")
        rows.append((f"+{prev:g} -> +{target:g}",) + charge_rate(r))
    r = go(False, 395.0, "-395 bps: all the way back to about +5 bps, toward mu_c")
    rows.append(("+400 -> +5",) + charge_rate(r))
    print("\n### Ramp summary (charge as bps of the unspecified amount; cap 40 bps)")
    for name, rate, k in rows:
        print(f"  {name:>14} bps: avgK {k:.4f}, charge {rate:.3f} bps {'<= cap' if rate <= 40.0001 else 'ABOVE CAP'}")
    ok = all(rate <= 40.0001 for _, rate, _ in rows)
    ks = [k for _, _, k in rows[1:-1]]
    print(f"  [{'PASS' if ok else 'FAIL'}] every charge <= 40 bps of the unspecified amount")
    print(f"  [{'PASS' if ks == sorted(ks) else 'FAIL'}] avgK rises monotonically along the ramp")
    print(f"  [{'PASS' if rows[0][1] == 0 and rows[-1][1] == 0 else 'FAIL'}] no charge inside the dead zone or back toward mu_c")
    summary()


def roundtrip():
    """Buy and sell back in ONE transaction (a two-hop path through the same pool): the away leg is charged, the
    return leg is not, and the hook's per-swap transient start price does not leak between the legs."""
    summary()
    wait_window()
    go(True, 1.0, "+1 bp: opens a window")
    zfo, amt = move(True, 30.0)
    start = QUOTE
    path = f"[({BASE},{FEE},{P.SPACING},{P.HOOK},0x),({QUOTE},{FEE},{P.SPACING},{P.HOOK},0x)]"
    fn = "swapExactTokensForTokens(uint256,uint256,address,(address,uint24,int24,address,bytes)[],address,uint256)"
    rc = json.loads(cast("send", ROUTER, fn, str(amt), "0", start, path, ME, str(int(time.time()) + 300),
                         "--private-key", PK, "--rpc-url", RPC, "--json"))
    print(f"\n### round trip {fmt(QUOTE, amt)} -> {SYM[BASE]} -> {SYM[QUOTE]} in one tx")
    print(f"  tx {rc['transactionHash']} status {rc['status']} gas {int(rc['gasUsed'], 16):,}")
    swaps, charges, collapses, back = [], [], 0, 0
    for lg in rc["logs"]:
        n = P.EV.get(lg["topics"][0])
        if n == "Swap" and lg["address"].lower() == POOL_MANAGER.lower():
            swaps.append((P.signed(P.word(lg["data"], 0)), P.signed(P.word(lg["data"], 1))))
        elif n == "CollapseCharge":  # hooks v1-v4
            charges.append((P.word(lg["data"], 1), P.word(lg["data"], 2) / 1e18))
        elif n == "Donate" and lg["address"].lower() == POOL_MANAGER.lower() \
                and lg["topics"][2][-40:].lower() == P.HOOK[2:].lower():  # later hooks: the PoolManager's Donate
            charges.append((P.word(lg["data"], 0) + P.word(lg["data"], 1), float("nan")))
        elif n == "Collapse":
            collapses += 1
        elif lg["topics"][0] == P.TRANSFER and lg["address"].lower() == QUOTE.lower() \
                and lg["topics"][2][-40:].lower() == ME[2:].lower():
            back += int(lg["data"], 16)
    for i, (a0, a1) in enumerate(swaps):
        print(f"  leg {i + 1}: pool delta {fmt(T0, a0)}, {fmt(T1, a1)}")
    for amount, k in charges:
        print(f"  charge {amount} raw" + ("" if k != k else f", avgK {k:.4f}"))
    print(f"  paid {fmt(QUOTE, amt)}, got back {fmt(QUOTE, back)}: round-trip cost {(amt - back) / amt * 1e4:.2f} bps")
    print(f"  [{'PASS' if rc['status'] == '0x1' else 'FAIL'}] both legs settle in one transaction")
    print(f"  [{'PASS' if len(swaps) == 2 else 'FAIL'}] two swaps through the same pool")
    print(f"  [{'PASS' if len(charges) == 1 else 'FAIL'}] exactly one charge: the away leg pays, the return leg does not")
    print(f"  [{'PASS' if collapses == 0 else 'FAIL'}] no collapse inside the window")
    summary()


def split():
    """Staleness and cross-window splitting: the same +40 bps move made at once vs in five 8 bps steps, one per
    window. The split pays less; how much less is the price of letting the pool catch up step by step."""
    summary()
    wait_window()
    go(True, 0.5, "+0.5 bp: opens a window")
    one = go(True, 40.0, "+40 bps in one swap")
    q_one = charge_rate(one)
    total_one = [e for e in one["events"] if e["ev"] == "CollapseCharge"]
    total_one = total_one[0]["amount"] if total_one else 0
    wait_window()
    go(False, 40.5, "back to the start, next window: it collapses at +40.5 first, so this move is charged too")
    total_split, n = 0, 5
    for i in range(n):
        wait_window()
        r = go(True, 8.0, f"step {i + 1}/{n}: +8 bps in a new window")
        c = [e for e in r["events"] if e["ev"] == "CollapseCharge"]
        total_split += c[0]["amount"] if c else 0
    print("\n### Splitting summary")
    print(f"  one swap of +40 bps: charge {fmt(BASE if QUOTE == T0 else QUOTE, total_one)}"
          f" ({q_one[0]:.2f} bps of its output)")
    print(f"  five windows of +8 bps: total charge {fmt(BASE if QUOTE == T0 else QUOTE, total_split)}")
    print(f"  [{'PASS' if total_split < total_one else 'FAIL'}] splitting pays less (each window's dead zone is free)")
    print(f"  [{'PASS' if total_split > 0 else 'FAIL'}] but not nothing: each 8 bps step leaves its dead zone")
    summary()


def extreme_range():
    """Full-range pool: swaps of ~1e32 raw units drive the price to within a few thousand ticks of MIN, then to MAX
    in one swap that crosses the whole range and mu_c, then back to ~3000. Liquidity stays in range throughout."""
    summary()
    sq, tick, liq = pool()
    # Target ticks inside the usable range, leaving room so the swap fills fully.
    lo, hi = -880_000, 880_000
    s_lo, s_hi = 1.0001 ** (lo / 2), 1.0001 ** (hi / 2)
    a0 = int(liq * (1 / s_lo - Q96 / sq) / (1 - FEE / 1e6))  # token0 in, down to `lo`
    print(f"  minting {a0:.3e} raw {SYM[T0]} and room for the swap up")
    mint(T0, a0 + 10)
    a1 = int(liq * (s_hi - s_lo) / (1 - FEE / 1e6))  # token1 in, from `lo` up to `hi`
    mint(T1, a1 + 10)
    approve_router()
    wait_window()
    r1 = swap(True, a0, label=f"{a0:.3e} raw {SYM[T0]} in: price to tick ~{lo}")
    r2 = swap(False, a1, label=f"{a1:.3e} raw {SYM[T1]} in, same window: from tick ~{lo} to ~{hi}, across mu_c")
    wait_window()
    sq, tick, liq = pool()
    target = 1446501726624926496477173928747177 if DEC[T0] == 6 else sq
    a_back = int(liq * (Q96 / target - Q96 / sq) / (1 - FEE / 1e6))
    mint(T0, a_back + 10)
    r3 = swap(True, a_back, label=f"{a_back:.3e} raw {SYM[T0]} in, next window: back to ~3000 (collapse at ~MAX first)")
    for r in (r1, r2, r3):
        print(f"  tick {r['tick'][0]} -> {r['tick'][1]}, L after {r['liq_after']:.3e}")
    print(f"  [{'PASS' if r1['tick'][1] < -870_000 and r2['tick'][1] > 870_000 else 'FAIL'}] reached both ends of the range")
    print(f"  [{'PASS' if all(r['liq_after'] > 0 for r in (r1, r2, r3)) else 'FAIL'}] liquidity in range throughout")
    summary()


def drain_rescue():
    """Narrow pool: drain to the price floor, held claims, no collapse without liquidity, uncharged rescue, donation."""
    summary()
    wait_window()
    go(True, 0.5, "+0.5 bp: opens a window")
    zfo = QUOTE == T0
    swap(zfo, whole(QUOTE, 50_000), label=f"50,000 {SYM[QUOTE]} in: drains the range, price runs to the end, L = 0")
    print("\n### at the price limit (eth_call; run after dust, which approves the router)")
    simulate(f"another {SYM[QUOTE]}-in swap at the limit -> PriceLimitAlreadyExceeded", "call", ROUTER,
             f"swapExactTokensForTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)",
             str(whole(QUOTE, 1)), "0", str(zfo).lower(), KEY, "0x", ME, str(int(time.time()) + 300), "--from", ME,
             expect="7c9c6e8f")
    summary()
    wait_window()
    swap(not zfo, whole(BASE, 0.001), label=f"0.001 {SYM[BASE]} in after the window: no collapse with L = 0, back into"
                                           " range toward mu_c -> no charge")
    swap(zfo, whole(QUOTE, 1), label=f"1 {SYM[QUOTE]} in: starts with L > 0 -> Collapse, held claims Donated")
    summary()


def idle():
    """No swaps for 3 minutes: the same quote for a charged +30 bps move drifts as the pending collapse folds the
    idle time into sigma (reads only)."""
    wait_window()  # measure from a closed window: the drift is the pending collapse folding in the idle time
    zfo, amt = move(True, 30.0)
    first = P.quote(zfo, amt, True)
    print(f"\n### idle drift: quote for {fmt(QUOTE if zfo == (QUOTE == T0) else BASE, amt)} in, every 60 s")
    print(f"  t=0: {first}")
    last = first
    for i in range(1, 4):
        time.sleep(60)
        last = P.quote(zfo, amt, True)
        print(f"  t={60 * i}s: {last} ({(last - first) / first * 1e6:+.2f} ppm)")
    print(f"  [{'PASS' if last < first else 'FAIL'}] the charged quote falls while the pool is idle")


def native():
    """Native-ETH pool (ETH as currency0, as on Unichain's real ETH/USDC): ETH in is sent as the transaction's value,
    a charge on ETH output is donated in ETH, and the hook never holds ETH or claims."""
    approve_router()
    summary()
    wait_window()
    go(True, 0.5, "+0.5 bp: buy ETH with USDC, opens the window")
    go(True, 3.0, "+3 bps: still inside the dead zone")
    go(False, 3.0, "-3 bps: sell ETH (sent as value), back toward mu_c")
    go(True, 30.0, "+30 bps: buy ETH far from mu_c -> charged in ETH, donated in ETH")
    go(False, 60.0, "-60 bps: sell ETH through mu_c to -30 bps -> charged in USDC on the away part")
    eth_out = whole(BASE, 0.00001)
    swap(BASE == T1, eth_out, exact_in=False, label="exact-out 0.00001 ETH (USDC in): toward mu_c -> no charge")
    hook_eth = int(cast("balance", P.HOOK, "--rpc-url", RPC))
    print(f"\n  [{'PASS' if hook_eth == 0 else 'FAIL'}] the hook holds no ETH ({hook_eth} wei)")
    held = P.claims(P.NATIVE) + P.claims(QUOTE)
    print(f"  [{'PASS' if held == 0 else 'FAIL'}] and no claims: every charge was donated in its swap")
    summary()


def guards():
    """Reverts, with eth_call (no gas, no state change)."""
    sel = lambda s: cast("sig", s)
    params = ("(4000,1000000000000000000,1000000000000000000,83333333333333,60,60,1500000000000000000,"
              "90369611411506,30123203803835,271108834234518)")
    p_t = "(uint24,uint64,uint64,uint64,uint32,uint32,uint64,uint64,uint64,uint64)"
    d = str(int(time.time()) + 300)
    single = f"swapExactTokensForTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)"
    print("\n### guards (eth_call; run after dust, which approves the router)")
    simulate("setPoolParams on an initialised pool -> PoolAlreadyInitialized", "call", P.HOOK,
             f"setPoolParams({KEY_T},{p_t})", KEY, params, "--from", ME, expect=sel("PoolAlreadyInitialized()"))
    other = f"({T0},{T1},450,7,{P.HOOK})"
    simulate("setPoolParams from a non-owner -> NotOwner", "call", P.HOOK, f"setPoolParams({KEY_T},{p_t})", other,
             params, "--from", "0x000000000000000000000000000000000000dEaD", expect=sel("NotOwner()"))
    simulate("setPoolParams with sigmaMin below 1e9 -> InvalidParams", "call", P.HOOK, f"setPoolParams({KEY_T},{p_t})",
             other, params.replace("30123203803835", "999999999"), "--from", ME, expect=sel("InvalidParams()"))
    simulate("initialize with LP fee + cap = 100% (fee 996,000) -> InvalidParams, wrapped", "call", POOL_MANAGER,
             f"initialize({KEY_T},uint160)", f"({T0},{T1},996000,7,{P.HOOK})", str(2 ** 96), "--from", ME,
             expect=sel("InvalidParams()")[2:])
    r = cast("call", POOL_MANAGER, f"initialize({KEY_T},uint160)", f"({T0},{T1},995999,7,{P.HOOK})", str(2 ** 96),
             "--from", ME, "--rpc-url", RPC, check=False)
    print(f"  [{'PASS' if not r.startswith('ERR') else 'FAIL'}] initialize with LP fee 995,999 (just under the bound) -> ok")
    simulate("initialize a dynamic-fee pool -> DynamicFeeNotSupported, wrapped", "call", POOL_MANAGER,
             f"initialize({KEY_T},uint160)", f"({T0},{T1},8388608,10,{P.HOOK})", str(2 ** 96), "--from", ME,
             expect=sel("DynamicFeeNotSupported()")[2:])
    simulate("zero-amount swap -> SwapAmountCannotBeZero", "call", ROUTER, single, "0", "0", "true", KEY, "0x", ME,
             d, "--from", ME, expect=sel("SwapAmountCannotBeZero()")[2:])
    b = cast("block-number", "--rpc-url", RPC)
    zfo, amt = move(True, 30.0)
    q = P.quote(zfo, amt, True, block=b)
    simulate("exact-in, amountOutMin = quote + 1 (same block) -> SlippageExceeded", "call", ROUTER, single, str(amt),
             str(q + 1), str(zfo).lower(), KEY, "0x", ME, d, "--from", ME, "--block", b, expect="8199f5f3")
    r = cast("call", ROUTER, single, str(amt), str(q), str(zfo).lower(), KEY, "0x", ME, d, "--from", ME, "--rpc-url",
             RPC, "--block", b, check=False)
    print(f"  [{'PASS' if not r.startswith('ERR') else 'FAIL'}] exact-in, amountOutMin = quote (same block) -> ok")
    simulate("deadline in the past -> DeadlinePassed", "call", ROUTER, single, str(amt), "0", str(zfo).lower(), KEY,
             "0x", ME, "1", "--from", ME, expect=sel("DeadlinePassed(uint256)")[2:])
    simulate("hook.afterSwap called directly -> NotPoolManager", "call", P.HOOK,
             f"afterSwap(address,{KEY_T},(bool,int256,uint160),int256,bytes)", ME, KEY, "(true,-1,4295128740)", "0",
             "0x", "--from", ME, expect=sel("NotPoolManager()"))
    simulate(f"{SYM[QUOTE]}.mint from a non-owner -> NotOwner", "call", QUOTE, "mint(address,uint256)", ME, "1",
             "--from", "0x000000000000000000000000000000000000dEaD", expect=sel("NotOwner()"))
    # A fresh address has never claimed, so its faucet call succeeds; ours claimed in faucet() below.
    r = cast("call", QUOTE, "faucet()", "--from", "0x000000000000000000000000000000000000bEEF", "--rpc-url", RPC,
             check=False)
    print(f"  [{'PASS' if not r.startswith('ERR') else 'FAIL'}] faucet() from a fresh address -> ok")


def faucet():
    """Claim both faucets once (real txs), then a second claim must revert with FaucetCooldown."""
    for t in (QUOTE, BASE):
        rc = json.loads(cast("send", t, "faucet()", "--private-key", PK, "--rpc-url", RPC, "--json"))
        got = sum(int(lg["data"], 16) for lg in rc["logs"] if lg["topics"][0] == P.TRANSFER
                  and lg["topics"][2][-40:].lower() == ME[2:].lower())
        print(f"  faucet {SYM[t]}: tx {rc['transactionHash']} status {rc['status']}, received {fmt(t, got)}")
        simulate(f"second {SYM[t]} faucet claim the same day -> FaucetCooldown", "call", t, "faucet()", "--from", ME,
                 expect=cast("sig", "FaucetCooldown(uint256)"))


if __name__ == "__main__":
    globals()[sys.argv[1]]()
