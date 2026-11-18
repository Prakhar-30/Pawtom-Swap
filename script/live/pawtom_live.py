#!/usr/bin/env python3
"""Live swap harness for a deployed PawtomHook (Unichain Sepolia by default).

Drives real swaps through the canonical v4 router with `cast`, decodes the hook's events from each receipt and checks
them against the on-chain quoter and the hook's charge formula.

    python3 script/live/scenarios.py <scenario>

Env: DEPLOYER_PRIVATE_KEY (signer), RPC_URL (default https://sepolia.unichain.org), HOOK, TOKEN0, TOKEN1,
     TICK_SPACING (default 10).
"""
import json, math, os, subprocess, sys, time

RPC = os.environ.get("RPC_URL", "https://sepolia.unichain.org")
PK = os.environ.get("DEPLOYER_PRIVATE_KEY", "").replace("0X", "0x")  # only needed to send transactions
POOL_MANAGER = "0x00B036B58a818B1BC34d502D3fE730Db729e62AC"
ROUTER = "0x9cD2b0a732dd5e023a5539921e0FD1c30E198Dba"
QUOTER = "0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472"
HOOK = os.environ["HOOK"]
T0, T1 = sorted([os.environ["TOKEN0"], os.environ["TOKEN1"]], key=lambda a: int(a, 16))
SPACING = int(os.environ.get("TICK_SPACING", "10"))
FEE = 450
CAP_PIPS = 4000
KEY = f"({T0},{T1},{FEE},{SPACING},{HOOK})"
KEY_T = "(address,address,uint24,int24,address)"


def cast(*args, check=True):
    for attempt in range(4):
        r = subprocess.run(["cast", *args], capture_output=True, text=True)
        # The public RPC is load-balanced: a send right after another can be given a stale nonce. The node then
        # rejects it ("nonce too low", or "underpriced" while our previous tx with that nonce is still pending), so
        # nothing new was sent and a retry is safe.
        out = r.stderr + r.stdout
        stale = "nonce too low" in out or "replacement transaction underpriced" in out
        lagging = "block not found" in out or "header not found" in out  # a node a block behind the others
        if r.returncode != 0 and attempt < 3 and ((args[0] == "send" and stale) or (args[0] != "send" and lagging)):
            time.sleep(3)
            continue
        break
    if check and r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or r.stdout.strip())
    return r.stdout.strip() if r.returncode == 0 else ("ERR: " + (r.stderr.strip() or r.stdout.strip()))


ME = cast("wallet", "address", "--private-key", PK) if PK else "0x0000000000000000000000000000000000000001"
POOL_ID = cast("keccak", cast("abi-encode", f"f{KEY_T}", T0, T1, str(FEE), str(SPACING), HOOK))
EV = {cast("sig-event", s): n for n, s in {
    "Collapse": "Collapse(bytes32,int256,uint256,uint256)",
    "CollapseCharge": "CollapseCharge(bytes32,address,address,uint256,uint256)",  # hooks v1-v4 only
    "ChargeHeld": "ChargeHeld(bytes32,uint256,uint256)",
    "Donated": "Donated(bytes32,uint256,uint256)",
    "Swap": "Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)",
    "Donate": "Donate(bytes32,address,uint256,uint256)",
}.items()}


def word(hexstr, i):
    return int(hexstr[2 + 64 * i: 2 + 64 * (i + 1)], 16)


def signed(x, bits=256):
    return x - (1 << bits) if x >> (bits - 1) else x


def pool(block="latest"):
    """sqrtPriceX96, tick, in-range liquidity of the pool."""
    base = int(cast("keccak", cast("abi-encode", "f(bytes32,uint256)", POOL_ID, "6")), 16)
    s0 = int(cast("call", POOL_MANAGER, "extsload(bytes32)(bytes32)", f"0x{base:064x}", "--rpc-url", RPC, "--block", str(block)), 16)
    liq = int(cast("call", POOL_MANAGER, "extsload(bytes32)(bytes32)", f"0x{base + 3:064x}", "--rpc-url", RPC, "--block", str(block)), 16)
    return s0 & ((1 << 160) - 1), signed((s0 >> 160) & 0xFFFFFF, 24), liq & ((1 << 128) - 1)


def hook_state(block="latest"):
    out = cast("call", HOOK, "state(bytes32)(uint40,uint32,int80,uint104)", POOL_ID, "--rpc-url", RPC, "--block", str(block)).split("\n")
    last, interval, mu, s2 = [int(x.split()[0]) for x in out]
    return dict(lastCollapse=last, interval=interval, muC=mu, sigma=math.sqrt(s2 / 1e18))


def accrued():
    out = cast("call", HOOK, "accrued(bytes32)(uint128,uint128)", POOL_ID, "--rpc-url", RPC).split("\n")
    return [int(x.split()[0]) for x in out]


def claims(token):
    return int(cast("call", POOL_MANAGER, "balanceOf(address,uint256)(uint256)", HOOK, str(int(token, 16)),
                    "--rpc-url", RPC).split()[0])


NATIVE = "0x0000000000000000000000000000000000000000"


def is_native(token):
    return int(token, 16) == 0


def bal(token, who=ME, block="latest"):
    if is_native(token):
        return int(cast("balance", who, "--rpc-url", RPC, "--block", str(block)))
    return int(cast("call", token, "balanceOf(address)(uint256)", who, "--rpc-url", RPC, "--block", str(block)).split()[0])


def logp(sqrtp):
    return 2 * math.log(sqrtp / 2 ** 96)


def bps_from_mu(sqrtp):
    return (logp(sqrtp) - hook_state()["muC"] / 1e18) * 1e4


def _meta(token):
    if is_native(token):
        return "ETH", 18
    sym = cast("call", token, "symbol()(string)", "--rpc-url", RPC).strip('"')
    dec = int(cast("call", token, "decimals()(uint8)", "--rpc-url", RPC).split()[0])
    return sym, dec


SYM, DEC = {}, {}
for _t in (T0, T1):
    SYM[_t], DEC[_t] = _meta(_t)
# Prices are shown as quote per base (USDC per WETH): the quote is the token named like a dollar, else token0.
QUOTE = T0 if "USD" in SYM[T0].upper() or "USD" not in SYM[T1].upper() else T1
BASE = T1 if QUOTE == T0 else T0
# u = ln(token1/token0 in raw units); a rise in the base's price is a fall in u when the quote is token0.
SIGN = -1 if QUOTE == T0 else 1


def price_from_u(u):
    """Quote per base, in whole tokens, from u = ln(raw token1 per raw token0)."""
    p10 = math.exp(u) * 10 ** (DEC[T0] - DEC[T1])  # whole token1 per whole token0
    return 1 / p10 if QUOTE == T0 else p10


def price(sqrtp):
    return price_from_u(logp(sqrtp))


def fmt(token, raw):
    return f"{raw / 10 ** DEC[token]:.8g} {SYM[token]}"


def quote(zero_for_one, amount, exact_in, block="latest"):
    fn = "quoteExactInputSingle" if exact_in else "quoteExactOutputSingle"
    for _ in range(3):  # the public RPC occasionally drops a call; a quoter revert (e.g. a partial fill) repeats
        r = cast("call", QUOTER, f"{fn}(({KEY_T},bool,uint128,bytes))(uint256,uint256)",
                 f"({KEY},{str(zero_for_one).lower()},{amount},0x)", "--rpc-url", RPC, "--block", block, check=False)
        if not r.startswith("ERR"):
            return int(r.split("\n")[0].split()[0])
        if "revert" in r:
            return None
        time.sleep(1)
    return None


TRANSFER = cast("sig-event", "Transfer(address,address,uint256)")


def swap(zero_for_one, amount, exact_in=True, limit=None, label=""):
    """Sends one swap and checks it (see analyze)."""
    deadline = str(int(time.time()) + 300)
    if exact_in:
        fn = f"swapExactTokensForTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)"
        lim = "0" if limit is None else str(limit)
    else:
        fn = f"swapTokensForExactTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)"
        lim = str(2 ** 255) if limit is None else str(limit)
    value = []
    if is_native(T0 if zero_for_one else T1):  # native ETH in is sent as the transaction's value
        assert exact_in, "exact-output with native ETH in is not supported by this harness"
        value = ["--value", str(amount)]
    rc = json.loads(cast("send", ROUTER, fn, str(amount), lim, str(zero_for_one).lower(), KEY, "0x", ME, deadline,
                         *value, "--gas-limit", "3000000", "--private-key", PK, "--rpc-url", RPC, "--json"))
    # A fixed, generous gas limit: a lagging RPC node can estimate against an older state (OP-stack chains charge
    # only the gas used).
    assert rc["status"] == "0x1", f"swap reverted: {rc['transactionHash']}"
    return analyze(rc["transactionHash"], label)


def analyze(tx, label=""):
    """Decodes a swap receipt and checks it against the state of the block before it (one swap per block).

    Checks: the quoter, run on the previous block, predicted the settled amount (exact within a collapse window; the
    first swap of a window is quoted at the previous block's timestamp, so its charge may differ by a few wei); the
    charge is ceil(|unspecified| * cap * avgK); the user's unspecified side is the pool's swap delta adjusted by the
    charge, read from the receipt's ERC-20 transfers."""
    rc = json.loads(cast("receipt", tx, "--rpc-url", RPC, "--json"))
    inp = cast("tx", tx, "input", "--rpc-url", RPC)
    exact_in = inp[:10] == cast("sig", f"swapExactTokensForTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)")
    amount, zero_for_one = word("0x" + inp[10:], 0), word("0x" + inp[10:], 2) == 1
    blk = int(rc["blockNumber"], 16)
    prev = str(blk - 1)
    tin, tout = (T0, T1) if zero_for_one else (T1, T0)
    q = quote(zero_for_one, amount, exact_in, block=prev)
    sq_before, tick_before, _ = pool(prev)
    res = dict(label=label, tx=tx, block=blk, dir="0->1" if zero_for_one else "1->0",
               exact="in" if exact_in else "out", amount=amount, paid=0, got=0, quote=q,
               gas=int(rc["gasUsed"], 16), events=[])
    for lg in rc["logs"]:
        t0 = lg["topics"][0]
        if t0 == TRANSFER:
            frm, to = "0x" + lg["topics"][1][-40:], "0x" + lg["topics"][2][-40:]
            v = int(lg["data"], 16)
            if lg["address"].lower() == tin.lower() and frm.lower() == ME.lower():
                res["paid"] += v
            if lg["address"].lower() == tout.lower() and to.lower() == ME.lower():
                res["got"] += v
            continue
        n = EV.get(t0)
        if not n:
            continue
        d = lg["data"]
        if n == "Collapse":
            res["events"].append(dict(ev=n, muC=signed(word(d, 0)) / 1e18, sigma=word(d, 1) / 1e18, interval=word(d, 2)))
        elif n == "CollapseCharge":
            res["events"].append(dict(ev=n, currency=hex(word(d, 0)), amount=word(d, 1), avgK=word(d, 2)))
        elif n == "Donated":
            res["events"].append(dict(ev=n, amount0=word(d, 0), amount1=word(d, 1)))
        elif n == "Donate" and lg["address"].lower() == POOL_MANAGER.lower():
            res["events"].append(dict(ev=n, amount0=word(d, 0), amount1=word(d, 1),
                                      sender="0x" + lg["topics"][2][-40:]))
        elif n == "ChargeHeld":
            res["events"].append(dict(ev=n, amount0=word(d, 0), amount1=word(d, 1)))
        elif n == "Swap" and lg["address"].lower() == POOL_MANAGER.lower():
            res["swap"] = dict(a0=signed(word(d, 0)), a1=signed(word(d, 1)), sqrtP=word(d, 2), liq=word(d, 3),
                               tick=signed(word(d, 4)))
    if is_native(tin) or is_native(tout):
        # Native ETH emits no Transfer: use the wallet's balance change, adding back the L2 gas and the L1 data fee.
        fee = int(rc["gasUsed"], 16) * int(rc["effectiveGasPrice"], 16) + int(rc.get("l1Fee", "0x0"), 16)
        change = bal(NATIVE, block=blk) - bal(NATIVE, block=prev) + fee
        if is_native(tin):
            res["paid"] = -change
        else:
            res["got"] = change
    sq_after, tick_after, liq_after = pool(blk)
    st_after = hook_state(blk)
    mu = st_after["muC"] / 1e18
    # Shown as quote per base: + means the base (WETH) got more expensive than at mu_c.
    res.update(tick=(tick_before, tick_after), liq_after=liq_after, tin=tin, tout=tout,
               bps_from_mu=(SIGN * (logp(sq_before) - mu) * 1e4, SIGN * (logp(sq_after) - mu) * 1e4),
               price=(price(sq_before), price(sq_after)), sigma_bps_per_min=st_after["sigma"] * math.sqrt(60) * 1e4,
               muC_price=price_from_u(mu))

    unspec = None
    if "swap" in res:
        # unspecified side: output of exact-in, input of exact-out. In v4 deltas, token1 is unspecified when
        # (amountSpecified < 0) == zeroForOne, i.e. exact_in == zero_for_one.
        unspec = abs(res["swap"]["a1"] if exact_in == zero_for_one else res["swap"]["a0"])
    if not any(e["ev"] == "CollapseCharge" for e in res["events"]):
        # Hooks after v4 emit no per-swap charge event: the charge is the PoolManager's Donate sent by the hook (or
        # ChargeHeld when held), less any held charges paid out at this swap's collapse (Donated); avgK is derived.
        amt0 = amt1 = 0
        for e in res["events"]:
            sign = {"Donate": 1 if e["ev"] == "Donate" and e.get("sender", "").lower() == HOOK.lower() else 0,
                    "ChargeHeld": 1, "Donated": -1}.get(e["ev"], 0)
            amt0 += sign * e.get("amount0", 0)
            amt1 += sign * e.get("amount1", 0)
        if amt0 + amt1 > 0 and unspec:
            k = min(10 ** 18, (amt0 + amt1) * 10 ** 24 // (CAP_PIPS * unspec))
            res["events"].append(dict(ev="CollapseCharge", currency=T0 if amt0 else T1, amount=amt0 + amt1, avgK=k,
                                      derived=True))

    checks = []
    settled = res["got"] if exact_in else res["paid"]
    first_of_window = any(e["ev"] == "Collapse" for e in res["events"])
    if q is not None:
        if first_of_window:
            checks.append((f"quote (prev block) ~= settled (diff {settled - q} wei, first swap of a window)",
                           abs(settled - q) <= max(10 ** 6, q // 10 ** 6)))
        else:
            checks.append(("quote == settled", q == settled))
    charges = [e for e in res["events"] if e["ev"] == "CollapseCharge"]
    if charges and unspec is not None:
        c = charges[0]
        if c.get("derived"):  # avgK comes from the charge itself, so check the cap instead
            checks.append(("charge <= cap * |unspecified|", c["amount"] <= -(-unspec * CAP_PIPS // 10 ** 6)))
        else:
            expect = -(-unspec * CAP_PIPS * c["avgK"] // (10 ** 6 * 10 ** 18))
            checks.append(("charge == ceil(cap*avgK*|unspecified|)", expect == c["amount"]))
        if exact_in:
            checks.append(("got == pool out - charge", res["got"] == unspec - c["amount"]))
        else:
            checks.append(("paid == pool in + charge", res["paid"] == unspec + c["amount"]))
        donated = [e for e in res["events"] if e["ev"] == "Donate"]
        if res["liq_after"] > 0:
            checks.append(("charge donated in the same swap", bool(donated) and
                           (donated[0]["amount0"] + donated[0]["amount1"]) == c["amount"]))
    elif unspec is not None:
        checks.append(("uncharged: user side == pool delta", settled == unspec))
    res["checks"] = checks
    show(res)
    return res


def show(r):
    print(f"\n### {r['label']}")
    print(f"  tx {r['tx']} (block {r['block']}, gas {r['gas']:,})")
    spec = r["tin"] if r["exact"] == "in" else r["tout"]
    print(f"  {r['dir']} exact-{r['exact']} {fmt(spec, r['amount'])}: paid {fmt(r['tin'], r['paid'])},"
          f" got {fmt(r['tout'], r['got'])}")
    print(f"  price {r['price'][0]:.6g} -> {r['price'][1]:.6g} {SYM[QUOTE]}/{SYM[BASE]}; tick {r['tick'][0]} -> {r['tick'][1]};"
          f" in-range L after {r['liq_after']:.3e}")
    print(f"  vs muC ({r['muC_price']:.6g}): {r['bps_from_mu'][0]:+.2f} bps -> {r['bps_from_mu'][1]:+.2f} bps;"
          f" sigma {r['sigma_bps_per_min']:.2f} bps/min")
    for e in r["events"]:
        e = dict(e, avgK=e["avgK"] / 1e18) if "avgK" in e else e
        if e["ev"] == "CollapseCharge":
            tok = T0 if int(e["currency"], 16) == int(T0, 16) else T1
            e = dict(e, amount=fmt(tok, e["amount"]))
        print("  event", {k: (f"{v:.6g}" if isinstance(v, float) else v) for k, v in e.items()})
    if not any(e["ev"] == "CollapseCharge" for e in r["events"]):
        print("  no collapse charge")
    for name, ok in r["checks"]:
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}")


def wait_window(extra=2):
    st = hook_state()
    now = int(cast("block", "latest", "-f", "timestamp", "--rpc-url", RPC))
    left = st["lastCollapse"] + st["interval"] - now + extra
    if left > 0:
        print(f"\n... waiting {left}s for the {st['interval']}s collapse window to close")
        time.sleep(left)


def summary():
    sq, tick, liq = pool()
    st = hook_state()
    print(f"pool {POOL_ID}\n  price {price(sq):.6g} {SYM[QUOTE]}/{SYM[BASE]} tick {tick} L {liq:.3e}")
    print(f"  hook state: muC price {price_from_u(st['muC'] / 1e18):.6g}, interval {st['interval']}s,"
          f" sigma {st['sigma'] * math.sqrt(60) * 1e4:.3f} bps/min, lastCollapse {st['lastCollapse']}")
    print(f"  accrued {accrued()}, hook claims t0 {claims(T0)} t1 {claims(T1)}")


def simulate(label, *args, expect=None):
    """eth_call only: the revert reason must contain `expect`."""
    r = cast(*args, "--rpc-url", RPC, check=False)
    ok = r.startswith("ERR") and (expect is None or expect in r)
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}: {r[:160]}")
    return ok

