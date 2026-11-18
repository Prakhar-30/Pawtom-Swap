# Pawtom frontend: layouts and design system (v3, final)

v1 was drafted from market research, then argued against by a separate critic that applied the installed design skills
(impeccable, hallmark, design-taste-frontend, frontend-design, landing-page-design, ui-ux-pro-max, web-design-guidelines,
bencium, uizze-ui, shadcn-ui). v2 adopted its fixes except where marked; v3 adopts its second and third rounds; the third round found no S1 and one S2 (faucet abuse), now fixed. Tags show which rule drove a decision.

Stack: Vite 8 + React 19 + TypeScript; React Router 7 **framework mode** with `prerender` for `/` and `/docs/*`;
wallet providers (wagmi, Privy, solariskit) render client-only to avoid hydration mismatch; spike result: `@privy-io/wagmi`'s
sync replaces every wagmi connector with Privy's own (`connectors.setState`), which would wipe solariskit's wallets, so
it is **not used**; a small Pawtom bridge appends the Privy embedded wallet's EIP-1193 provider as one extra `injected`
connector (`id: "privy"`) and connects it after social login, leaving solariskit's connectors intact; email OTP uses Privy headless `useLoginWithEmail` so the input can
carry `autocomplete="one-time-code"`; solariskit (wagmi 3) for wallets + Privy for X / Google / email; TanStack Query
(stale-while-revalidate); React Router 7 (view transitions); Motion (interruptible springs); cmdk; sonner; vaul; Radix
primitives. Supabase arrives with the backend (indexer + profiles).
Chain: Unichain Sepolia (1301). Hook v6 `0x4c252FC4735909D935e1BdD29C82ab3E130510c4`, PoolManager
`0x00B036B58a818B1BC34d502D3fE730Db729e62AC`, router `0x9cD2b0a732dd5e023a5539921e0FD1c30E198Dba` (plain ERC-20
approve, not Permit2: the critic's Permit2 point does not apply to this router), V4Quoter
`0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472`.

## 0. The product, truthfully

A Uniswap v4 hook. Each pool keeps a reference price μ, re-measured at the **first swap after the window T has passed**
(and only with liquidity in range). Moves within the dead zone (= LP fee) of μ pay only the LP fee; moves beyond it pay
a growing share, capped at 40 bps, donated to in-range LPs in the same swap. Width of "normal" moves: w = σ√T.
It charges **distance moved**, not knowledge: on real Unichain flow, displacing swaps paid ~2× more per dollar. Copy
never claims to detect informed traders.

## 1. Global shell

- **Top bar** (56 px, sticky, surface at 80% + backdrop blur, alpha bottom border): Pawtom glyph + wordmark · Swap ·
  Dashboard · Analytics · Docs · ⌘K search pill (with `⌘K` hint) · **network pill** · theme toggle · **one Connect
  button**. No separate "Pool" nav: liquidity lives in Dashboard. [lpd one CTA]
- **Network pill** = chain + "Testnet" mark + data freshness (line 1 "Unichain Sepolia", line 2 "block 1.2 s ago"); when data is stale it
  shows muted ink + a clock icon + "data 40 s old" (amber is reserved for the mechanism) (SWR status). Two lines, no
  middle-dot string. Values never show USD; test tokens show token amounts only. [critic S2]
- **Connect** opens one sheet: social row first (X, Google, email via Privy, email OTP with `autocomplete="one-time-code"`),
  then external wallets (solariskit list). Privy's embedded wallet is bridged into the same wagmi 3 config, so every
  hook downstream sees one account. Connected: avatar (polycon) + short address; menu: copy, explorer, dashboard,
  disconnect.
- **No wallet gate anywhere.** Every page renders from public RPC + indexer. A write action opens the Connect sheet in
  place and resumes the exact action after connecting (amount, tokens preserved).
- **Gas for social wallets** [critic S1]: "Get test ETH and tokens" is one action backed by a rate-limited serverless
  drip (Vercel function, funded burner): 0.001 ETH + test USDC/WETH once per address, idempotency key = address.
  Abuse limits [critic round 3]: only requests carrying a Privy auth token verified server-side, max 3 per IP per day,
  skip addresses already holding ≥ 0.0005 ETH; when the drip wallet runs low the button reads "Faucet empty, try
  Simulate" so it never dead-ends. Built
  as the first backend piece, right after the frontend. Until it ships, and for anyone who never connects, every swap
  card has **"Simulate this swap"**: it runs the exact quote and shows the full result (output, charge, where it lands on
  the curve, LPs paid) with no wallet and no gas.
- **Command menu** (⌘K / Ctrl K, also `/` on swap for token search): pages, tokens, actions ("Swap 1 WETH → USDC",
  "Copy hook address", "Toggle theme"), docs headings. Every action shows its shortcut on the right.
- **Shortcuts** (ignored while an input has focus) shown in tooltips: `F` flip, `M` max, `Esc` close, `G S` / `G D` / `G A` navigate, `?` shortcut sheet.
- **Mobile** (< 768 px): top bar = glyph + network dot + Connect; bottom tab bar (Swap · Dashboard · Analytics · More)
  with `env(safe-area-inset-bottom)`; More holds Docs, theme, search. Sheets (token picker, settings, connect, review)
  are vaul bottom sheets: swipe-to-dismiss, and each pushes a history entry so Android back / predictive back closes the
  sheet, not the page.
- **Theme**: first visit follows `prefers-color-scheme`; the choice is stored and applied by an inline script before first
  paint in the prerendered HTML (no flash).
- **Footer** on landing and docs only.

## 2. Landing (`/`), pre-rendered

Goal: grasp it in 10 s, try it with no wallet, trust it in 60 s.

1. **Hero** (one viewport). Left: balanced headline **"Swaps pay for how far they move the price."** Subhead (the charge depends on distance from μ,
   not on trade size): **"Swaps near the last measured price pay the LP fee. Moves away pay LPs."** (13 words: a
   deliberate one-word waiver of the 12-word rule, for accuracy) Primary CTA **"Try a swap, no wallet
   needed"** → `/swap`; secondary text link "How it works". Right: **the live charge curve**, the product itself
   [hm signature; critic S1]: the pool's real μ, dead zone and band (band width driven by live σ), and a draggable trade
   marker that starts at the *current* price (not at μ), so a small swap that starts beyond the dead zone visibly pays; dragging shows "this move pays 12.4 bps → LPs" from the formula with live parameters. The Pawtom glyph sits
   in the curve as the marker's handle.
2. **How it works**: one diagram that advances through three beats as you scroll (Measure → Uncertainty → Charge), the
   same SVG re-composed, not three cards. Each beat's heading names the physics in sentence case
   ("Schrödinger: the price is measured, then left alone", "Heisenberg: the band of normal moves", "Uniswap v4: the
   charge goes to LPs in the same swap"), then one sentence.
3. **Evidence**, honest and inline-SVG (themes correctly): six-year backtest (8–10% less LP loss) · split-invariance
   (99.97% vs 52%) · 2,190 / 2,190 on-chain replay. Directly beside them, the caveat in the same type size: "On real
   Unichain flow, displacing swaps paid about twice as much per dollar. Next: a reference that tracks fair value inside
   the window, without an oracle." [critic S1]
4. **Closing**: one row of three plain links: "Trade", "Provide liquidity", "Integrate". [critic S2: no card triad]
5. Footer.

Dropped from v1: the 4-number live strip (hero-metric template; reads ~0 on testnet). [imp refuse]

## 3. Swap (`/swap`), the core (Operate mode: brand lives in precision, no mascot) [imp]

Desktop ≥ 1200 px: swap card (440 px) left-centre, **Mechanism panel** right. < 1200 px: card, then panel as tabs below.

**Swap card**
- Auto slippage = price-impact buffer, plus charge headroom when the window is due or
  closes within 5 s (cap 40 bps). If the submit
  re-quote is worse than the shown minimum received, stop and show the difference before sending. [critic S2]
- Header: "Swap" · quote age as text ("Quote 2 s old", re-quotes every new block while focused) · settings (origin-aware
  popover: slippage Auto / custom, deadline; changing slippage back to Auto shows an undo toast).
- "You pay": amount (tabular, 32 px), token chip (opens token picker: search, recent, balances; morphs via view
  transition), balance with **Max** and **50%** (44 px hit areas via padding), when connected.
- **Flip** (40 px visual, 44 px hit, concentric radius, optically centred arrow; `F`).
- "You receive": quoted amount (exact-in) **or** required input (exact-out, when the user types in this field).
- **Charge row with meter** (shown once, never collapsed): a bullet chart: dead zone (hatched, labelled "LP fee only")
  → band → cap, marker at this trade with value in bps and token amount; zones labelled, never colour alone
  [uupm colour-only]. Exact-in: charge reduces output; exact-out: charge raises input; the row says which.
- Always visible: **Pawtom charge** · **Minimum received** (includes charge and slippage) · **Network cost**.
- Collapsible "Details" summary line (e.g. "1 WETH = 2,256.10 USDC · impact 0.04%"): rate (direction toggle), LP fee,
  price impact, max slippage, route (Pawtom pool, 1 hop).
- **Window state line** (truth, not a countdown) [critic S1]: "Window open 0:23 of 60 s" → past T: "Window due: your swap
  re-measures the price; the charge is re-quoted on submit." The quote is re-fetched at submit and the minimum received
  covers the charge.
- **Primary button**, label = the blocker: Enter an amount → Connect to swap → Switch to Unichain Sepolia → Get test ETH
  and tokens → Approve USDC (step 1 of 2; exact amount by default, "unlimited" toggle) → Swap → Swapping… (tx link) → Swapped (explorer link, "Swap again").
  Submit carries an idempotency key (one in-flight tx per key; double clicks are no-ops). Tactile: scale 0.97 on press,
  100 ms.
- **Escalation** only when price impact ≥ 3% or charge + impact ≥ 1% of output: button becomes "Review high-cost swap"
  → review sheet. Charges below that stay inline. [critic S1: 25 bps would catch nearly every charged trade]
- After a swap: optimistic row in Recent swaps (pending → confirmed, or rolled back with an error toast).

**Mechanism panel** (tabs: Window · Curve · Swaps)
- Window: price line for the last 30 min with μ, dead zone band and w band (the only blurred element: the band's soft
  edge = uncertainty) [critic S1 blur]; a "re-measure" tick on the axis at each collapse.
- Curve: K(x) with the current trade's path shaded (avgK), live parameters listed (σ, T, w, z, cap).
- Swaps: last 20 swaps through the hook, masked scroll edges; charged rows show the charge; the user's own pinned.
- Testnet sparsity: a labelled toggle **"Replay a real hour"** (whole panel tinted + pinned banner; replay data never
  reaches the swap card's quote) (Unichain mainnet ETH/USDC, from our real-flow dataset)
  fills the panel with real data, clearly marked as a replay. [critic S2]
- Skeletons for every async region.

## 4. Dashboard (`/dashboard/:address?`), personal

- Address in the URL (shareable); no address + not connected → a single input "Paste an address or ENS" (ENS resolved
  on Ethereum mainnet) + "or connect". Empty states explain what will appear and link to the action. [critic S2]
- Summary shows the roles the user has: Trader (swaps, volume, charges paid, avg bps) and/or LP (positions, LP fees,
  charges received). Net only when both non-zero. Counts, no prior-period deltas until 30 days of data. [critic S2]
- **Your swaps** table: time, pair, in, out, charge (bps + amount), tx; filters (pair, charged only); clearing filters
  gives an undo toast. Histogram of your charges only above 20 swaps.
- **Your liquidity**: positions in Pawtom pools: range bar vs current price, in-range state, fees + charges received;
  Add / Remove → Connect sheet if needed.
- Saved addresses (watchlist) with undo on remove.

## 5. Analytics (`/analytics`), platform

Decision: Analytics is platform-only; personal lives in Dashboard (avoids duplicate surfaces). [critic S2]
- 4 tiles max: Swaps · Charged share · Charges to LPs · Avg charge (bps). Each with data age.
- **Hero chart, the honest one**: charge per dollar for swaps moving **away from μ vs toward μ** over time (computable
  from the hook's own state on testnet). The mainnet real-flow study (displacing vs restoring against Binance) is a
  separate, labelled static chart with its own definition. [critic S2]
- Then: charge distribution (histogram) · σ and window length over time · re-measure frequency.
- Tables: pools · largest charges · recent re-measures.
- Data: indexer (Supabase, with the backend); until then, client `getLogs` over recent blocks with SWR caching and a
  visible "last 24 h" scope.

## 6. Docs (`/docs/*`), pre-rendered MDX

Three columns: left nav (Introduction · Mechanism · Integrating · Contracts · Audit · Deployments · FAQ), centre prose,
right on-page TOC. The **live curve widget** sits inline and sticky within the mechanism section (sliders: σ, T, fee,
cap). Addresses with copy buttons and explorer links. Integrator quickstart: quote with V4Quoter (viem snippet).
Equations with KaTeX (STIX Two Math). The sidebar is an expanded tree (Stripe, Vercel). Safe-triangle aiming lives where
submenus are natural: the top-bar **Docs** menu (sections → pages) and the account menu (Explorer → per-contract links).

## 7. Design system

**Palette, "spectral lines"** (from lab emission lamps: sodium amber = measurement, helium teal = paid to LPs). No cream,
violet, acid green, or Uniswap pink. [fd defaults; critic S2]

| Token | Light | Dark |
|---|---|---|
| bg | #F2F4F3 | #0F1316 |
| surface | #FAFBFA | #161B1F |
| raised | #FFFFFF | #1D2328 |
| ink | #16201C | #E4EAE8 |
| muted | #5A6662 | #8F9B98 |
| border | rgba(22,32,28,.10) | rgba(228,234,232,.09) |
| measure (fill, ink text) | #E8A53A | #F2B544 |
| measure-text | #8A5A00 | #F2B544 |
| lp (earned) | #14706B | #4CC2BA |
| danger | #B8392F | #EE7064 |

A charge is never red: it is a transfer to LPs.

**Type**: Schibsted Grotesk (UI + display, not rounded; ships `tnum`, checked with fontTools). It has no Greek or maths,
so a second `@font-face` with `unicode-range` U+0370–03FF, U+2190–21FF, U+2200–22FF maps σ, μ, √, ≥, → to **STIX Two
Text**; ⌘ is an SVG `kbd` glyph. `tabular-nums` on live and table numbers; proportional figures on static display numbers;
JetBrains Mono only for addresses, hashes, code; KaTeX for maths. No Inter, Space Grotesk, Orbitron.

**Craft rules** (every component): tabular numbers · optical centering (glyphs nudged by measured offsets) ·
concentric radii (inner = outer − padding) · continuous corners (`corner-shape: squircle` as progressive enhancement;
fallback is plain `border-radius`, so shadows and borders are never clipped) · alpha borders · layered shadows (2–3 stacked, low alpha) · balanced headlines (`text-wrap:
balance`) · origin-aware popovers (`transform-origin` from Radix's `--radix-popover-content-transform-origin`) · strong
ease-out `cubic-bezier(.23,1,.32,1)` · masked scroll edges (`mask-image` gradients on scrollers) · tactile buttons
(0.97 scale, 100 ms) · interruptible animations (Motion springs, never CSS keyframes for interaction) · reduced motion
respected · 44 px hit targets · safe-area insets · skeleton loaders · optimistic updates · undo toasts (slippage,
filters, watchlist; never for transactions, which cannot be undone) · SWR everywhere · pre-render landing and
docs · BlurHash for raster images (Privy/X avatars, token logos, OG images) · view transitions between routes and for the token chip · swipe-to-dismiss sheets ·
predictive back · one-time-code autofill · idempotency keys (tx submit, Supabase writes) · safe-triangle submenus.

## 8. Mascot and illustration: Pawtom

Pawtom is never line art. It is an **implicit surface**: a level set of a sum of Gaussians, the same probability packet
the hook computes. [critic S1; imp "SVG doing geometry"]
- **Glyph**: a paw print made of five Gaussian blobs drawn as contour lines (a topographic map of a probability density).
- **Live**: its spread is w = σ√T. Higher σ loosens the contours into fog; at a re-measure the contours snap to one crisp
  outline (sharpness change only, no luminance flash). [hm floor 7]
- **Heisenberg**: contours keep constant area: squeeze one axis, the other stretches.
- **v4**: the "box" is two hairline brackets, `beforeSwap` and `afterSwap`, the paw steps through.
- **Charged**: amber contours peel off and flow into the teal LP band.
- **The cat is the landing diagram**: a level set blending two poses (curled asleep, sitting alert) is the superposition;
  the scroll-driven "Measure" beat collapses it to one pose (alert). Also on the 404 and empty states.
- **Size ladder**: 16 px favicon = one filled level set; 20–32 px = filled shape + one inner contour; ≥ 48 px = full
  contours, live σ. The wordmark carries identity at small sizes.
- **Performance**: precomputed 64×64 field, marching squares only when σ changes, static under reduced motion.
- Computed in the browser (marching squares on a Gaussian field, SVG paths), so it stays live, themeable and tiny.
