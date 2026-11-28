# Pitfalls

- **Quoting at gas price 0** leaves out the priority charge. Quote at the priority fee the swap will use.
- **Sending with the quote as amountOutMin.** A later block brings a new measurement; the momentum charge can move by
  up to 2 bps. Use the slippage-bounded limit.
- **Trusting the priority charge off Unichain.** On Ethereum (MEV-Boost blocks) a high tip is not informed flow; on
  ETH/WBTC, high-tip swaps were uninformed (legs of multi-pool arbitrage). The priority rate is set per pool for this.
- **Confusing directions.** The pool's raw price is WETH per USDC (token1/token0); people read USDC per WETH. A raw
  up-move is a fall in USDC per WETH. The SDK's `moveBps` is in the displayed price.
- **Reading charges in the wrong currency.** Charges are in the *unspecified* currency: the output of an exact-input
  swap, the input of an exact-output swap. `Charged.inCurrency0` says which.
- **Reading a stale index as live.** The indexer updates about once a minute; check `asOfBlock` / freshness.
- **Overclaiming.** Pawtom recovers ~9-17% of informed profit depending on horizon, not most of LVR. Its LP benefit
  against a competing plain pool is not reliable week to week. Say so.
- **Treating the v7 pool as current.** v7 (`0x0517...D0c4`, tick spacing 10) is history; v8 is live. A tick-spacing-10
  key on the v8 hook was initialised at a wrong price by mistake and holds only dust: ignore it.
- **Asking for keys.** Never. Build unsigned transactions; the user signs.
