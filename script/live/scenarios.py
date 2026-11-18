#!/usr/bin/env python3
"""Edge-case swap scenarios against the live Pawtom pool(s). Usage: python3 script/live/scenarios.py <name>

Amounts assume the Unichain Sepolia deployment (USDC/WETH, both 18 decimals, price ~3000, ~15k USDC + 5 WETH over
+-7,500 ticks on the main pool), where 10 USDC moves the price ~4 bps against a 4.5 bps dead zone.
"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pawtom_live import *  # noqa: E402,F403

E = 10 ** 18


def main_window():
    """One collapse window on the main pool: dead zone, away, back, overshoot through mu_c, exact-output both ways."""
    summary()
    wait_window()
    swap(True, 1, label="1 wei exact-in (no price move possible)")
    swap(True, 5 * E, label="5 USDC in: inside the dead zone (first swap of the window -> collapse)")
    swap(True, 70 * E, label="70 USDC in: moves away from mu_c past the dead zone -> charged in WETH")
    swap(False, 16 * E // 1000, label="0.016 WETH in: back toward mu_c -> no charge")
    swap(False, 30 * E // 1000, label="0.03 WETH in: crosses mu_c, ends beyond -z -> charged on the away part only")
    swap(False, 30 * E, exact_in=False, label="exact-out 30 USDC (WETH in): further away -> charge on the input side")
    swap(True, 5 * E // 1000, exact_in=False, label="exact-out 0.005 WETH (USDC in): toward mu_c -> no charge")
    summary()


def main_collapse():
    """A new window: the first swap collapses mu_c to the current price and folds the last window's move into sigma."""
    summary()
    wait_window()
    swap(True, 2 * E, label="2 USDC in after the window: Collapse event, mu_c reset, sigma updated")
    swap(True, 8 * E, label="8 USDC in, same window: no new Collapse, still inside the dead zone of the new mu_c")
    swap(True, 30 * E, label="30 USDC in, same window: leaves the dead zone -> charged")
    summary()


def reverts():
    """Guards, simulated with eth_call (no gas, no state change)."""
    from pawtom_live import KEY, KEY_T, HOOK, ROUTER, POOL_MANAGER, T0, T1
    sel = lambda s: cast("sig", s)
    params = "(4000,1000000000000000000,1000000000000000000,83333333333333,60,60,1500000000000000000,90369611411506,30123203803835,271108834234518)"
    p_t = "(uint24,uint64,uint64,uint64,uint32,uint32,uint64,uint64,uint64,uint64)"
    print("\n### revert guards (eth_call)")
    simulate("setPoolParams on an initialised pool -> PoolAlreadyInitialized",
             "call", HOOK, f"setPoolParams({KEY_T},{p_t})", KEY, params, "--from", ME, expect=sel("PoolAlreadyInitialized()"))
    other = f"({T0},{T1},450,200,{HOOK})"
    simulate("setPoolParams from a non-owner -> NotOwner",
             "call", HOOK, f"setPoolParams({KEY_T},{p_t})", other, params, "--from", "0x000000000000000000000000000000000000dEaD",
             expect=sel("NotOwner()"))
    bad = params.replace("(4000,", "(0,", 1)
    simulate("setPoolParams with capPips = 0 -> InvalidParams",
             "call", HOOK, f"setPoolParams({KEY_T},{p_t})", other, bad, "--from", ME, expect=sel("InvalidParams()"))
    bad = params.replace("(4000,", "(999600,", 1)
    simulate("setPoolParams with cap + fee >= 100% -> InvalidParams",
             "call", HOOK, f"setPoolParams({KEY_T},{p_t})", other, bad, "--from", ME, expect=sel("InvalidParams()"))
    dyn = f"({T0},{T1},8388608,10,{HOOK})"
    simulate("initialize a dynamic-fee pool -> DynamicFeeNotSupported (wrapped by the PoolManager)",
             "call", POOL_MANAGER, f"initialize({KEY_T},uint160)", dyn, str(2 ** 96), "--from", ME,
             expect=sel("DynamicFeeNotSupported()")[2:])
    # Quote and simulate in one block: a charged quote drifts by ~1e-6/min while the pool is idle (the pending
    # collapse folds the idle time into sigma), so a quote from an earlier block is not exact.
    b = cast("block-number", "--rpc-url", RPC)
    q = quote(True, 100 * E, True, block=b)
    deadline = str(int(time.time()) + 300)
    simulate("exact-in with amountOutMin = quote + 1 (charge counts against slippage) -> revert",
             "call", ROUTER, f"swapExactTokensForTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)",
             str(100 * E), str(q + 1), "true", KEY, "0x", ME, deadline, "--from", ME, "--block", b)
    r = cast("call", ROUTER, f"swapExactTokensForTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)",
             str(100 * E), str(q), "true", KEY, "0x", ME, deadline, "--from", ME, "--rpc-url", RPC, "--block", b, check=False)
    print(f"  [{'FAIL' if r.startswith('ERR') else 'PASS'}] exact-in with amountOutMin = quote (same block) -> succeeds")
    qi = quote(True, E // 10, False, block=b)
    simulate("exact-out with amountInMax = quote - 1 -> revert",
             "call", ROUTER, f"swapTokensForExactTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)",
             str(E // 10), str(qi - 1), "true", KEY, "0x", ME, deadline, "--from", ME, "--block", b)
    swap_t = "(bool,int256,uint160)"
    simulate("hook.beforeSwap called directly (not the PoolManager) -> NotPoolManager",
             "call", HOOK, f"beforeSwap(address,{KEY_T},{swap_t},bytes)", ME, KEY, "(true,-1,4295128740)", "0x",
             "--from", ME, expect=sel("NotPoolManager()"))


def edge_drain():
    """Narrow pool (TICK_SPACING=60): drain all WETH so the price runs to the minimum with no liquidity left."""
    summary()
    wait_window()
    swap(True, 2 * E, label="2 USDC in: opens a window (collapse at the start price)")
    swap(True, 2000 * E, label="2000 USDC in: drains the range, price runs to MIN, L = 0 -> charge held as claims")
    summary()


def edge_price_floor():
    """At MIN_SQRT_PRICE + 1 the price cannot fall further: the PoolManager rejects a 0->1 swap (eth_call)."""
    import time as _t
    from pawtom_live import KEY, KEY_T, ROUTER
    print("\n### 0->1 swap at the price floor (eth_call)")
    simulate("1 USDC in at MIN_SQRT_PRICE + 1 -> PriceLimitAlreadyExceeded", "call", ROUTER,
             f"swapExactTokensForTokens(uint256,uint256,bool,{KEY_T},bytes,address,uint256)", str(E), "0", "true", KEY,
             "0x", ME, str(int(_t.time()) + 300), "--from", ME, expect="7c9c6e8f")


def edge_return():
    """Next window, from the floor. The pool has no in-range liquidity, so there is no collapse: mu_c keeps the last
    backed price and the held claims stay held. The swap back into the range moves toward mu_c and is not charged.
    The next swap starts with liquidity in range: it collapses there and donates the held claims. (Hooks deployed
    before PWT-11 collapsed at the floor instead, and charged the rescue swap the full cap.)"""
    summary()
    wait_window()
    swap(False, E // 1000, label="0.001 WETH in after the window: no collapse with L = 0; back into the range,"
                                  " toward mu_c -> no charge")
    summary()
    swap(True, E // 100, label="0.01 USDC in: starts with L > 0 -> Collapse, held claims Donated and burnt")
    summary()


if __name__ == "__main__":
    globals()[sys.argv[1]]()
