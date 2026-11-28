"""An example mechanism for `pawtom-judge score NAME --mechanism examples/flat_fee.py`.

make(ds, swaps, sigma0) returns rate_fn(swap) -> the charge as a fraction of the swap's output. It is called once per
swap, in order, so it may keep state (as a hook does). Each swap has, among others:
  s.block, s.t (unix seconds), s.u0 / s.u1 (log-price before / after), s.vol (USD), s.out_usd,
  s.base_amt / s.quote_amt (whole tokens, the swapper's deltas), s.prio (priority fee per gas, wei, or None),
  s.lp_fee (the fee the swap paid, a fraction), s.first_in_block, s.liq (in-range liquidity after the swap).
Never read s.markout: that is the ground truth a mechanism cannot see.
"""
NAME = "flat 5 bps (example)"


def make(ds, swaps, sigma0):
    return lambda s: 0.0005
