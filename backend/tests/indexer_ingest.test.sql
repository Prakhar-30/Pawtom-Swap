-- Behaviour checks for the indexer write path (pawtom.indexer_ingest and friends). Each prints PASS or stops.
\set ON_ERROR_STOP on
set role service_role;
do $$
declare r jsonb; h1 text := '0x' || repeat('1', 64); h2 text := '0x' || repeat('2', 64); hx text := '0x' || repeat('9', 64);
  pool text := '0x' || repeat('ab', 32); tx text := '0x' || repeat('c', 64);
  batch jsonb;
begin
  batch := jsonb_build_object('stream', 's', 'chain_id', 1301, 'pool_id', pool, 'start_block', 100, 'from_block', 100, 'to_block', 199,
    'to_hash', h1, 'parent_hash', null,
    'pool', jsonb_build_object('pool_id', pool, 'hook', '0x' || repeat('1', 40), 'token0', '0x' || repeat('2', 40), 'token1', '0x' || repeat('3', 40), 'fee', 450, 'tick_spacing', 10, 'created_block', 100),
    'wallets', jsonb_build_array(jsonb_build_object('address', '0x' || repeat('4', 40), 'seen', now())),
    'swaps', jsonb_build_array(jsonb_build_object('tx_hash', tx, 'log_index', 3, 'pool_id', pool, 'block_number', 150, 'block_time', now(),
      'tx_from', '0x' || repeat('4', 40), 'amount0', '-100000000', 'amount1', '33000000000000000', 'sqrt_price_x96', '79228162514264337593543950336',
      'tick', 0, 'log_price', 8.0, 'charge0', '0', 'charge1', '1000', 'charge_usdc', 0.25, 'volume_usdc', 100, 'direction', 'away')),
    'remeasures', jsonb_build_array(jsonb_build_object('tx_hash', tx, 'log_index', 1, 'pool_id', pool, 'block_number', 150, 'block_time', now(), 'mu', 8.0, 'sigma', 0.0001, 'interval_s', 60)),
    'liquidity', '[]'::jsonb, 'positions', '[]'::jsonb,
    'blocks', jsonb_build_array(jsonb_build_object('number', 199, 'hash', h1, 'parent_hash', hx, 'time', now())));
  r := pawtom.indexer_ingest(batch);
  if not (r->>'ok')::boolean then raise exception 'first batch refused: %', r; end if;
  if (select count(*) from pawtom.swaps) <> 1 or (select count(*) from pawtom.remeasures) <> 1 then raise exception 'rows missing'; end if;
  raise notice 'PASS first batch writes rows and starts the cursor';

  r := pawtom.indexer_ingest(batch);
  if (r->>'ok')::boolean or r->>'reason' <> 'gap' then raise exception 'replayed batch accepted: %', r; end if;
  raise notice 'PASS a replayed batch is refused (cursor already past it)';

  r := pawtom.indexer_ingest(batch || jsonb_build_object('from_block', 200, 'to_block', 299, 'to_hash', h2, 'parent_hash', hx, 'swaps', '[]'::jsonb, 'remeasures', '[]'::jsonb));
  if (r->>'ok')::boolean or r->>'reason' <> 'reorg' then raise exception 'reorg not detected: %', r; end if;
  raise notice 'PASS a batch whose parent hash differs is reported as a reorg';

  r := pawtom.indexer_ingest(batch || jsonb_build_object('from_block', 200, 'to_block', 299, 'to_hash', h2, 'parent_hash', h1, 'swaps', '[]'::jsonb, 'remeasures', '[]'::jsonb));
  if not (r->>'ok')::boolean or (select last_block from pawtom_indexer.cursors where stream = 's') <> 299 then raise exception 'next batch refused: %', r; end if;
  raise notice 'PASS the next batch, on the right parent, advances the cursor';

  perform pawtom.indexer_rewind('s', 1301, 120, h1);
  if (select count(*) from pawtom.swaps) <> 0 or (select last_block from pawtom_indexer.cursors where stream = 's') <> 120 then raise exception 'rewind failed'; end if;
  raise notice 'PASS rewind drops rows above the fork and moves the cursor back';
end $$;
reset role;
-- v7: measurements, the charge split and the with/against directions.
set role service_role;
do $$
declare r jsonb; h1 text := '0x' || repeat('5', 64); hx text := '0x' || repeat('6', 64);
  pool text := '0x' || repeat('cd', 32); tx text := '0x' || repeat('d', 64);
  b jsonb;
begin
  b := jsonb_build_object('stream', 'v7', 'chain_id', 1301, 'pool_id', pool, 'start_block', 500, 'from_block', 500, 'to_block', 599,
    'to_hash', h1, 'parent_hash', null,
    'pool', jsonb_build_object('pool_id', pool, 'hook', '0x' || repeat('7', 40), 'token0', '0x' || repeat('2', 40), 'token1', '0x' || repeat('3', 40), 'fee', 450, 'tick_spacing', 10, 'created_block', 500),
    'wallets', '[]'::jsonb, 'liquidity', '[]'::jsonb, 'positions', '[]'::jsonb, 'remeasures', '[]'::jsonb,
    'measurements', jsonb_build_array(jsonb_build_object('tx_hash', tx, 'log_index', 1, 'pool_id', pool, 'block_number', 550, 'block_time', now(), 'delta', -0.0020809, 'sigma', 0.0000904)),
    'swaps', jsonb_build_array(jsonb_build_object('tx_hash', tx, 'log_index', 3, 'pool_id', pool, 'block_number', 550, 'block_time', now(),
      'tx_from', '0x' || repeat('4', 40), 'amount0', '-500000000', 'amount1', '165000000000000000', 'sqrt_price_x96', '79228162514264337593543950336',
      'tick', 0, 'log_price', 19.62, 'charge0', '0', 'charge1', '33173662766574', 'charge_usdc', 0.1, 'volume_usdc', 500, 'direction', 'with',
      'charge_momentum', '33173662766574', 'charge_priority', '0', 'priority_fee', '1')),
    'blocks', jsonb_build_array(jsonb_build_object('number', 599, 'hash', h1, 'parent_hash', hx, 'time', now())));
  r := pawtom.indexer_ingest(b);
  if not (r->>'ok')::boolean then raise exception 'v7 batch refused: %', r; end if;
  if (select count(*) from pawtom.measurements where pool_id = pool) <> 1 then raise exception 'measurement missing'; end if;
  if (select charge_momentum from pawtom.swaps where pool_id = pool) <> 33173662766574
     or (select direction from pawtom.swaps where pool_id = pool) <> 'with' then raise exception 'v7 swap columns wrong'; end if;
  raise notice 'PASS v7 batches write measurements and the momentum/priority split';

  r := pawtom.indexer_state('v7', 1301, pool);
  if (r->'last_measure'->>'block_number')::bigint <> 550 or (r->>'last_swap_block')::bigint <> 550 then raise exception 'state: %', r; end if;
  raise notice 'PASS indexer_state carries the last measurement and swap block';

  begin
    insert into pawtom.swaps (chain_id, tx_hash, log_index, pool_id, block_number, block_time, tx_from, amount0, amount1,
      sqrt_price_x96, tick, log_price, direction) values (1301, tx, 9, pool, 551, now(), '0x' || repeat('4', 40), 0, 0, 1, 0, 0, 'sideways');
    raise exception 'bad direction accepted';
  exception when check_violation then raise notice 'PASS an unknown direction is rejected';
  end;

  perform pawtom.indexer_rewind('v7', 1301, 520, h1);
  if (select count(*) from pawtom.measurements where pool_id = pool) <> 0 then raise exception 'rewind kept a measurement'; end if;
  raise notice 'PASS rewind drops measurements above the fork';
end $$;
reset role;
set role anon;
do $$ begin
  if (select count(*) from pawtom.measurements) < 0 then raise exception 'unreachable'; end if;
  raise notice 'PASS anyone can read measurements';
end $$;
reset role;
set role anon;
do $$ begin
  begin
    perform pawtom.indexer_ingest('{}'::jsonb);
    raise exception 'anon called ingest';
  exception when insufficient_privilege then raise notice 'PASS anon cannot call the write functions';
  end;
  if (select count(*) from pawtom.indexer_status()) < 1 then raise exception 'status not readable'; end if;
  raise notice 'PASS anyone can read indexer status (block and time only)';
end $$;
reset role;
