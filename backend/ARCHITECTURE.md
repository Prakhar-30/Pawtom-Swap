# Pawtom backend: a Supabase index of the chain

The app reads history from Supabase instead of scanning logs over RPC. The chain stays the source of truth. Supabase
holds a read-optimised copy that one indexer writes and everyone reads, plus the signed-in wallet's own data.

Status: **designed, schema written and tested; not yet deployed.** The schema migration and its 19 behaviour checks
are in this repo ([`supabase/migrations`](../supabase/migrations), [`backend/tests`](tests)). The indexer, the
frontend switch-over and the cron and Realtime wiring are the next pieces (see [Rollout](#rollout)).

## Where it lives

The project is a Supabase project shared with other hackathon apps, so nothing of Pawtom's goes in `public`:
- `pawtom`: chain data, profiles and events. It is the only schema exposed through the Data API (Settings, Data API,
  Exposed schemas), and the client reads it with `supabase.schema('pawtom')`.
- `pawtom_indexer`: indexer bookkeeping. Private.
- `pawtom_private`: the security definer trigger functions. Private.

The sign-in trigger is named `pawtom_on_web3_identity`, so it cannot collide with another app's trigger on the shared
`auth` tables. The migration has been tested beside another app's `public.profiles` and `public.wallets`.

## What gets stored

| Data | Table | Written by | Read by |
|---|---|---|---|
| Every swap through a Pawtom pool, with what it paid to LPs | `swaps` | indexer | everyone |
| Every re-measure (reference price μ, σ, window) | `remeasures` | indexer | everyone |
| Every liquidity add and remove | `liquidity_events` | indexer | everyone |
| Each position's current owner, range and liquidity | `positions` | indexer | everyone |
| Every wallet seen: avatar traits, ENS name, first and last activity | `wallets` | indexer, sign-in trigger | everyone |
| The signed-in user's wallet link | `profiles` | sign-in trigger only | that user |
| Key events the app saw: tx submitted, confirmed, failed, cancelled, simulated, faucet | `app_events` | that user (append-only) | that user |
| Indexer progress, recent block hashes, failed logs | `pawtom_indexer.*` (private) | indexer | indexer |

The cat avatar is drawn from the address, so the **traits** are stored, not an image. A custom avatar later would go
in a Storage bucket with an owner-only policy.

What happened on chain lives only in the chain tables. `app_events` records what the UI saw, which is useful for
support and funnels, but it is never authoritative.

## How it fits together

```mermaid
flowchart LR
    subgraph Chain["Unichain Sepolia"]
        PM["PoolManager + Pawtom hook<br/>Swap, ModifyLiquidity, Donate,<br/>re-measure events"]
    end
    subgraph Supabase
        CRON["pg_cron<br/>every minute"] -->|pg_net| IDX["Edge Function: indexer<br/>service role"]
        IDX -->|"getLogs in 1,000-block chunks<br/>upsert on (chain, tx, log)"| DB[("Postgres<br/>RLS on every table")]
        DB -->|"broadcast on insert"| RT["Realtime<br/>WebSockets"]
        AUTH["Auth: Sign in with Ethereum<br/>EIP-4361"] -->|"identity trigger"| DB
    end
    PM -.->|RPC| IDX
    APP["Pawtom app<br/>Vercel, CDN"] -->|"reads: Data API,<br/>publishable key"| DB
    APP -->|"live tape"| RT
    APP -->|"sign in"| AUTH
    APP -.->|"fallback when the index is stale<br/>(circuit breaker)"| PM
```

**Write path (indexer).** pg_cron calls the `indexer` Edge Function every minute. It reads `pawtom_indexer.cursors`, fetches
logs from the last block to the head minus a 2-block safety lag, in 1,000-block chunks (the public RPC's limit), and
decodes and upserts them in one transaction per chunk. Then it advances the cursor and records the block hash. At
Unichain's 1 s blocks that is about 60 blocks a run, well inside one chunk.
- **Idempotency.** Each log's primary key is `(chain_id, tx_hash, log_index)`, so a retried or overlapping run
  inserts nothing twice (`on conflict do nothing`).
- **Reorgs.** If the stored hash of the cursor block no longer matches the chain, walk back through
  `pawtom_indexer.blocks` to the fork point. Then delete rows above it and re-ingest, all in one transaction.
- **Failures.** A log that fails to decode goes to `pawtom_indexer.dead_letters` with the error. A worker retries it with
  exponential backoff (`next_attempt_at`), claiming rows with `for update skip locked`. Each RPC call has a timeout
  and up to 3 retries with jittered exponential backoff.
- **Exactly one writer.** A run takes `pg_try_advisory_lock` on the stream and exits if another run holds it. That
  is leader election without a coordinator.
- **Backfill.** The same code runs once from each contract's deploy block, using Blockscout for transaction senders
  and timestamps where that is cheaper than RPC.

**Read path (app).** supabase-js with the publishable key. Feeds use keyset pagination on
`(block_number, log_index)`, never `offset`. Totals come from `pool_totals()`, which runs in the database. TanStack
Query keeps results for 30 to 60 s on the client.
- **Live updates.** Recent swaps and the price arrive over Realtime Broadcast, pushed from an insert trigger, instead
  of polling.
- **Fallback.** If a query fails, or the newest indexed block is more than 30 s behind the chain head, the app falls
  back to its current RPC and Blockscout readers. That code already exists. It retries Supabase after a cool-down,
  which is the circuit breaker.
- **What stays on RPC.** Live pool state (price, μ, window) is one cheap contract read. Supabase is for history.

**Auth.** Supabase Auth's [Sign in with Web3](https://supabase.com/docs/guides/auth/auth-web3) (EIP-4361), checked
against the current docs.
- **Verification.** Supabase verifies the signature, nonce, domain, URI and a 10-minute timestamp window.
- **Identity.** A trigger on `auth.identities` creates the profile from the verified wallet address. It never uses
  `user_metadata`, which users can edit.
- **No passwords.** Email and SMS sign-in are off ([`supabase/config.toml`](../supabase/config.toml)). There are no
  passwords to hash, store or leak.

## Security

| Concern | What protects it |
|---|---|
| Secret keys | Only the service role key can write chain data. It lives in Supabase's Edge Function secrets, never in the frontend, git or Vercel. The frontend gets the publishable key (safe in browsers) and the WalletConnect project ID (public by design; restrict its allowed domains in the Reown dashboard). |
| Who can read and write what | RLS on every table, `revoke all` then explicit grants. Chain data is read-only for `anon` and `authenticated`. Profiles and events are own-row only, with `(select auth.uid()) = user_id` on both `USING` and `WITH CHECK`. Events are append-only. Tested: [`backend/tests`](tests). |
| Admin access | There are no admin routes. Indexer bookkeeping is in a schema the Data API does not expose. `security definer` functions sit in a private schema, run with `search_path = ''`, and have `execute` revoked from public. |
| Spoofing a wallet | The event's wallet is set by trigger from the user's profile. The profile comes from the verified identity, and users cannot change it. Tested. |
| Rate limiting | Wallet sign-in: 30 per IP per 5 minutes (Supabase Auth). Events: 60 per user per minute (database trigger, tested). Chain data is read-only and rides Supabase's gateway limits. Aggregates run in the database, so clients cannot fan out N+1 reads. |
| SQL injection | No string-built SQL. PostgREST and supabase-js parameterise every query, and functions use typed arguments. |
| XSS | React escapes output. Stored strings are constrained: addresses and hashes are hex-only domains, ENS names reject markup, event kinds are a fixed list. The site's CSP allows scripts only from itself. |
| Input size | Event payloads are capped at 4 KB, and kinds come from a fixed list. |
| CSRF | Auth uses bearer tokens in headers, not cookies, so there is no ambient credential to forge a request with. |
| SSRF | The indexer calls only fixed RPC and Blockscout hosts from configuration, never a URL from user input. |
| CORS | Edge Functions answer only `https://pawtom-swap.vercel.app` and the local dev origin. |
| Headers and TLS | CSP, HSTS (two years, preload), nosniff, frame-ancestors none, a referrer policy and a permissions policy on every page ([`frontend/vercel.json`](../frontend/vercel.json)). TLS end to end. Supabase encrypts at rest. |
| Dependencies | Lockfiles are committed. `npm audit` shows one advisory (zod, through wallet SDKs), and zod is not in the shipped bundle. |
| Secrets in git | Every commit on every branch was searched for private keys, tokens and the live deployer key: none found. `.env` files are ignored. |

## Every item on the list

**Use now** means the design does this. **Platform** means Supabase or Vercel already provides it. **Not yet**
means it isn't needed at this scale, with the signal that would change that.

| # | Topic | Decision |
|---|---|---|
| 1 | Rate limiting | Use now: Auth limits per IP, events per user in the database. |
| 2 | Caching | Use now: TanStack Query on the client, totals computed in the database, immutable assets on the CDN. |
| 3 | Load balancing | Platform: Supabase and Vercel run behind managed load balancers. |
| 4 | Reverse proxies | Platform: Supabase's API gateway, Vercel's edge. |
| 5 | API gateways | Platform: Supabase's gateway in front of PostgREST, Auth, Realtime and Functions. |
| 6 | CI/CD | Use now: GitHub Actions already builds and tests contracts. Add `backend/tests/run.sh` and `supabase db push` to CI on merge to `main`. |
| 7 | Docker | Not yet: nothing self-hosted. The Supabase CLI uses Docker only for a local stack. |
| 8 | Kubernetes | Not yet: no long-running services to orchestrate. Revisit only if the indexer becomes a fleet. |
| 9 | Service discovery | Not yet: three fixed managed endpoints (Supabase, RPC, Blockscout) from configuration. |
| 10 | Circuit breakers | Use now: the app falls back to RPC when Supabase errors or is stale, then retries after a cool-down. |
| 11 | Timeouts | Use now: a timeout on every RPC call in the indexer and a statement timeout on the API roles. |
| 12 | Retries | Use now: RPC calls (3x), dead-letter rows, client queries (TanStack Query). |
| 13 | Exponential backoff | Use now: jittered backoff on RPC retries and on dead-letter `next_attempt_at`. |
| 14 | Idempotency | Use now: log identity is the primary key; events carry a client UUID with a unique constraint. Tested. |
| 15 | Message queues | Use now: `pawtom_indexer.dead_letters` as a `skip locked` work queue. Supabase Queues (pgmq) if work grows. |
| 16 | Pub/Sub | Use now: Realtime Broadcast channels per pool. |
| 17 | Event-driven architecture | Use now: chain logs are the events; insert triggers fan out to Realtime. |
| 18 | Distributed transactions | Not needed: one database, so every write is one local transaction. |
| 19 | Saga pattern | Not needed: no multi-service writes to compensate. |
| 20 | Dead letter queues | Use now: `pawtom_indexer.dead_letters`. |
| 21 | Cron jobs | Use now: pg_cron runs the indexer every minute, plus a nightly cleanup of old `pawtom_indexer.blocks`. |
| 22 | WebSockets | Use now: Realtime for the live tape and price. |
| 23 | Long polling | Not needed: WebSockets cover it. The fallback is TanStack Query's interval refetch. |
| 24 | Server-Sent Events | Not needed: WebSockets cover live data. |
| 25 | Database indexing | Use now: a keyset index per feed, a partial index for charged swaps, and indexes on every foreign key and RLS column. Query plans checked. |
| 26 | Query optimisation | Use now: keyset pagination, aggregates in SQL, `(select auth.uid())` in policies. |
| 27 | N+1 queries | Use now: one query per view; totals via `pool_totals()`. |
| 28 | Connection pooling | Platform: Supavisor. The indexer uses the transaction-mode pooler. |
| 29 | Read replicas | Not yet: add one when read load or region latency needs it (a Supabase add-on). |
| 30 | Sharding | Not needed: one pool, thousands of rows. Postgres handles billions before this matters. |
| 31 | Partitioning | Not yet: partition `swaps` and `app_events` by month past about 100M rows (Supabase guidance). The keys already allow it. |
| 32 | Replication | Platform: Supabase backups and point-in-time recovery; the chain is the ultimate replica. |
| 33 | Leader election | Use now: `pg_try_advisory_lock` per stream, so exactly one indexer runs. |
| 34 | CAP theorem | Chosen: reads favour availability. The index is a cache that may lag the chain by seconds, and the app shows its age. |
| 35 | Eventual consistency | Accepted and surfaced: the indexer catches up within a minute, Realtime pushes new rows, and the app falls back when stale. |
| 36 | Optimistic locking | Not needed now: nothing user-editable is shared. Add a `version` column if profiles become editable. |
| 37 | Pessimistic locking | Use now: `for update skip locked` on dead letters. |
| 38 | Distributed locks | Use now: Postgres advisory locks (same as 33). |
| 39 | Race conditions | Use now: atomic upserts, unique constraints, and one writer per stream. |
| 40 | Deadlocks | Use now: short transactions, one chunk each, writing tables in a fixed order. |
| 41 | Memory leaks | Use now: Edge Functions are short-lived per run. In the app, subscriptions and observers are cleaned up on unmount. |
| 42 | Garbage collection | Platform: Deno and V8; Postgres autovacuum. |
| 43 | Thread safety | Platform: Postgres MVCC; JavaScript is single-threaded per isolate. |
| 44 | Backpressure | Use now: the indexer takes at most N chunks per run and resumes from the cursor next minute. |
| 45 | Autoscaling | Platform: Edge Functions and Vercel scale per request; the database tier is resized by hand. |
| 46 | Horizontal scaling | Platform for the stateless parts; read replicas for the database later (29). |
| 47 | Vertical scaling | Platform: change the Supabase compute size. |
| 48 | CDN | Platform: Vercel serves the app and assets. |
| 49 | Edge caching | Use now for static assets (immutable, one year). For data, optional: a cached `/api/stats` route with `s-maxage` if totals get heavy. |
| 50 | Cache invalidation | Use now: hashed asset names; Realtime pushes new rows; queries are invalidated after your own transaction. |
| 51 | Feature flags | Use now: a `VITE_USE_SUPABASE` flag switches reads between Supabase and RPC during rollout. |
| 52 | Blue-green deployment | Platform: every Vercel deploy is immutable and promoted atomically. |
| 53 | Canary releases | Use now: Vercel preview URLs per PR; the feature flag for staged rollout. |
| 54 | Rolling deployments | Platform: Edge Functions and Vercel roll out per request. |
| 55 | Rollbacks | Platform: Vercel instant rollback. Database: forward-fix migrations, plus point-in-time recovery for data. |
| 56 | Health checks | Use now: a `health` Edge Function reports database reachability and indexer lag. |
| 57 | Liveness and readiness probes | Not needed: no containers. The health function covers it. |
| 58 | Monitoring | Platform: Supabase reports and advisors. Use now: an indexer-lag metric. |
| 59 | Logging | Platform: Supabase Logs Explorer for Postgres, Auth, Functions and the gateway. Use now: structured JSON logs from the indexer. |
| 60 | Distributed tracing | Not yet: one hop (app to database). Add OpenTelemetry if services multiply. |
| 61 | Metrics | Use now: indexer lag, rows per run, dead-letter count, RPC error rate. |
| 62 | Alerts | Use now: alert when indexer lag exceeds 5 minutes or dead letters stay unresolved for an hour. |
| 63 | SLOs | Proposed: 99.5% of history reads under 300 ms; index no more than 60 s behind for 99% of minutes. |
| 64 | SLIs | Read latency (p95), indexer lag, error rate. |
| 65 | Error budgets | 0.5% of reads and 1% of minutes a month; spend it before shipping risky changes. |
| 66 | Observability | All of 58 to 65. |
| 67 | Secrets management | Use now: Supabase Edge Function secrets and Vault for the service key and RPC key; Vercel environment variables for the publishable key. |
| 68 | IAM | Use now: Postgres roles with least privilege; scoped personal access tokens for CI and the CLI. |
| 69 | OAuth | Not needed: wallet sign-in. Supabase Auth can link OAuth later if wanted. |
| 70 | JWT rotation | Platform: Supabase signing keys can be rotated; refresh-token rotation on; 1-hour access tokens. |
| 71 | TLS | Platform: TLS everywhere; HSTS on the site. |
| 72 | Encryption at rest | Platform: Supabase encrypts at rest. |
| 73 | Encryption in transit | Platform: TLS to Supabase, Vercel and RPC. |
| 74 | WAF | Platform: Vercel Firewall; Supabase's gateway. |
| 75 | DDoS protection | Platform: Vercel and Supabase edges. |
| 76 | CORS | Use now: Edge Functions allow only the site's origin. |
| 77 | CSRF | Not applicable: bearer tokens, not cookies. |
| 78 | SQL injection | Use now: parameterised everything (see Security). |
| 79 | XSS | Use now: React escaping, CSP, constrained stored strings. |
| 80 | SSRF | Use now: fixed outbound hosts only. |
| 81 | Database migrations | Use now: timestamped files in `supabase/migrations`, applied with `supabase db push`. |
| 82 | Schema versioning | Use now: the migration history table is the version. |
| 83 | API versioning | Use now: database functions are versioned by name (`pool_totals_v2`) when their shape changes. |
| 83 | Semantic versioning | Use now: tag releases `vMAJOR.MINOR.PATCH`; the hook's deployments are already versioned. |
| 84 | Infrastructure as code | Use now: `supabase/config.toml`, migrations and `vercel.json` are the infrastructure. |
| 85 | Terraform | Not yet: the Supabase Terraform provider can own the project settings if you add environments. |
| 86 | Helm charts | Not needed: no Kubernetes. |
| 87 | Build caching | Platform: Vercel build cache. CI's `foundry-toolchain` caches RPC responses; add `actions/cache` for `out/` and `cache/` if builds get slow. |
| 88 | Dependency hell | Use now: lockfiles, pinned overrides for WalletConnect, patch updates only without a reason. |
| 89 | Production incidents | Runbook: the indexer is stuck (check lag and dead letters, re-run, reset the cursor to the last good block); Supabase is down (the flag falls back to RPC). |
| 90 | On-call | One owner while on testnet; alerts go to them. |
| 91 | Postmortems | A blameless template in `backend/` once the first incident happens. |

## Rollout

1. **Create the Supabase project.** Keys go in the dashboard, never in git. In Auth, turn on Web3 (Ethereum) and set
   the site URL and redirect URLs to the Vercel domain. Then run `supabase db push`.
2. **Write the indexer** (Deno, viem) as the `indexer` Edge Function. Run the backfill from each contract's deploy
   block, then schedule it every minute with pg_cron.
3. **Switch reads to the index.** Done. Pool analytics and the recent-swaps tape (`lib/analytics.ts`), a wallet's
   swap history (`lib/dashboard.ts`) and the liquidity bands (`lib/pool.ts`) read the `pawtom` schema through the
   Data API (`lib/supabase.ts`) whenever `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set.
   `VITE_USE_SUPABASE=false` turns this off without removing the keys. Each reader falls back to its Blockscout path
   when Supabase errors or the indexer has not written for 10 minutes, and for 150 seconds after the visitor's own
   swap or liquidity change, so their transaction shows before the next indexer run. Positions stay on chain reads:
   they are live state, not history.
4. **Realtime: not used for now.** The index changes once a minute, so a 20-second poll of one small query is as
   fresh as a push, with no client library or extra connection. Revisit if the indexer moves below a minute.
5. **Turn on alerts.** Then remove the flag once a week of reads has stayed inside the SLO.

## Testing the schema

```bash
PGHOST=/tmp PGPORT=5432 PGUSER=postgres backend/tests/run.sh
```

This runs the migration against a throwaway Postgres, with a minimal stand-in for Supabase's roles, default grants
and auth schema. Then it runs 19 checks:
- **Idempotent ingest.** Re-sending a log inserts nothing.
- **Exact amounts.** 256-bit values survive unchanged.
- **Input rejection.** Malformed addresses and markup in ENS names are refused.
- **Public chain data.** It's read-only for everyone.
- **Private indexer schema.** The Data API can't see it.
- **Profiles from verified wallets.** They're built only from the verified identity.
- **Own rows only.** Each user reads and writes only their own events, which are append-only, can't be attributed
  to another wallet, and are rate limited.

It also checks that each feed query uses its index.
