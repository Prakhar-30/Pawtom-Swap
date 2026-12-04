---
name: pawtom
description: Work with Pawtom, the Uniswap v4 hook that charges trades that chase the market and pays the charge to LPs. Use when quoting, explaining, building or reviewing swaps or LP positions on a Pawtom pool, integrating Pawtom into a router, app or bot, explaining what a Pawtom swap paid and why, or judging any charge or fee mechanism (Pawtom, VolatilePair, a priority tax) on real swap flow. Also use when someone asks how Pawtom works, whether it is routed by Uniswap, or how well it does.
---

# Pawtom

Pawtom is a Uniswap v4 hook. Every swap pays the pool's LP fee; on top of it, two capped charges, both donated to in-range LPs in the same swap:

- **Momentum** (up to 2 bps): paid by a swap that keeps pushing the price the way the last block moved it, rising with that move against the pool's own volatility. Free against the move, after a quiet block, or once the measurement is over 60 s old.
- **Priority** (up to 0.1%): 10 bps of the swap per gwei of priority fee above 0.1 gwei. Retail bids ~0.005 gwei and never pays it.

Live: v8 on Unichain Sepolia (testnet), hook `0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4`, pool USDC/WETH, fee 450, tick spacing 20.

## How to act

Prefer the `pawtom` MCP server's tools when they are available; if they are not, add it with `claude mcp add pawtom -- npx -y @pawtom/mcp`. Otherwise use `@pawtom/sdk` (`npm install @pawtom/sdk viem`), or `scripts/quote.mjs` here. Do not re-derive charges by hand when a tool can read them exactly.

| Task | Use |
|---|---|
| What a swap would pay | `pawtom_quote` (pass the priority fee the swap will really use) |
| Current state, "is anything being charged now?" | `pawtom_pool_state` |
| Why a past swap paid what it did | `pawtom_explain_tx` |
| Prepare a swap or LP change | `pawtom_build_swap`, `pawtom_build_add_liquidity`, `pawtom_build_remove_liquidity` |
| How well a mechanism targets informed flow | `pawtom_benchmark`, and `references/judging.md` |
| Exact formulas or parameters | `pawtom://mechanism`, or `references/mechanism.md` |
| Routing, quoting rules, events for integrators | `references/integrating.md` |

## Rules

1. **Quote at the priority fee the swap will be sent with.** The priority charge depends only on it; a quote at gas price 0 leaves the charge out. The tools default to 0.001 gwei (no charge). If a user or bot tips above 0.1 gwei, say what it will cost.
2. **Never send with the quote as the bound.** A swap that lands in a later block faces that block's measurement: up to 2 bps more or less. Use the quote's `limit` (slippage-bounded).
3. **Never sign, send or ask for a private key, seed phrase or wallet password.** Build unsigned transactions; the user signs in their own wallet. Say plainly that nothing has been sent.
4. **Say where the priority charge means nothing.** It is a signal of informed flow only on chains that order transactions by priority fee (Unichain). On Ethereum, blocks are built through MEV-Boost and the priority charge charged the wrong side (`references/pitfalls.md`).
5. **Report evidence with its uncertainty and its failures.** Give ratios with their 90% intervals, name the data span, and include where Pawtom fails (ETH/WBTC; against VolatilePair on its own pool). Never claim Pawtom "beats" another mechanism or that "LPs earn X% more" without the benchmark row that says so.

## Answering common questions

- **"Is this routed by Uniswap?"** Not automatically: hooks that return a swap delta need Uniswap's routing allowlist review, and only on chains Uniswap routes (so mainnet, not Sepolia). Details: `references/integrating.md`.
- **"Does it protect LPs?"** Out of sample on three unseen ETH/USDC weeks, v8 charges informed flow 1.45x per dollar what it charges uninformed flow [1.36, 1.56] and recovers ~13% of informed profit, at ~1 bp on small swaps. When a plain pool competes for routed flow, the priority charge never cost LPs money; the momentum charge's effect swung by week. It recovers a small share of LVR, not most of it.
- **"Why was I charged?"** Run `pawtom_explain_tx` on the transaction and relay its reasons.

## References

- `references/mechanism.md`: formulas, parameters, worked examples.
- `references/integrating.md`: quoting, slippage, events, routing and the allowlist.
- `references/judging.md`: how to judge a fee mechanism on real flow honestly.
- `references/pitfalls.md`: the mistakes that produce wrong numbers or wrong claims.
