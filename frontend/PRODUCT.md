# Product

Pawtom: a Uniswap v4 hook and its web app. The hook charges swaps by how far they move a pool's price away from where
it was last measured, and donates that charge to the pool's in-range LPs in the same swap. The web app lets anyone see
the mechanism live, try it (simulated or for real on testnet), and follow what it does for traders and LPs.

## Platform

web

## Stack

Owner-chosen: Vite + React (TypeScript); wallet connection with solariskit, social login (X, Google, email) with Privy;
Supabase for the database (backend phase). Deployed on Vercel from this repository (`frontend/`). React Router 7
framework mode for pre-rendering is our recommendation within the owner's Vite choice.

## Users

- **Hackathon judges (UHI 11)**: arrive cold, often without a funded testnet wallet; need to grasp the idea in seconds and
  see it work without connecting.
- **Traders on testnet**: want to swap and understand why a swap was or was not charged.
- **Liquidity providers**: want to see what the charge earns them versus a plain pool.
- **Integrators and researchers**: routers, indexers and quants who need exact formulas, addresses, events and evidence.

## Product Purpose

Make a novel AMM mechanism understandable, trustworthy and usable: show the reference price, the uncertainty band and
the charge before anyone signs, and show the evidence honestly, including where it falls short.

## Positioning

A Uniswap v4 hook, not a new exchange. Its idea comes from physics: Schrödinger's measurement (the price is measured
once per window, then left alone), Heisenberg's uncertainty (a band of normal moves, w = σ√T), and Uniswap v4 (the charge
is taken by the hook and paid to LPs in the same swap). The physics is the explanation of the mechanism, never a costume.

## Operating Context

Unichain Sepolia testnet (chain 1301) for the hackathon. No mainnet concerns for now. Read-only access for everyone;
wallets only for writing. Mostly desktop for judges and integrators, but the swap must work fully on phones.

## Capabilities and Constraints

- Live chain reads from public RPC (pool state, hook state, quotes via V4Quoter); history via logs until the Supabase
  indexer exists.
- No USD prices: test tokens have no market value.
- The connect-wallet step must never block viewing anything.
- Test gas and tokens for social-login wallets come from a rate-limited drip (backend phase); "Simulate this swap" covers
  everyone until then.

## Brand Commitments

- Light and dark themes; the light theme in soft colours; no rounded typefaces.
- A custom mascot and illustration system expressing Schrödinger's cat, Heisenberg's uncertainty and Uniswap v4,
  animated where it helps.
- Professional, clean, free of generic "AI-made" patterns.
- The owner's interaction checklist (tabular numbers, optical centering, concentric radii, alpha borders, layered
  shadows, balanced headlines, origin-aware popovers, strong ease-out, masked scroll edges, tactile buttons, skeletons,
  optimistic updates, command menu, shortcut hints, undo toasts, stale-while-revalidate, pre-rendering, BlurHash, view
  transitions, swipe-to-dismiss sheets, interruptible animations, predictive back, hit slop, safe-area insets,
  one-time-code autofill, continuous corners, idempotency keys, safe-triangle menus) applies everywhere.

## Evidence on Hand

Six-year backtest (8–10% less LP loss than a plain pool), split-invariance (99.97% of the one-swap charge kept when a
move is split 20 ways, against 52% for a linear surcharge), an on-chain replay of six years through the live hook
(2,190 / 2,190 swaps match the model), 89 tests, an internal review with 16 findings, and a real-flow study showing
displacing swaps on Unichain mainnet would pay about 2× more per dollar than restoring ones.

## Product Principles

1. Show the charge before signing, every time, in plain numbers.
2. Never claim the hook detects informed traders; it charges distance moved.
3. Read-only first; writing is one step away, never a gate.
4. Evidence is honest, including the result that goes against us.

## Accessibility & Inclusion

WCAG 2.2 AA contrast in both themes; full keyboard use with visible focus; reduced-motion alternatives for every
animation; meaning never carried by colour alone; 44 px touch targets.
