-- Pawtom's chain index: every swap, re-measure, liquidity change and position the hook's pool sees, plus wallet
-- profiles and the app's own key events. The chain stays the source of truth; this is a read-optimised copy that the
-- indexer (service role) writes and the app reads, so history loads from Postgres instead of RPC log scans.
--
-- Access model
--   * Chain data (pools, swaps, remeasures, liquidity_events, positions, wallets) is public on chain already, so anon
--     and authenticated may read it. Nobody but the service role may write it (no write policies, no write grants).
--   * profiles and app_events belong to the signed-in wallet. Sign-in is Sign in with Ethereum (Supabase Auth web3);
--     the wallet address is taken from the server-side identity, never from user-editable metadata.
--   * Indexer bookkeeping lives in the private `pawtom_indexer` schema, which the Data API does not expose.
--
-- Conventions (Supabase Postgres best practices): bigint/identity keys, timestamptz, numeric(78,0) for uint256/int256
-- amounts (exact, no float), lowercase 0x-hex text for addresses and hashes, an index on every foreign key and RLS
-- column, `(select auth.uid())` in policies so it is evaluated once per query.

-- Everything lives in Pawtom's own schemas (pawtom, pawtom_indexer, pawtom_private), never in public, so it cannot
-- collide with other apps in a shared Supabase project. Only `pawtom` is exposed through the Data API (add it under
-- Settings, Data API, Exposed schemas); the other two are private.
create schema pawtom;
revoke all on schema pawtom from public;
grant usage on schema pawtom to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------- domains

create domain pawtom.evm_address as text check (value ~ '^0x[0-9a-f]{40}$');
create domain pawtom.tx_hash as text check (value ~ '^0x[0-9a-f]{64}$');
create domain pawtom.bytes32 as text check (value ~ '^0x[0-9a-f]{64}$');
create domain pawtom.uint256 as numeric(78, 0) check (value >= 0);
create domain pawtom.int256 as numeric(78, 0);

-- ------------------------------------------------------------------------------------------------------- chain data

create table pawtom.pools (
  chain_id bigint not null,
  pool_id pawtom.bytes32 not null,
  hook pawtom.evm_address not null,
  token0 pawtom.evm_address not null,
  token1 pawtom.evm_address not null,
  fee integer not null check (fee >= 0),
  tick_spacing integer not null check (tick_spacing > 0),
  created_block bigint not null,
  primary key (chain_id, pool_id)
);

-- One row per PoolManager Swap log on a Pawtom pool, with what the hook donated to LPs in the same transaction.
-- (chain_id, tx_hash, log_index) is the log's identity on chain, so re-ingesting a block is a no-op (idempotent).
create table pawtom.swaps (
  chain_id bigint not null,
  tx_hash pawtom.tx_hash not null,
  log_index integer not null check (log_index >= 0),
  pool_id pawtom.bytes32 not null,
  block_number bigint not null,
  block_time timestamptz not null,
  tx_from pawtom.evm_address not null,          -- the wallet that sent the transaction (the Swap log's sender is the router)
  amount0 pawtom.int256 not null,               -- pool-side deltas, as emitted
  amount1 pawtom.int256 not null,
  sqrt_price_x96 pawtom.uint256 not null,
  tick integer not null,
  log_price double precision not null,          -- u = ln(price), for charts only; amounts above are exact
  charge0 pawtom.uint256 not null default 0,    -- donated to in-range LPs by the hook in this transaction
  charge1 pawtom.uint256 not null default 0,
  charge_usdc numeric(38, 18) not null default 0,
  volume_usdc numeric(38, 18) not null default 0,
  direction text not null default 'unknown' check (direction in ('away', 'toward', 'unknown')),
  indexed_at timestamptz not null default now(),
  primary key (chain_id, tx_hash, log_index),
  foreign key (chain_id, pool_id) references pawtom.pools (chain_id, pool_id)
);
-- Newest-first feeds with keyset pagination: (block_number, log_index) is a stable, unique cursor.
create index swaps_pool_recent_idx on pawtom.swaps (chain_id, pool_id, block_number desc, log_index desc);
create index swaps_from_recent_idx on pawtom.swaps (tx_from, block_number desc, log_index desc);
create index swaps_time_idx on pawtom.swaps (block_time desc);
-- "Largest charges": only charged swaps, ordered by charge.
create index swaps_charged_idx on pawtom.swaps (chain_id, pool_id, charge_usdc desc) where charge_usdc > 0;

-- The hook's re-measure (collapse) events: the new reference price, volatility and window.
create table pawtom.remeasures (
  chain_id bigint not null,
  tx_hash pawtom.tx_hash not null,
  log_index integer not null check (log_index >= 0),
  pool_id pawtom.bytes32 not null,
  block_number bigint not null,
  block_time timestamptz not null,
  mu double precision not null,
  sigma double precision not null check (sigma >= 0),
  interval_s integer not null check (interval_s > 0),
  indexed_at timestamptz not null default now(),
  primary key (chain_id, tx_hash, log_index),
  foreign key (chain_id, pool_id) references pawtom.pools (chain_id, pool_id)
);
create index remeasures_pool_recent_idx on pawtom.remeasures (chain_id, pool_id, block_number desc, log_index desc);

-- PoolManager ModifyLiquidity logs for Pawtom pools (adds and removes).
create table pawtom.liquidity_events (
  chain_id bigint not null,
  tx_hash pawtom.tx_hash not null,
  log_index integer not null check (log_index >= 0),
  pool_id pawtom.bytes32 not null,
  block_number bigint not null,
  block_time timestamptz not null,
  tx_from pawtom.evm_address not null,
  token_id bigint,                              -- the PositionManager NFT, when the change came through it
  tick_lower integer not null,
  tick_upper integer not null check (tick_upper > tick_lower),
  liquidity_delta pawtom.int256 not null,
  indexed_at timestamptz not null default now(),
  primary key (chain_id, tx_hash, log_index),
  foreign key (chain_id, pool_id) references pawtom.pools (chain_id, pool_id)
);
create index liquidity_events_pool_recent_idx on pawtom.liquidity_events (chain_id, pool_id, block_number desc, log_index desc);
create index liquidity_events_token_idx on pawtom.liquidity_events (chain_id, token_id) where token_id is not null;

-- Current state of each PositionManager position in a Pawtom pool, folded from liquidity events and NFT transfers.
create table pawtom.positions (
  chain_id bigint not null,
  token_id bigint not null check (token_id >= 0),
  pool_id pawtom.bytes32 not null,
  owner pawtom.evm_address not null,
  tick_lower integer not null,
  tick_upper integer not null check (tick_upper > tick_lower),
  liquidity pawtom.uint256 not null,
  updated_block bigint not null,
  updated_at timestamptz not null default now(),
  primary key (chain_id, token_id),
  foreign key (chain_id, pool_id) references pawtom.pools (chain_id, pool_id)
);
create index positions_owner_idx on pawtom.positions (owner, chain_id) where liquidity > 0;
create index positions_pool_idx on pawtom.positions (chain_id, pool_id);

-- Every wallet the app has seen, on chain or signed in: its avatar traits (the cat is drawn from the address, so the
-- traits are stored, not an image), its ENS name when one resolves, and when it was first and last active.
create table pawtom.wallets (
  address pawtom.evm_address primary key,
  avatar jsonb not null default '{}'::jsonb check (jsonb_typeof(avatar) = 'object'),
  ens_name text check (ens_name is null or (length(ens_name) <= 255 and ens_name ~ '^[^<>"''`\s]+$')),
  ens_checked_at timestamptz,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

-- -------------------------------------------------------------------------------------- per-user (signed-in) data

-- One row per signed-in user, linking the Supabase user to their wallet. Created by trigger from the server-side
-- web3 identity; users cannot set or change their own address.
create table pawtom.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  wallet_address pawtom.evm_address not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The app's own key events: a transaction submitted, confirmed, failed or cancelled in the wallet, a simulation, a
-- faucet claim. Append-only, written by the signed-in user for themselves. These are what the UI saw; the chain
-- tables above stay authoritative for what actually happened.
create table pawtom.app_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  wallet_address pawtom.evm_address not null,   -- filled from profiles by trigger, never from the client
  kind text not null check (kind in (
    'tx_submitted', 'tx_confirmed', 'tx_failed', 'tx_rejected', 'swap_simulated', 'faucet_claimed', 'wallet_connected'
  )),
  tx_hash pawtom.tx_hash,
  client_event_id uuid not null,                -- generated by the client; makes retries idempotent
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 4096),
  created_at timestamptz not null default now(),
  unique (user_id, client_event_id)
);
create index app_events_user_recent_idx on pawtom.app_events (user_id, created_at desc);
create index app_events_tx_idx on pawtom.app_events (tx_hash) where tx_hash is not null;

-- ------------------------------------------------------------------------------------------- indexer bookkeeping

create schema pawtom_indexer;
revoke all on schema pawtom_indexer from public;

-- Where each log stream got to, and the hash of that block so a reorg is noticed on the next run.
create table pawtom_indexer.cursors (
  stream text primary key,                      -- e.g. 'unichain-sepolia:poolmanager'
  last_block bigint not null check (last_block >= 0),
  last_block_hash pawtom.bytes32 not null,
  updated_at timestamptz not null default now()
);

-- Recent block hashes, to find the fork point after a reorg; the indexer prunes old rows.
create table pawtom_indexer.blocks (
  chain_id bigint not null,
  number bigint not null,
  hash pawtom.bytes32 not null,
  parent_hash pawtom.bytes32 not null,
  time timestamptz not null,
  primary key (chain_id, number)
);

-- Logs that failed to decode or write after retries. Workers claim rows with `for update skip locked`.
create table pawtom_indexer.dead_letters (
  id bigint generated always as identity primary key,
  stream text not null,
  payload jsonb not null,
  error text not null,
  attempts integer not null default 1 check (attempts > 0),
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index dead_letters_due_idx on pawtom_indexer.dead_letters (next_attempt_at) where resolved_at is null;

-- ------------------------------------------------------------------------------------------------------ triggers

create or replace function pawtom.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch before update on pawtom.profiles
  for each row execute function pawtom.touch_updated_at();

-- Fill app_events.wallet_address from the user's own profile, so a client cannot attribute an event to another
-- wallet, and cap how fast one user can write. Runs as definer to read profiles and count events, but only ever
-- touches the rows of the user who is inserting.
create schema pawtom_private;
revoke all on schema pawtom_private from public;

create or replace function pawtom_private.app_events_set_wallet()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  w text;
begin
  select p.wallet_address into w from pawtom.profiles p where p.user_id = new.user_id;
  if w is null then
    raise exception 'no profile for user %', new.user_id using errcode = '42501';
  end if;
  -- Rate limit: at most 60 events per user per minute (served by app_events_user_recent_idx). Wallet sign-in itself is
  -- rate limited per IP by Supabase Auth (auth.rate_limit.web3).
  if (select count(*) from pawtom.app_events e where e.user_id = new.user_id and e.created_at > now() - interval '1 minute') >= 60 then
    raise exception 'rate limit: too many events, try again in a minute' using errcode = '54000';
  end if;
  new.wallet_address := w;
  new.created_at := now();
  return new;
end;
$$;
revoke execute on function pawtom_private.app_events_set_wallet() from public;

create trigger app_events_set_wallet before insert on pawtom.app_events
  for each row execute function pawtom_private.app_events_set_wallet();

-- When Supabase Auth records a web3 (Sign in with Ethereum) identity, create the user's profile and wallet rows from
-- it. The address comes from the identity Auth verified, never from user metadata.
create or replace function pawtom_private.on_web3_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  addr text := lower(substring(new.provider_id from '0x[0-9a-fA-F]{40}'));
begin
  if new.provider not like 'web3%' or addr is null then
    return new;
  end if;
  insert into pawtom.wallets (address) values (addr)
    on conflict (address) do update set last_seen = now();
  insert into pawtom.profiles (user_id, wallet_address) values (new.user_id, addr)
    on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke execute on function pawtom_private.on_web3_identity() from public;

create trigger pawtom_on_web3_identity after insert on auth.identities
  for each row execute function pawtom_private.on_web3_identity();

-- ------------------------------------------------------------------------------------------- read helpers (RPC)

-- Headline totals for a pool since a time (Analytics' tiles), computed in the database in one query instead of the
-- client folding every swap. security invoker: it reads only what the caller may read.
create or replace function pawtom.pool_totals(p_chain_id bigint, p_pool_id text, p_since timestamptz default '-infinity')
returns table (swaps bigint, charged bigint, charge_usdc numeric, volume_usdc numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*), count(*) filter (where s.charge_usdc > 0), coalesce(sum(s.charge_usdc), 0), coalesce(sum(s.volume_usdc), 0)
  from pawtom.swaps s
  where s.chain_id = p_chain_id and s.pool_id = p_pool_id and s.block_time >= p_since;
$$;

-- ---------------------------------------------------------------------------------------------- access control

alter table pawtom.pools enable row level security;
alter table pawtom.swaps enable row level security;
alter table pawtom.remeasures enable row level security;
alter table pawtom.liquidity_events enable row level security;
alter table pawtom.positions enable row level security;
alter table pawtom.wallets enable row level security;
alter table pawtom.profiles enable row level security;
alter table pawtom.app_events enable row level security;
alter table pawtom_indexer.cursors enable row level security;
alter table pawtom_indexer.blocks enable row level security;
alter table pawtom_indexer.dead_letters enable row level security;

-- Least privilege: start from nothing, then grant exactly what each role needs.
revoke all on all tables in schema pawtom from anon, authenticated;
revoke all on all tables in schema pawtom_indexer from anon, authenticated;

-- Chain data: read-only for everyone. No write policies exist, so only the service role (indexer) can write.
grant select on pawtom.pools, pawtom.swaps, pawtom.remeasures, pawtom.liquidity_events, pawtom.positions, pawtom.wallets
  to anon, authenticated;
create policy "chain data is public" on pawtom.pools for select to anon, authenticated using (true);
create policy "chain data is public" on pawtom.swaps for select to anon, authenticated using (true);
create policy "chain data is public" on pawtom.remeasures for select to anon, authenticated using (true);
create policy "chain data is public" on pawtom.liquidity_events for select to anon, authenticated using (true);
create policy "chain data is public" on pawtom.positions for select to anon, authenticated using (true);
create policy "chain data is public" on pawtom.wallets for select to anon, authenticated using (true);

-- Profiles: a user sees only their own. No insert, update or delete grants: the trigger above owns them.
grant select on pawtom.profiles to authenticated;
create policy "own profile" on pawtom.profiles for select to authenticated
  using ((select auth.uid()) = user_id);

-- App events: a user appends their own and reads their own. No update or delete (append-only).
grant select, insert on pawtom.app_events to authenticated;
create policy "own events: read" on pawtom.app_events for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "own events: append" on pawtom.app_events for insert to authenticated
  with check ((select auth.uid()) = user_id);

grant execute on function pawtom.pool_totals(bigint, text, timestamptz) to anon, authenticated;
-- Trigger functions are never called directly.
revoke execute on function pawtom.touch_updated_at() from public, anon, authenticated;

-- The indexer runs as the service role. Our schemas get none of Supabase's default grants, so give it exactly this:
-- it writes chain data and its own bookkeeping.
grant select, insert, update, delete on all tables in schema pawtom to service_role;
grant execute on function pawtom.pool_totals(bigint, text, timestamptz) to service_role;
grant usage on schema pawtom_indexer to service_role;
grant select, insert, update, delete on all tables in schema pawtom_indexer to service_role;
