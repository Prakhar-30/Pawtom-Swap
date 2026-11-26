# Pawtom on Unichain Sepolia

Live deployments of `PawtomHook` against the canonical Uniswap v4 contracts. **v8** is the current design: a momentum charge on swaps that continue the last block's measured move, and a priority charge set as a rate per gwei of priority fee above a floor ([`MECHANISM.md`](../../MECHANISM.md)). v7 had the same momentum charge with a priority charge priced in ETH. v1 to v6 charged moves away from a reference re-measured every 60 s, which real flow showed charging uninformed flow more than informed flow; they stay deployed as the record.

| Version | Hook | Status |
|---|---|---|
| **v8** | [`0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4`](https://unichain-sepolia.blockscout.com/address/0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4) | **Current: measured momentum + a priority rate.** Runs the app's main USDC/WETH pool. See [v8](#v8-the-priority-rate). |
| v7 | [`0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4`](https://unichain-sepolia.blockscout.com/address/0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4) | Superseded: the priority charge was an amount of ETH, once per transaction. See [v7](#v7-measured-momentum). |
| v6 | [`0x4c252FC4735909D935e1BdD29C82ab3E130510c4`](https://unichain-sepolia.blockscout.com/address/0x4c252FC4735909D935e1BdD29C82ab3E130510c4) | Superseded. Gas-optimised 60 s-window design; ran the app's main pool and the [six-year replay](#v6-six-years-of-ethusdc-replayed-on-chain). |
| v5 | [`0x540567F4C0Fb08817e92bC13C9E412503fe450c4`](https://unichain-sepolia.blockscout.com/address/0x540567F4C0Fb08817e92bC13C9E412503fe450c4) | Superseded. Its first gas-optimised build held a charge whenever `donate` failed for any reason; v6 holds only when no liquidity is in range. |
| v4 | [`0x7387BEb979DB68E264DF712992fbd908bA0F90C4`](https://unichain-sepolia.blockscout.com/address/0x7387BEb979DB68E264DF712992fbd908bA0F90C4) | The PWT-13 volatility cap. It runs the native ETH/USDC pool. See [v4](#v4-pwt-13-and-a-native-eth-pool). |
| v3 | [`0x876d1D611c905ADE7Ce7DC3d2f65d72de71FD0c4`](https://unichain-sepolia.blockscout.com/address/0x876d1D611c905ADE7Ce7DC3d2f65d72de71FD0c4) | The platform's first WETH/USDC pools. See [v3](#v3-the-platform-deployment). |
| v2 | [`0x9cEDea13Ec37604259C2613a7ac0bd96901410C4`](https://unichain-sepolia.blockscout.com/address/0x9cEDea13Ec37604259C2613a7ac0bd96901410C4) | The PWT-11 fix proven live: no collapse without in-range liquidity. See [v2](#v2-the-pwt-11-fix-live). |
| v1 | [`0xBab51E49B798D166f7C1b4cdb69840D25b8450c4`](https://unichain-sepolia.blockscout.com/address/0xBab51E49B798D166f7C1b4cdb69840D25b8450c4) | Kept as-is: its pools and the 14 swaps below are the record of the first live test. |

## v8: the priority rate

| | |
|---|---|
| Hook | [`0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4`](https://unichain-sepolia.blockscout.com/address/0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4), source verified (solc 0.8.30, 10,000 runs), deployed at block 68,828,406 |
| Defaults | `PawtomConfig.ethUsdc5bps()`: momentum as in v7 (cap 2 bps, w = 1.1σ, dead zone 0.111 × fee, 60 s); priority 10 bps of each swap per gwei above 0.1 gwei, capped at 0.1%, on every swap |
| Main pool | USDC/WETH, fee 450, **tick spacing 20**, id `0xa44025b9aae971eb76839a3f87af584d9d8b447ad23924bfbd95c6b4a6044862`, initialised at block 68,828,524 at the v7 pool's price (3,017.11 USDC per WETH), liquidity L = 5.2480e16 on ticks 188,680 to 203,680 (v7: 5.2538e16) |
| Not used | The key with tick spacing 10 was initialised first at a wrong price: the starting price went through 64-bit shell arithmetic and wrapped. It holds only a dust position (L = 147) at a meaningless price, and nothing reads it. A pool cannot be re-initialised, so the main pool uses tick spacing 20 and the same range width |

Four live checks, each read from its receipt and checked to the wei ([log](logs/v8/live_checks.txt)):

| Swap | Block | Hook events | Result |
|---|---:|---|---|
| A: 3,000 USDC in (price down), 1 wei tip | 68,838,879 | `Measured` 0 (the block of creation moved nothing) | No charge |
| B: 500 USDC in, continuing A's −20.8 bps move | 68,838,890 | `Measured` −20.794 bps; `Charged` momentum 33,054,818,824,126 wei of WETH | **⌈2 bps × output⌉** exactly, the cap |
| C: 0.1 WETH in, against B's −3.5 bps move | 68,838,899 | `Measured` −3.464 bps | No charge |
| D: 2,000 USDC in, against C's move, **0.7 gwei tip** | 68,838,911 | `Measured` +2.095 bps; `Charged` priority 396,397,629,106,812 wei of WETH | **⌈6 bps × output⌉** exactly (10 bps × 0.6 gwei); no momentum |

The Supabase indexer (`unichain-sepolia:pawtom-v8` stream) reads the same four swaps with the same charges, directions and tips. Gas over a plain swap, in the test suite: 12.2k uncharged, 28.9k charged, 44.9k for a block's first swap.

## v7: measured momentum

| | |
|---|---|
| Hook | [`0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4`](https://unichain-sepolia.blockscout.com/address/0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4), source verified (solc 0.8.30, 10,000 runs), deployed at block 68,806,209 |
| Defaults | `PawtomConfig.ethUsdc5bps(1)`: momentum cap 2 bps, w = 1.1σ, dead zone 0.111 × fee, a measurement counts for 60 s; priority 300,000 × (bid − 0.1 gwei) wei, capped at 0.1%; WETH is currency1 |
| Main pool | USDC/WETH, fee 450, tick spacing 10, id `0x1c245d43249e7a1d93d93b423df6cc89b1d57427d5ac8d235a0e0b93e05fafb9`, initialised at block 68,806,262 at the v6 pool's price (3,006.30 USDC per WETH), liquidity L = 5.2538e16 on ticks 188,730 to 203,730 (v6: 5.2511e16) |

Four live checks, each read from its receipt ([log](logs/v7/live_checks.txt)):

| Swap | Block | Hook events | Result |
|---|---:|---|---|
| A: 3,000 USDC in (price down), 1 wei tip | 68,806,364 | `Measured` 0 (first block after creation) | No charge |
| B: 500 USDC in, continuing A's −20.8 bps move | 68,806,372 | `Measured` −20.809 bps; `Charged` momentum 3.317e13 WETH | **2.00 bps**, the cap |
| C: 0.1 WETH in, against B's −3.5 bps move | 68,806,380 | `Measured` −3.466 bps | No charge |
| D: 2,000 USDC in, against C's move, **2 gwei tip** | 68,806,455 | `Measured` +2.089 bps; `Charged` priority 5.7e14 WETH | **300,000 × (2 − 0.1) gwei = 0.00057 WETH** exactly; no momentum |

The Supabase indexer reads the same four swaps with the same charges, directions and tips (`unichain-sepolia:pawtom-v7` stream). Gas over a plain swap, on a fork of this deployment: 12.4k uncharged, 43.7k for a block's first swap (measure + charge).

## v6: gas-optimised, every swap under 30k

v6 runs the same scenarios as v3 on the same tokens and the same liquidity: main pool L = 5.2511e16 and narrow pool L = 9.443e15, tick spacings 10 and 60, NFTs #8039 and #8040. The source is verified on Blockscout. All checks pass: [guards](logs/v6/guards.txt) 13/13, [dust](logs/v6/dust.txt) 8/8, [ramp](logs/v6/boundary.txt) 35/35, [round trip](logs/v6/roundtrip.txt) 6/6, [drain and rescue](logs/v6/drain_rescue.txt) 9/9.

There is no per-swap charge event any more. The harness reads each charge from the PoolManager's `Donate` sent by the hook, or from `ChargeHeld` when the charge is held, and derives avgK from the `Swap` event.

The same swaps on v3 and v6, by actual `gasUsed`:

| Swap | v3 | v6 | Change |
|---|---:|---:|---:|
| Dust, first swap of a window | 135,437 | 124,713 | −10,724 |
| Dust, later swaps (×3) | 115–126k | 113–121k | −2.3k to −5.1k |
| +4.0 bps, inside the dead zone (opens the window) | 142,856 | 131,820 | −11,036 |
| Charged legs of the ramp, +4 → +400 bps (×7) | 142.6–145.2k | 132.9–135.5k | **−9,688 each** |
| −395 bps back toward mu_c (not charged) | 125,743 | 120,610 | −5,133 |
| Round trip in one transaction | 167,903 | 155,082 | −12,821 |
| Drain to MIN_TICK (charge held) | 583,916 | 581,807 | −2,109 |
| Rescue back into range (no collapse with L = 0) | 561,907 | 556,381 | −5,526 |
| Collapse that donates held charges | 160,033 | 151,318 | −8,715 |
| **All 19 swaps** | **3,556,094** | **3,399,514** | **−156,580** |

The −9,688 on every charged leg matches the unit-test overhead, which went from 39.3k to 29.6k.

**Found while deploying v5.** v5 was the first optimised build. A v5 drain ran out of gas at its estimated gas limit, which showed that holding a charge on *any* `donate` failure was unsafe: an out-of-gas inside `donate` would silently turn a donation into a held charge. v6 holds a charge only on `Pool.NoLiquidityToReceiveFees` and reverts on every other failure (`test_donateFailureOtherThanNoLiquidityRevertsTheSwap`). The harness now also sends swaps with a fixed 3M gas limit, so a lagging RPC node's estimate cannot starve them.

## v6: six years of ETH/USDC, replayed on chain

`script/04_ReplayHistory.s.sol` (in the git history up to commit e081aee; v7 has no 60 s window to replay a day into) created a fresh pool on hook v6 with its own test tokens, then swapped it to each of 2,190 daily ETH/USDC closes (Nov 2020 to Oct 2026), one swap a day, in chunks of 150 steps. That is 2,204 transactions: 14 to set up, 2,190 swaps, every receipt successful, from block 68,172,786 to 68,179,156.

| | Address |
|---|---|
| Hook (v6) | [`0x4c252FC4735909D935e1BdD29C82ab3E130510c4`](https://unichain-sepolia.blockscout.com/address/0x4c252FC4735909D935e1BdD29C82ab3E130510c4) |
| Replay token0 | [`0x28C589485057DA49A5f0100878A0cab87fC82BCB`](https://unichain-sepolia.blockscout.com/address/0x28C589485057DA49A5f0100878A0cab87fC82BCB) |
| Replay token1 | [`0xd1b07611C1aE1fB92d8F8aCB442A90755C03d935`](https://unichain-sepolia.blockscout.com/address/0xd1b07611C1aE1fB92d8F8aCB442A90755C03d935) |
| Swap router (PoolSwapTest) | [`0x5be87188791E537ade4C1e285A52A5a197e6AE16`](https://unichain-sepolia.blockscout.com/address/0x5be87188791E537ade4C1e285A52A5a197e6AE16) |

[`model/verify_replay.py`](../../model/verify_replay.py) reads the broadcast receipts, takes each PoolManager `Swap` as one day, derives its charge from the hook's same-transaction donation, and re-runs the model with the real block timestamps ([log](logs/replay_v6.txt)):

- **2,190 of 2,190 swaps match the model**, 0 differ.
- **Total charge on chain equals the model to 100.000000%** (1.123030e24 against 1.123030e24 wei of the output token).
- No swap shared a block with the one before, so every day opened its own collapse window.

The broadcast records are in [`broadcast/04_ReplayHistory.s.sol/1301`](../../broadcast/04_ReplayHistory.s.sol/1301). Forge's attempts that sent nothing are not kept.

## v4: PWT-13 and a native-ETH pool

v4 is the hook with the PWT-13 cap: a window's move counts at most 4σ in the volatility update. It runs a native ETH/USDC pool, which is how Unichain's real ETH/USDC pools are set up (ETH as currency0, no WETH). The source is verified on Blockscout.

| | Address / id |
|---|---|
| PawtomHook v4 | [`0x7387BEb979DB68E264DF712992fbd908bA0F90C4`](https://unichain-sepolia.blockscout.com/address/0x7387BEb979DB68E264DF712992fbd908bA0F90C4) (deploy tx `0xb49610bd…`; pool tx `0x827c11ee…`) |
| native ETH/USDC pool, tick spacing 10 | `0xfc576885f9ff18d06276d360661b20363a452a740afa169456aab5315a40643b`, NFT #8036: 0.005 ETH + 15 USDC (v3's USDC), ticks [-203750, -188750] |

The pool is small because it holds real testnet ETH. The [native scenario](logs/v4/native.txt) passed 18 of 18 checks over 6 swaps:
- Small swaps both ways inside the dead zone: ETH in is sent as the transaction's value, and the quote equals settlement.
- Buying ETH 30 bps away from mu_c is charged in ETH (avgK 0.56), and the charge is donated in ETH in the same swap.
- Selling ETH through mu_c to −30 bps is charged in USDC, on the away part only (avgK 0.27).
- An exact-output purchase of ETH toward mu_c is not charged.
- At the end the hook holds 0 wei of ETH and no claims.

Native ETH emits no Transfer event, so the harness reads the wallet's ETH balance change and adds back the L2 gas and the L1 data fee.

## v3: the platform deployment

All five contracts are verified on Blockscout. They show as "partial" matches because the build sets `bytecode_hash = "none"`, so there is no metadata hash to match; the code itself matches exactly. The hook was matched automatically as identical to v2.

| | Address / id |
|---|---|
| PawtomHook v3 | [`0x876d1D611c905ADE7Ce7DC3d2f65d72de71FD0c4`](https://unichain-sepolia.blockscout.com/address/0x876d1D611c905ADE7Ce7DC3d2f65d72de71FD0c4) (deploy tx `0x75c43d4b…`) |
| USDC: Pawtom USD Coin, **6 decimals**, token0 | [`0x577CC3ab9650832658029E3C9dd051A035f8eD23`](https://unichain-sepolia.blockscout.com/address/0x577CC3ab9650832658029E3C9dd051A035f8eD23). Anyone can claim 30,000 a day with `faucet()`. |
| WETH: Pawtom Wrapped Ether, 18 decimals, token1 | [`0x6e28800a4f656E30C03B3d26cF097C624a3932B1`](https://unichain-sepolia.blockscout.com/address/0x6e28800a4f656E30C03B3d26cF097C624a3932B1). Anyone can claim 10 a day with `faucet()`. |
| Owner (hook, both tokens) | `0x2A87506f791FBB0FcFbcCEaAB6BE6A2F26b06238` |
| main pool, tick spacing 10 | `0x94289ed3fc942064f23eb99e1bf35f14e7755ac25403691c03c4995e01e1bafc`, NFT #8033: 900,000 USDC + 300 WETH, ticks [188750, 203750] (about ±112%) |
| narrow pool, tick spacing 60 | `0x2f8f3465f358648782a96fd35d91f289c9e3fe790d1f35084d8ecef8df78bf62`, NFT #8034: 3,000 USDC + 1 WETH, ticks [196140, 196260] (about ±0.6%) |
| full-range pool, tick spacing 200 | `0x71f0d3442d38aeb294f084fd5fb8c71826a6e1954db1d692645f4b0494768dc1`, NFT #8035: 3,000 USDC + 1 WETH, ticks [-887200, 887200] |

All pools started at 3,000 USDC per WETH, at tick ~196,256 because of the 6-vs-18 decimal gap. The token contract is `script/testing/PawtomTestToken.sol`, deployed by `script/testing/02_DeployPawtomTokens.s.sol`. Scenarios are in `script/live/extreme.py`, and swap sizes are derived from live liquidity so that each swap moves the price by a chosen number of bps.

### v3 results: 30 swap transactions, 120 checks, 0 failures ([logs](logs/v3))

| Scenario | What it shows | Checks |
|---|---|---|
| [Dust](logs/v3/dust.txt) | 1 raw unit in each direction, exact-in and exact-out: nothing reverts and there is no charge. An input of 1e-6 USDC buys 0 WETH, because v4 rounds the LP fee up to the whole unit (core behaviour, in LPs' favour). | 8/8 |
| [Dead-zone edge and ramp](logs/v3/boundary.txt) | Charge as a share of the output: 0 up to +4.0 bps; 0.0002 bps for +4.0 → +4.6, just past the 4.5 bps edge (avgK 5e-6); then 0.34, 5.2, 26.2 and 39.7 bps for successive legs; exactly 40.0 bps (the cap) from +50 to +400 bps; 0 on the way back. avgK rises monotonically. | 35/35 |
| [Round trip in one tx](logs/v3/roundtrip.txt) | 4,320 USDC → WETH → USDC through the same pool in a single transaction. The away leg pays avgK 0.60; the return leg pays nothing. The round trip costs 32.8 bps: 9 bps of LP fees plus a 23.9 bps charge. | 6/6 |
| [Cross-window splitting](logs/v3/split.txt) | +40 bps at once pays 0.00525 WETH (27.4 bps of output). The same move as five +8 bps steps, one per window, pays 0.000106 WETH in total, about 50× less, but it takes 5 minutes. This is the staleness tradeoff in numbers. | 32/32 |
| [Extreme range](logs/v3/extreme_range.txt) | Full-range pool. A 7.0e26 USDC swap pushes the price to tick −880,000. In the same window, a 7.0e14 WETH swap crosses the whole range to tick +879,999 (avgK 0.39: only the part moving away from mu_c counts). The next window returns it to 3,000. The hook math holds at u ≈ ±88 with amounts near 1e33 raw units; every charge is exact and liquidity stays in range throughout. | 14/14 |
| [Drain and rescue](logs/v3/drain_rescue.txt) | The narrow pool is drained to MIN_TICK; the 0.00398 WETH charge is held as claims. A further USDC-in swap reverts with `PriceLimitAlreadyExceeded`. The next window has no collapse while L = 0. The rescue swap is not charged, and the next swap collapses and donates the held claims. | 9/9 |
| [Idle drift](logs/v3/idle.txt) | With the window closed, the quote for a +30 bps move falls by 3.2–3.3 ppm per minute (−9.8 ppm after 3 minutes), as documented in PWT-12. | 1/1 |
| [Guards](logs/v3/guards.txt) (eth_call) | `PoolAlreadyInitialized`; `NotOwner`; `InvalidParams` for sigmaMin < 1e9 and for LP fee + cap = 100% (fee 996,000), while fee 995,999 initialises; dynamic fee rejected; `SwapAmountCannotBeZero`; slippage exact at quote / quote + 1 in the same block; `DeadlinePassed`; `NotPoolManager`; token `mint` from a non-owner. | 13/13 |
| [Faucet](logs/v3/faucet.txt) | 30,000 USDC and 10 WETH claimed; a second claim the same day reverts with `FaucetCooldown`. | 2/2 |

**What the extreme cases show beyond v1/v2:**
- **A restore after a backed extreme price still pays the cap.** With full-range liquidity, an extreme price is backed, so the window that closed there collapsed normally (PWT-11 rightly does not apply). The swap back to 3,000 then paid the full 0.4%. Whoever pushes a pool that far has already paid fees and charges on astronomically large amounts, and the restore's charge goes to the LPs, so this is not exploitable. But it is why the cap matters.
- **sigma clamps at its max after an extreme window** (21 bps/min) and decays with the EWMA weight of 0.005 per minute, a half-life of about 2.3 hours. Until then the packet is wider, so charges on that pool are lower.
- **Patient arbitrage pays about 50× less** by splitting a move across windows. That is the design's built-in limit on staleness: the price catches up within a few windows instead of the pool being bypassed. The window length and dead zone set the tradeoff.

## v1 addresses (chain 1301)

| | Address |
|---|---|
| PawtomHook v1 | [`0xBab51E49B798D166f7C1b4cdb69840D25b8450c4`](https://unichain-sepolia.blockscout.com/address/0xBab51E49B798D166f7C1b4cdb69840D25b8450c4) |
| Hook owner (deployer) | `0x2A87506f791FBB0FcFbcCEaAB6BE6A2F26b06238` |
| token0: Poincare USD Coin (USDC, 18 dec) | `0x1b4034d6c443eff3d2e9051a08147ef9ed8ebc70` |
| token1: Poincare Wrapped Ether (WETH, 18 dec) | `0x26b5d554c8118f247d5fa8a469ff3a3d3084a449` |
| PoolManager / PositionManager / V4 router / V4Quoter | canonical: `0x00B036B5…62AC` / `0xf969Aee6…d664` / `0x9cD2b0a7…5Dba` / `0x56dcd40a…4472` |

| Pool | Pool id | Tick spacing | Position | Purpose |
|---|---|---|---|---|
| main | `0x9419aa312210de878f6d8b0ac54753df127f4d2e0ffb9c56107cce237eb8df71` | 10 | NFT #8029: 15,000 USDC + 5 WETH, ticks [-87560, -72560] (about ±112%) | normal swaps |
| edge | `0xe8a1dea2e9e73e332087aa3b1fae68b87852069bef6adf9a34d29a1d8af3011b` | 60 | NFT #8030: ~300 USDC + 0.1 WETH, ticks [-80100, -79980] (about ±0.6%) | running out of liquidity |

Both pools started at 3,000 USDC per WETH. Deployment transactions are in `broadcast/00_DeployHook.s.sol/1301/` and `broadcast/01_CreatePoolAndAddLiquidity.s.sol/1301/` (hook: `0x9e3f88e0…`, main pool: `0xb3e3c87d…`, edge pool: `0x9ea6c61c…`). All of it, including the swaps, cost under 0.00001 ETH of gas.

## How the swaps were checked

`script/live/scenarios.py` sends each swap through the canonical router with `cast`, and `script/live/pawtom_live.py` decodes the receipt. Each swap is checked against the state of the block before it:

- **The quote matches settlement.** The V4Quoter, run on block N−1, gives the amount settled in block N to the wei.
- **The charge follows the formula.** The `CollapseCharge` amount equals `ceil(|unspecified| × cap × avgK)`, computed from the PoolManager's `Swap` delta.
- **The user receives the pool's output less the charge.** On an exact-in swap the user receives the pool's output minus the charge; on an exact-out swap the user pays the pool's input plus the charge. Both are read from the receipt's ERC-20 transfers.
- **The charge goes to LPs in the same swap.** The PoolManager emits a matching `Donate` in the same transaction whenever liquidity is in range.

Guard checks run as `eth_call`, so they cost no gas and change no state. Logs are in [`logs/`](logs).

## v1 results: 14 swaps, 47 checks, 0 failures

### Main pool: one collapse window ([log](logs/main_window.txt), [log](logs/main_collapse.txt))

Moves are measured against mu_c in USDC/WETH. The dead zone is z = 4.5 bps; w ≈ 7 bps.

| Swap | Move vs mu_c | Charge | avgK | Gas | Tx |
|---|---|---|---|---|---|
| 1 wei USDC in, first swap of the window | 0 → 0 bps | none; `Collapse` emitted | – | 133k | `0x965aabf3…` |
| 5 USDC in, inside the dead zone | 0 → +2.1 | none | – | 125k | `0x5fc5e0de…` |
| 70 USDC in, away past z | +2.1 → +31.3 | 0.0000578 WETH, donated | 0.621 | 160k | `0x976ac5fa…` |
| 0.016 WETH in, back toward mu_c | +31.3 → +11.2 | none | – | 124k | `0xd2c2b1e0…` |
| 0.03 WETH in, through mu_c and out past −z | +11.2 → −26.3 | 0.126 USDC, only on the part beyond −z | 0.351 | 143k | `0x6c9e170d…` |
| Exact-out 30 USDC, further away | −26.3 → −38.9 | 0.0000401 WETH, taken on the **input** side | 0.999 | 139k | `0xf66293ef…` |
| Exact-out 0.005 WETH, toward mu_c | −38.9 → −32.6 | none | – | 125k | `0xec71e614…` |
| *Next window:* 2 USDC in | 0 → +0.8 | none; `Collapse` sets mu_c = 2,990.24 and sigma 6.90 → 7.22 bps/min | – | 142k | `0x13a1f681…` |
| 8 USDC in, same window | +0.8 → +4.2 | none (no second collapse) | – | 125k | `0x81cc42a5…` |
| 30 USDC in, same window | +4.2 → +16.7 | 0.0000127 WETH, donated | 0.318 | 143k | `0xadbf2017…` |

### Edge pool: draining the range ([log](logs/edge_drain.txt), [log](logs/edge_return.txt), [log](logs/edge_floor.txt))

| Swap | What happened | Gas | Tx |
|---|---|---|---|
| 2 USDC in | opened a window, no charge | 159k | `0x08822459…` |
| 2,000 USDC in | Took all the WETH in range. Only 108.97 USDC was filled (a partial fill; the router settles what filled). The price ran to MIN_TICK (−887272) with L = 0. The 0.000145 WETH charge (avgK 1.0) was **held as ERC-6909 claims** and recorded in `accrued`. | 488k | `0xfb4e4264…` |
| 0->1 at the floor (eth_call) | The PoolManager reverts with `PriceLimitAlreadyExceeded`: the price cannot fall further. | – | – |
| 0.001 WETH in, next window | `beforeSwap` collapsed at the floor price while L = 0, so the claims **stayed held** and sigma clamped to its max (21 bps/min). The swap then jumped back into range, away from the new mu_c. It paid a 0.012 USDC charge (avgK 1.0), donated at once. | 494k | `0xda4d1523…` |
| 0.01 USDC in, next window | The collapse found L > 0. It emitted `Donated(0, 0.000145 WETH)`, donated the held claims and burned them. `accrued` and the hook's claims are back to 0. | 159k | `0xecb3b055…` |

### Guards ([log](logs/reverts.txt))

| Call | Result |
|---|---|
| `setPoolParams` on an initialised pool | `PoolAlreadyInitialized` |
| `setPoolParams` from a non-owner | `NotOwner` |
| `setPoolParams` with cap = 0, or with cap + fee ≥ 100% | `InvalidParams` |
| Initialise a dynamic-fee pool with the hook | `WrappedError(…, DynamicFeeNotSupported)` |
| Exact-in with `amountOutMin` = quote + 1 / = quote (same block) | reverts (`SlippageExceeded`) / succeeds: the charge counts against slippage |
| Exact-out with `amountInMax` = quote − 1 | `SlippageExceeded` |
| `beforeSwap` called directly by an EOA | `NotPoolManager` |

## Observations

1. **On an idle pool, quotes for charged swaps drift slowly.** When a window has long closed, the next swap's collapse folds all the idle time into sigma. Sigma decays toward its floor, w narrows and the charge grows. On the main pool, a 100 USDC quote fell by about 2e-6 of the output per minute (about 69 gwei of WETH). Quote and settlement agree exactly within a block and within an open window. Across blocks on an idle pool, an integrator needs a small slippage tolerance, which it should have anyway.
2. **After a collapse at a degenerate price, the swap that restores the price pays close to the full cap.** This was fixed in v2 as PWT-11. On the drained pool, the window closed while the price sat at MIN_TICK, so mu_c reset there. The swap back to about 3,000 then moved "away" from mu_c and paid avgK ≈ 1, the full 40 bps cap. This is bounded by the cap and only happens once a pool has been drained to an extreme price. It is still worth knowing for thin or empty pools: whoever restores the price pays the cap, and the charge goes to the remaining in-range LPs.
3. **Gas.** In-zone swaps cost about 124k. Charged swaps that donate cost about 140–160k. The first swap of a window costs 8–35k more for the collapse. Crossing the full tick range on the edge pool cost about 490k, almost all of it in the PoolManager.

## v2: the PWT-11 fix, live

| | Address / id |
|---|---|
| PawtomHook v2 | [`0x9cEDea13Ec37604259C2613a7ac0bd96901410C4`](https://unichain-sepolia.blockscout.com/address/0x9cEDea13Ec37604259C2613a7ac0bd96901410C4) (deploy tx `0xe5d4bacd…`). Source verified on Blockscout. |
| main pool, tick spacing 10 | `0xf674e8e86384e436b5e8ac24134707e597452c38e822d8901a0226f4d781a912`, NFT #8031: 10,000 USDC + 3.33 WETH, ticks [-87560, -72560] |
| edge pool, tick spacing 60 | `0x41c903f6de73283a7a5895022070168b636616a50ca8a8489956941135b66d9c`, NFT #8032: ~300 USDC + 0.1 WETH, ticks [-80100, -79980] |

On v2, the same drain-and-rescue sequence ([drain](logs/v2/edge_drain.txt), [rescue](logs/v2/edge_return.txt)) gives:

| | v1 | v2 |
|---|---|---|
| First swap after the window, starting at MIN_TICK with L = 0 | Collapses there: mu_c is reset to an extreme price and sigma clamps to 21 bps/min | **No collapse**: mu_c stays at 3,000 and sigma at 6.98 bps/min |
| That swap: 0.001 WETH back into the range | Charged 0.012 USDC (avgK 1.0) and received 2.996 USDC | **Not charged**; received **3.008 USDC** (`0xb0f28834…`) |
| Held 0.000145 WETH claims | Donated at the next window's collapse | Donated by the very next swap, which starts with liquidity in range (`0xad06e5b1…`). sigma updates normally, to 7.31 bps/min. |

The main-pool window ([log](logs/v2/main_window.txt)) and the guards ([log](logs/v2/reverts.txt)) also pass on v2. In total, v2 ran 11 swaps with 37 of 37 checks passing. The main pool holds two-thirds of v1's liquidity, so the same amounts move the price about 1.5× further.

## Reproduce

```bash
export PATH=$HOME/.foundry/bin:$PATH DEPLOYER_PRIVATE_KEY=<key>
export HOOK=0x9cEDea13Ec37604259C2613a7ac0bd96901410C4 \
       TOKEN0=0x1b4034d6c443eff3d2e9051a08147ef9ed8ebc70 TOKEN1=0x26b5d554c8118f247d5fa8a469ff3a3d3084a449
python3 script/live/scenarios.py reverts          # no gas
python3 script/live/scenarios.py main_window      # 7 swaps
python3 script/live/scenarios.py main_collapse    # 3 swaps
TICK_SPACING=60 python3 script/live/scenarios.py edge_drain        # the edge pool is back in range, so this repeats
TICK_SPACING=60 python3 script/live/scenarios.py edge_price_floor
TICK_SPACING=60 python3 script/live/scenarios.py edge_return
```

The amounts are sized for the pools as deployed. On the main pool, 10 USDC moves the price about 4 bps.
