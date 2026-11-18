# Pawtom Swap

*Paw* (Schrödinger's cat) + *atom* (Heisenberg's uncertainty) = **Pawtom**.

A Uniswap v4 hook that charges every swap the pool's normal LP fee **plus a collapse charge for the quantum overlap it destroys**. Small retail trades and trades back toward the last measured price pay about the base fee. Large displacements, typically arbitrage after a CEX move or a jump, pay up to a cap. The charge goes straight to the LPs who were in range for the trade.

Built on the [Uniswap v4 hook template](https://github.com/uniswapfoundation/v4-template) with Foundry.

## How it works

All prices are log-prices, `u = ln P`.

| Physics | Pool |
|---|---|
| Measurement / collapse | The first swap after the collapse window `T` has elapsed sets the reference `μc` = the current price. Every swap in that window, across any number of blocks, is measured against the same `μc`. |
| Schrödinger free spreading | The price state is a Gaussian packet of width `w = k_w · σ · √T`, where `σ` is an EWMA of per-second log-price volatility. |
| Heisenberg floor | The base fee already prices ±`f₀` of uncertainty, so moves within the dead zone `z = k_z · f₀` of `μc` are never charged. |
| Born fidelity | A displacement `d` beyond the dead zone keeps overlap `F = exp(−d²/2w²)` with the collapsed state; the decoherence kernel is `K = 1 − F`. |
| Path integral | A trade pays `c · avg(K) · |amount|`, with `K` averaged over the part of its own price path that moves away from `μc`. The integral is additive, so splitting a trade inside a window doesn't reduce the charge. |

The closed form of the path integral, the `erf` approximation (Abramowitz–Stegun 7.1.26) and its fixed-point implementation are in [`src/libraries/PawtomMath.sol`](src/libraries/PawtomMath.sol). A stdlib-only Python reference model is in [`model/pawtom_model.py`](model/pawtom_model.py).

The charge is taken in the swap's unspecified currency (output for exact-input swaps, input for exact-output) through `afterSwapReturnDelta`, rounded in favour of LPs, and donated in the same swap to the in-range LPs. The v4 Quoter returns exactly what the swap settles.

## Parameters

Per pool, set by the hook owner before the pool is initialised (`setPoolParams`), otherwise the hook's defaults. All values except pips and seconds are 1e18 fixed point.

| Parameter | Meaning | ETH/USDC 5 bps class (default) |
|---|---|---|
| Pool LP fee `f₀` | Static fee of the pool itself | 450 pips (4.5 bps) |
| `capPips` (`c`) | Maximum collapse charge | 4000 (40 bps) |
| `kW` | Packet width multiplier | 1.0 |
| `kZ` | Dead zone = `kZ · f₀` | 1.0 |
| `sigma0` | Initial volatility per second | 0.0007/√60 (7 bps per minute) |
| `sigmaMin`, `sigmaMax` | Volatility clamp | `sigma0/3` … `3·sigma0` |
| `alpha` | EWMA weight per second | 0.005 per minute |
| `intervalMin`, `intervalMax` | Collapse window `T` in seconds | 60, 60 (fixed) |
| `kT` | Adaptive window: `T = clamp((kT·z/σ)², min, max)` | 1.5 (unused while fixed) |

Other classes from the product overview: USDC/USDT 1 bp (`f₀` = 0.9 bps, `c` = 3 bps, `kZ` = 0.5) is a small gain; the ETH/USDC 30 bps class is not recommended. Recalibrate `sigma0` for the pair you deploy.

**Choosing `T`.** The window should be long enough that a typical move within it exceeds the dead zone. Otherwise an arbitrageur can follow the CEX price in steps that each stay inside it and pay nothing. That happens below roughly 25 s for ETH. The arbitrage trade probability in Milionis, Moallemi and Roughgarden's fee model reaches 50% at `T ≈ 2(γ/σ)²`, about 50 s for ETH, and the backtest used 60 s, so 30–120 s is the sensible range. The adaptive window (`intervalMin < intervalMax`) keeps the move per window constant as volatility changes, but it hasn't been backtested yet, so the fixed 60 s window is the default.

## Changes from the original design

The [product overview](https://claude.ai/artifact/JYpkXjFWkLcv5sHmU9KHsh) specified a collapse at the first swap of every block and donating charges at the next block. Testing changed both:

- **Time window instead of every block.** On Base and Unichain (1–2 s blocks) a per-block collapse lets an arbitrageur walk a 35 bps move in ~3.5 bps steps, one per block, each inside the 4.5 bps dead zone, paying nothing. With a 60 s window the same walk pays the full charge, and the hook reproduces the backtest's one-minute behaviour (parity with the Python model to about 1e-8).
- **Immediate donation instead of holding charges.** With held charges, a JIT position of 99× the pool added after a charged trade, plus a dust swap to trigger the donation, collected 98.99% of the charges in one risk-free transaction. Now each charge goes to the LPs in range for the trade that paid it. A charge is held as ERC-6909 claims only if the swap leaves no in-range liquidity, and it is donated at the next collapse that finds some.

## Results

Gas overhead over a plain v4 pool, measured with cold storage as on a real chain (`isolate = true`), and identical on a fork of the real Unichain Sepolia deployment:

| Swap | Extra gas |
|---|---|
| First swap in a window (collapse + charge) | 38.6k |
| Later swap in a window (charge) | 39.7k |

On a fork of Unichain mainnet, with a hook pool started at the live ETH/USDC 5 bps pool's price and given its in-range liquidity, a 35.5 bps arbitrage pays **25.05 bps** on top of the base fee (the overview's worked example: ~25 bps) and a retail buy that moves the price 1 bp pays only the base fee.

## Repository layout

```
src/PawtomHook.sol                 the hook
src/libraries/PawtomMath.sol       erf, intK, awayInt (pure, 1e18 fixed point)
model/pawtom_model.py              Python reference model and parity vectors
test/PawtomMath.t.sol              reference vectors, erf and integral properties
test/PawtomHook.t.sol              integration: charge, windows, sigma, quotes, donation, JIT, gas
test/PawtomInvariants.t.sol        split invariance, bounds, toward-mu_c = base fee
test/PawtomParity.t.sol            swap-by-swap parity with the Python model
test/PawtomFork.t.sol              Unichain Sepolia and Unichain mainnet forks
script/00_DeployHook.s.sol         mine the hook address and deploy PawtomHook
script/01_CreatePoolAndAddLiquidity.s.sol
script/02_AddLiquidity.s.sol
script/03_Swap.s.sol
script/testing/01_DeployTestTokens.s.sol   mintable test tokens for testnets
```

## Build and test

Requires [Foundry](https://getfoundry.sh) (CI uses v1.9.0) and Python 3 for the model.

```bash
git clone --recurse-submodules https://github.com/Prakhar-30/Pawtom-Swap.git
cd Pawtom-Swap
forge build
forge test                     # unit, integration, invariant and parity tests
python3 model/pawtom_model.py  # reference vectors and parity sequences
```

Fork tests run only when an RPC URL is set:

```bash
UNICHAIN_SEPOLIA_RPC_URL=https://sepolia.unichain.org \
UNICHAIN_RPC_URL=https://mainnet.unichain.org \
forge test --match-path test/PawtomFork.t.sol -vv
```

CI ([`.github/workflows/test.yml`](.github/workflows/test.yml)) runs on every push and pull request: `forge fmt --check`, `forge build --sizes`, `forge test` with 1000 fuzz runs, and the Python model's reference vectors.

## Deploy to Unichain Sepolia

The scripts use the canonical Uniswap v4 contracts on the target chain and the standard CREATE2 deployer.

1. **Get a funded wallet.** Get Sepolia ETH on Unichain Sepolia from a faucet, then import the key into an encrypted Foundry keystore rather than passing it on the command line:

   ```bash
   cast wallet import pawtom-deployer --interactive
   export RPC=https://sepolia.unichain.org
   export SENDER=<your address>
   deploy() { forge script "$@" --rpc-url "$RPC" --account pawtom-deployer --sender "$SENDER" --broadcast; }
   ```

   Never use Anvil's well-known test keys on a live network. On Unichain Sepolia the first Anvil account is delegated (EIP-7702) to a sweeper contract that takes any ETH sent to it.

2. **Deploy the hook.** It is owned by the deployer unless `HOOK_OWNER` is set; the owner can only configure pools before they are initialised.

   ```bash
   deploy script/00_DeployHook.s.sol
   export HOOK=<printed PawtomHook address>
   ```

3. **Pick the pair.** Use real tokens, `0x0000000000000000000000000000000000000000` for native ETH, or deploy test tokens:

   ```bash
   deploy script/testing/01_DeployTestTokens.s.sol
   export TOKEN0=<printed TOKEN0> TOKEN1=<printed TOKEN1>
   ```

4. **Create the pool and add liquidity.** Optional: `SQRT_PRICE_X96` (default price 1), `AMOUNT0` / `AMOUNT1` (default 100e18), `RANGE_SPACINGS` (default 750 tick spacings each side).

   ```bash
   deploy script/01_CreatePoolAndAddLiquidity.s.sol
   AMOUNT0=10e18 AMOUNT1=10e18 deploy script/02_AddLiquidity.s.sol
   ```

5. **Swap.** `AMOUNT_IN` (default 1e18) and `ZERO_FOR_ONE` (default true); the script prints the output and any collapse charge.

   ```bash
   AMOUNT_IN=1e18 deploy script/03_Swap.s.sol
   ```

To rehearse first, fork Unichain Sepolia locally and point `RPC` at it (`anvil --fork-url https://sepolia.unichain.org`), funding a fresh account with `cast rpc anvil_setBalance`.

## Security notes and limitations

- **Routing.** Hooks that return a swap delta (`afterSwapReturnDelta`) need the Uniswap routing allowlist to receive routed flow. The hook is non-upgradeable, needs no hookData, and the Quoter equals settlement, as the allowlist requires.
- **Owner.** The owner can set a pool's parameters only before the pool is initialised; it has no power over live pools or funds.
- **Cross-window splitting.** An arbitrageur can still spread a move over several windows; each window's dead zone is free. Competition between arbitrageurs limits this, and the window length bounds it.
- **Volatility manipulation.** Wash trading to move σ pays fees and charges, and σ is clamped to `[sigmaMin, sigmaMax]`.
- **Model results.** The overview's backtest is a model on real prices: no gas, idealised arbitrage, a non-strategic rival pool. The next validation step is replaying real Uniswap ETH/USDC swaps with real ordering.
- **Not audited.**

## Sources

- Baaquie, *Quantum Finance*; Zhang & Huang; Pedram; Orrell, *Quantum Economics and Finance*; Ahn et al. (2017); Gao & Chen (2017); Piotrowski & Sładkowski; Sarkissian (quantum price operator)
- Milionis, Moallemi & Roughgarden, [*Automated Market Making and Arbitrage Profits in the Presence of Fees*](https://arxiv.org/abs/2305.14604)
- Milionis et al., LVR; Campbell, Bergault, Milionis & Nutz (2025); Alexander & Fritz (2024)
- [Uniswap v4 hook template](https://github.com/uniswapfoundation/v4-template)
