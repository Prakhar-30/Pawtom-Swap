# Judging a fee mechanism on real flow

The question: **does the charge land on the trades that take value from LPs, and spare the rest?** Pawtom's judge
(`model/flow_eval.py`, served as `pawtom_benchmark`) answers it the same way for any mechanism.

## Method

1. **Ground truth from outside the pool.** For each real swap, its markout: the swapper's gain against an exchange
   price (Binance one-second close) 0, 10 or 60 s later, net of the pool-exchange basis. Positive = informed (the LPs
   lost it), negative = uninformed.
2. **Re-price the observed flow** under the mechanism: the charge each swap would pay.
3. **Report**, with 90% intervals from resampling whole hours:
   - informed / uninformed charge per dollar (above 1 = the right side);
   - AUC of the charge rate as a score for "informed" (0.5 = blind; independent of the charge's size);
   - informed profit recovered; informed volume priced out (charge above its profit: the arbitrage would not happen
     and the price would go stale); the charge on swaps under $1k (retail).

## Honesty rules

- **Fix the criteria before looking at new data**, and commit them (`model/PREREGISTRATION.md` is the template).
- **Check the pool is a market**: at least ~$1M a week and not one address's flow. Two pools that looked fine were
  one bot's dust (SOL/USDC, WBTC/USDT0); their results mean nothing either way.
- **Separate design data from test data.** Parameters chosen on a span cannot be validated on it.
- **Report failures** next to passes. Pawtom fails on ETH/WBTC (high tips there are uninformed) and VolatilePair
  targeted better than Pawtom on VolatilePair's own Ethereum pool (one day).
- **Remember the static assumption.** Re-pricing holds flow fixed; under competition, a charge also moves flow to
  other pools. `model/competition_sim.py` routes real orders between two pools for that question.

## Current results (10 s markout)

| Data | Mechanism | Informed / uninformed (90%) | Recovered | Priced out | Small swaps |
|---|---|---|---|---|---|
| 3 unseen ETH/USDC weeks, $28M | Pawtom v8 | 1.45 [1.36, 1.56] | 13.3% | 9.2% | 0.97 bps |
| same | Pawtom v7 | 1.24 [1.19, 1.29] | 10.6% | 8.5% | 0.97 bps |
| same | v6 (fixed reference) | 0.66 [0.60, 0.71] | 9.3% | 21.9% | 5.96 bps |
| HYPE/USDC week | Pawtom v8 | 1.61 [1.45, 1.78] | 4.4% | 4.1% | 0.81 bps |
| ETH/WBTC week | Pawtom v8 | **0.93** (fails) | 11.8% | 8.7% | 0.43 bps |
| VolatilePair pool, Ethereum, 1 day | VolatilePair fee | 1.31 [1.07, 1.60] | 29.7% | 44.9% | 5.34 bps |
| same | Pawtom v8 | **0.46** (priority fails on Ethereum) | 9.5% | 8.6% | 1.55 bps |

The ceiling is low: from inside a pool, informed and uninformed flow look alike (AUC ~0.57).
