-- Pawtom v7: the hook measures each block's move (Measured) and reports each charge's momentum and priority parts
-- (Charged). Additive only: v6's rows (remeasures, away/toward directions) stay as they are.

-- One row per measurement: the last active block's net log-price move and the volatility after folding it in.
create table pawtom.measurements (
  chain_id bigint not null,
  tx_hash pawtom.tx_hash not null,
  log_index integer not null check (log_index >= 0),
  pool_id pawtom.bytes32 not null,
  block_number bigint not null,
  block_time timestamptz not null,
  delta double precision not null,              -- log-price move of the measured block (1 bp = 1e-4)
  sigma double precision not null check (sigma >= 0), -- per-second volatility after the update
  indexed_at timestamptz not null default now(),
  primary key (chain_id, tx_hash, log_index),
  foreign key (chain_id, pool_id) references pawtom.pools (chain_id, pool_id)
);
create index measurements_pool_recent_idx on pawtom.measurements (chain_id, pool_id, block_number desc, log_index desc);

alter table pawtom.measurements enable row level security;
revoke all on pawtom.measurements from public, anon, authenticated;
grant select on pawtom.measurements to anon, authenticated;
grant select, insert, update, delete on pawtom.measurements to service_role;
create policy "chain data is public" on pawtom.measurements for select to anon, authenticated using (true);

-- v7 swaps: the charge's two parts in the unspecified currency's raw units, the priority fee the transaction bid
-- per gas (wei), and the direction relative to the measured move ('with' it or 'against' it).
alter table pawtom.swaps
  add column charge_momentum pawtom.uint256 not null default 0,
  add column charge_priority pawtom.uint256 not null default 0,
  add column priority_fee pawtom.uint256;
alter table pawtom.swaps drop constraint swaps_direction_check;
alter table pawtom.swaps add constraint swaps_direction_check
  check (direction in ('away', 'toward', 'with', 'against', 'unknown'));

-- The state a stream needs to carry the measured move across batches.
create or replace function pawtom.indexer_state(p_stream text, p_chain_id bigint, p_pool_id text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'last_block', c.last_block,
    'last_block_hash', c.last_block_hash,
    'last_log_price', (select s.log_price from pawtom.swaps s
                       where s.chain_id = p_chain_id and s.pool_id = p_pool_id
                       order by s.block_number desc, s.log_index desc limit 1),
    'last_mu', (select r.mu from pawtom.remeasures r
                where r.chain_id = p_chain_id and r.pool_id = p_pool_id
                order by r.block_number desc, r.log_index desc limit 1),
    'last_swap_block', (select s.block_number from pawtom.swaps s
                        where s.chain_id = p_chain_id and s.pool_id = p_pool_id
                        order by s.block_number desc, s.log_index desc limit 1),
    'last_measure', (select jsonb_build_object('block_number', m.block_number, 'delta', m.delta)
                     from pawtom.measurements m
                     where m.chain_id = p_chain_id and m.pool_id = p_pool_id
                     order by m.block_number desc, m.log_index desc limit 1)
  )
  from (select 1) one
  left join pawtom_indexer.cursors c on c.stream = p_stream;
$$;

-- Same write path as before, plus measurements and the v7 swap columns (absent keys default as before).
create or replace function pawtom.indexer_ingest(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_stream text := p->>'stream';
  v_chain bigint := (p->>'chain_id')::bigint;
  v_from bigint := (p->>'from_block')::bigint;
  v_to bigint := (p->>'to_block')::bigint;
  v_cur pawtom_indexer.cursors%rowtype;
begin
  if not pg_try_advisory_xact_lock(hashtext('pawtom:' || v_stream)) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;

  select * into v_cur from pawtom_indexer.cursors where stream = v_stream for update;
  if found then
    if v_from <> v_cur.last_block + 1 then
      return jsonb_build_object('ok', false, 'reason', 'gap', 'last_block', v_cur.last_block);
    end if;
    if p->>'parent_hash' is not null and p->>'parent_hash' <> v_cur.last_block_hash then
      return jsonb_build_object('ok', false, 'reason', 'reorg', 'last_block', v_cur.last_block);
    end if;
  elsif v_from <> (p->>'start_block')::bigint then
    return jsonb_build_object('ok', false, 'reason', 'gap', 'last_block', null);
  end if;

  if p ? 'pool' and jsonb_typeof(p->'pool') = 'object' then
    insert into pawtom.pools (chain_id, pool_id, hook, token0, token1, fee, tick_spacing, created_block)
    select v_chain, x.pool_id, x.hook, x.token0, x.token1, x.fee, x.tick_spacing, x.created_block
    from jsonb_to_record(p->'pool') as x(pool_id text, hook text, token0 text, token1 text, fee integer,
                                         tick_spacing integer, created_block bigint)
    on conflict (chain_id, pool_id) do nothing;
  end if;

  insert into pawtom.wallets (address, first_seen, last_seen)
  select x.address, x.seen, x.seen
  from jsonb_to_recordset(coalesce(p->'wallets', '[]')) as x(address text, seen timestamptz)
  on conflict (address) do update set
    last_seen = greatest(pawtom.wallets.last_seen, excluded.last_seen),
    first_seen = least(pawtom.wallets.first_seen, excluded.first_seen);

  insert into pawtom.swaps (chain_id, tx_hash, log_index, pool_id, block_number, block_time, tx_from, amount0, amount1,
                            sqrt_price_x96, tick, log_price, charge0, charge1, charge_usdc, volume_usdc, direction,
                            charge_momentum, charge_priority, priority_fee)
  select v_chain, x.tx_hash, x.log_index, x.pool_id, x.block_number, x.block_time, x.tx_from, x.amount0, x.amount1,
         x.sqrt_price_x96, x.tick, x.log_price, x.charge0, x.charge1, x.charge_usdc, x.volume_usdc, x.direction,
         coalesce(x.charge_momentum, 0), coalesce(x.charge_priority, 0), x.priority_fee
  from jsonb_to_recordset(coalesce(p->'swaps', '[]')) as x(
    tx_hash text, log_index integer, pool_id text, block_number bigint, block_time timestamptz, tx_from text,
    amount0 numeric, amount1 numeric, sqrt_price_x96 numeric, tick integer, log_price double precision,
    charge0 numeric, charge1 numeric, charge_usdc numeric, volume_usdc numeric, direction text,
    charge_momentum numeric, charge_priority numeric, priority_fee numeric)
  on conflict (chain_id, tx_hash, log_index) do nothing;

  insert into pawtom.remeasures (chain_id, tx_hash, log_index, pool_id, block_number, block_time, mu, sigma, interval_s)
  select v_chain, x.tx_hash, x.log_index, x.pool_id, x.block_number, x.block_time, x.mu, x.sigma, x.interval_s
  from jsonb_to_recordset(coalesce(p->'remeasures', '[]')) as x(
    tx_hash text, log_index integer, pool_id text, block_number bigint, block_time timestamptz,
    mu double precision, sigma double precision, interval_s integer)
  on conflict (chain_id, tx_hash, log_index) do nothing;

  insert into pawtom.measurements (chain_id, tx_hash, log_index, pool_id, block_number, block_time, delta, sigma)
  select v_chain, x.tx_hash, x.log_index, x.pool_id, x.block_number, x.block_time, x.delta, x.sigma
  from jsonb_to_recordset(coalesce(p->'measurements', '[]')) as x(
    tx_hash text, log_index integer, pool_id text, block_number bigint, block_time timestamptz,
    delta double precision, sigma double precision)
  on conflict (chain_id, tx_hash, log_index) do nothing;

  insert into pawtom.liquidity_events (chain_id, tx_hash, log_index, pool_id, block_number, block_time, tx_from,
                                       token_id, tick_lower, tick_upper, liquidity_delta)
  select v_chain, x.tx_hash, x.log_index, x.pool_id, x.block_number, x.block_time, x.tx_from, x.token_id,
         x.tick_lower, x.tick_upper, x.liquidity_delta
  from jsonb_to_recordset(coalesce(p->'liquidity', '[]')) as x(
    tx_hash text, log_index integer, pool_id text, block_number bigint, block_time timestamptz, tx_from text,
    token_id bigint, tick_lower integer, tick_upper integer, liquidity_delta numeric)
  on conflict (chain_id, tx_hash, log_index) do nothing;

  insert into pawtom.positions (chain_id, token_id, pool_id, owner, tick_lower, tick_upper, liquidity, updated_block, updated_at)
  select v_chain, x.token_id, x.pool_id, x.owner, x.tick_lower, x.tick_upper, x.liquidity, v_to, now()
  from jsonb_to_recordset(coalesce(p->'positions', '[]')) as x(
    token_id bigint, pool_id text, owner text, tick_lower integer, tick_upper integer, liquidity numeric)
  on conflict (chain_id, token_id) do update set
    owner = excluded.owner, liquidity = excluded.liquidity, tick_lower = excluded.tick_lower,
    tick_upper = excluded.tick_upper, updated_block = excluded.updated_block, updated_at = now()
  where pawtom.positions.updated_block <= excluded.updated_block;

  insert into pawtom_indexer.blocks (chain_id, number, hash, parent_hash, time)
  select v_chain, x.number, x.hash, x.parent_hash, x.time
  from jsonb_to_recordset(coalesce(p->'blocks', '[]')) as x(number bigint, hash text, parent_hash text, time timestamptz)
  on conflict (chain_id, number) do update set hash = excluded.hash, parent_hash = excluded.parent_hash, time = excluded.time;
  delete from pawtom_indexer.blocks where chain_id = v_chain and number < v_to - 10000;

  insert into pawtom_indexer.cursors (stream, last_block, last_block_hash, updated_at)
  values (v_stream, v_to, p->>'to_hash', now())
  on conflict (stream) do update set last_block = excluded.last_block, last_block_hash = excluded.last_block_hash,
    updated_at = now();

  return jsonb_build_object('ok', true, 'last_block', v_to);
end;
$$;

-- A reorg rewind also drops measurements above the fork.
create or replace function pawtom.indexer_rewind(p_stream text, p_chain_id bigint, p_to_block bigint, p_to_hash text)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from pawtom.swaps where chain_id = p_chain_id and block_number > p_to_block;
  delete from pawtom.remeasures where chain_id = p_chain_id and block_number > p_to_block;
  delete from pawtom.measurements where chain_id = p_chain_id and block_number > p_to_block;
  delete from pawtom.liquidity_events where chain_id = p_chain_id and block_number > p_to_block;
  delete from pawtom_indexer.blocks where chain_id = p_chain_id and number > p_to_block;
  update pawtom_indexer.cursors set last_block = p_to_block, last_block_hash = p_to_hash, updated_at = now()
  where stream = p_stream;
$$;

revoke execute on function pawtom.indexer_state(text, bigint, text) from public, anon, authenticated;
revoke execute on function pawtom.indexer_ingest(jsonb) from public, anon, authenticated;
revoke execute on function pawtom.indexer_rewind(text, bigint, bigint, text) from public, anon, authenticated;
grant execute on function pawtom.indexer_state(text, bigint, text) to service_role;
grant execute on function pawtom.indexer_ingest(jsonb) to service_role;
grant execute on function pawtom.indexer_rewind(text, bigint, bigint, text) to service_role;
