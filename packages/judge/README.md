# pawtom-judge

Judge a swap-fee mechanism on **real** swap flow: **does the charge land on informed swaps and spare the rest?**

For every real swap of a Uniswap v4 pool, the judge computes its markout: the swapper's gain against Binance's one-second price 0, 10 or 60 seconds later. Positive means the LPs lost it to an informed trade; negative means the trade was uninformed. It then re-prices the same flow under each mechanism and reports:

- **informed ÷ uninformed**: charge per dollar on informed flow over the charge per dollar on uninformed flow. Above 1 means the charge falls on the right side. Each comes with a 90% interval from resampling whole hours.
- **AUC**: how well the charge rate separates informed from uninformed dollars (0.5 = blind), independent of the charge's size.
- **recovered**: the share of informed profit moved to LPs.
- **priced out**: the share of informed volume the charge would stop. Those arbitrages keep prices fresh.
- **the charge on swaps under $1k**: the closest proxy for retail.

This is the engine behind Pawtom's results ([`model/PREREGISTRATION.md`](../../model/PREREGISTRATION.md)). It runs as the same code, copied in from `model/`.

```bash
pip install ./packages/judge          # no dependencies beyond Python 3.10+
pawtom-judge datasets
pawtom-judge fetch unichain-ethusdc-nov19
pawtom-judge score unichain-ethusdc-nov19 --save
pawtom-judge export                   # results/benchmark.json, served by the MCP server and the REST API
```

Inside this repository it works in `model/` and reads the data already there. Elsewhere it uses `~/.pawtom-judge`, or `--home DIR`, or `$PAWTOM_JUDGE_HOME`.

## Your pool

Describe chains, pools and datasets in a JSON file and pass it with `--pools` ([example](examples/pools.json)):

```json
{
  "pools": {
    "unichain-ethusdc-1bp": { "chain": "unichain", "pool_id": "0x9bdd...96bd", "dec": [18, 6], "base": 0, "eth": 0,
                              "symbol": "ETHUSDC", "fee": 0.0001, "label": "ETH/USDC 1 bp (Unichain)" }
  },
  "datasets": { "unichain-ethusdc-1bp-nov24": { "pool": "unichain-ethusdc-1bp", "days": ["2026-11-24", "2026-11-24"] } }
}
```

```bash
pawtom-judge --pools pools.json fetch unichain-ethusdc-1bp-nov24
pawtom-judge --pools pools.json score unichain-ethusdc-1bp-nov24
```

The pool fields:
- `dec`: the two tokens' decimals.
- `base`: which side is priced; 0 means token0.
- `eth`: which side is ETH, or `null` for none.
- `symbol`: the Binance one-second reference, for example `ETHUSDC`.
- `quote_usd`: a second reference that converts a non-dollar quote, for example `BTCUSDT`.

A `chains` entry adds an RPC and PoolManager for another chain.

## Your mechanism

A Python file with `make(ds, swaps, sigma0)` that returns `rate_fn(swap) -> charge as a fraction of the output`, called once per swap in order ([example](examples/flat_fee.py)):

```bash
pawtom-judge score unichain-ethusdc-nov19 --mechanism my_fee.py
```

## A live dynamic-fee hook

`--fee-field` judges the LP fee each swap actually paid, read from the `Swap` event. This is how Uniswap's VolatilePair was judged on its own Ethereum pool:

```bash
pawtom-judge score ethereum-volatilepair-nov25 --fee-field
```

## Judge honestly

- **Fix your pass criteria before you fetch new data**, and write them down. `model/PREREGISTRATION.md` is a template.
- **Check the pool is a market** (about $1M a week, not one bot). Two pools that looked fine were one address's dust trades.
- **Don't validate parameters on the data you chose them on.**
- **Remember re-pricing holds the flow fixed.** A real charge also moves flow to other pools; `model/competition_sim.py` addresses that question.

## Limits

- **Reference prices:** they come from Binance's public one-second files. A pair Binance does not list cannot be judged this way.
- **RPC history:** public RPCs limit history. The Ethereum node used here serves logs for only about 33 hours, so a long span needs an archive RPC (set the chain's `rpc`).

## Develop

After changing the engine in `model/`, run `python3 packages/judge/scripts/sync_engine.py`.
