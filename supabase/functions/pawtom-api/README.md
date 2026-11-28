# Pawtom read API

A read-only Supabase Edge Function over the [SDK](../../../packages/sdk) and the indexer. The routes are described by `GET /v1/openapi.json` ([openapi.json](openapi.json)).

```
https://hgyrwfwdixdjgywudodl.supabase.co/functions/v1/pawtom-api/v1/...
apikey: <the project's publishable key>
```

| Route | Returns |
|---|---|
| `GET /v1/health` | Indexer streams, how far each is behind the chain head |
| `GET /v1/pools` | Pawtom pools and their keys |
| `GET /v1/pools/:pool` | Live state: price, the measured move a swap faces, charge settings, exact momentum rates |
| `GET /v1/pools/:pool/quote?tokenIn=USDC&amount=1000&priorityFeeGwei=0.8` | Exact quote at that priority fee, with the LP fee / momentum / priority breakdown and the limit to send |
| `GET /v1/pools/:pool/swaps?limit=50&beforeBlock=` | Indexed swaps with their charges, paged by block |
| `GET /v1/pools/:pool/analytics?hours=24` | Volume, charges, charged count, with/against split |
| `GET /v1/tx/:hash` | What each Pawtom swap in a transaction paid, and why |
| `GET /v1/positions/:tokenId` | An LP position |
| `GET /v1/benchmark?dataset=` | The real-flow benchmark (`pooled`, a dataset, or all) |

Notes:
- **Parameters:** `:pool` is a pool id, a pool name or `default`.
- **Number format:** big numbers are decimal strings, and live reads carry `asOfBlock`.
- **Read-only:** there are no writes and nothing is signed.
- **Rate limiting:** a per-instance limit of 120 requests a minute per IP is applied. Put a shared limiter (for example Upstash) in front for a hard limit.

**Auth.** The function uses `@supabase/server` with `auth: 'publishable'`, so `verify_jwt` is off in `supabase/config.toml`. It reads the `pawtom` schema through the publishable key, which row-level security limits to public chain data.

**Build and deploy.** The SDK is bundled into `_sdk.js` (`cd packages/sdk && npm run bundle:edge`), with viem mapped to npm in `deno.json`. `benchmark.json` is copied from `model/results/benchmark.json`. Deploy with:

```bash
supabase functions deploy pawtom-api --use-api
```

**Smoke test.** Run `PAWTOM_API_KEY=<publishable key> node supabase/functions/pawtom-api/smoke.mjs`.
