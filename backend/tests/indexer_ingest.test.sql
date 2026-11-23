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
set role anon;
do $$ begin
  begin
    perform pawtom.indexer_ingest('{}'::jsonb);
    raise exception 'anon called ingest';
  exception when insufficient_privilege then raise notice 'PASS anon cannot call the write functions';
  end;
  if (select count(*) from pawtom.indexer_status()) <> 1 then raise exception 'status not readable'; end if;
  raise notice 'PASS anyone can read indexer status (block and time only)';
end $$;
reset role;
