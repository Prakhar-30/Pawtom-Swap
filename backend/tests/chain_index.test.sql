-- Behaviour checks for the chain-index migration. Each check prints PASS or raises.
\set ON_ERROR_STOP on

-- service role (the indexer) writes chain data; re-ingesting the same log is a no-op
set role service_role;
insert into pawtom.pools values (1301, '0xabababababababababababababababababababababababababababababababab', '0x4c252fc4735909d935e1bdd29c82ab3e130510c4',
  '0x577cc3ab9650832658029e3c9dd051a035f8ed23', '0x6e28aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa32b1', 450, 1, 100);
insert into pawtom.swaps (chain_id, tx_hash, log_index, pool_id, block_number, block_time, tx_from, amount0, amount1, sqrt_price_x96, tick, log_price, charge0, charge_usdc, volume_usdc, direction)
select 1301, '0x' || lpad(to_hex(g), 64, '0'), 0, '0xabababababababababababababababababababababababababababababababab', 1000 + g,
  now() - (g || ' minutes')::interval, '0x2a87506f791fbb0fcfbcceaab6be6a2f26b06238', -1000000::numeric * g,
  115792089237316195423570985008687907853269984665640564039457584007913129639935 - g, 79228162514264337593543950336, 0, 8.0,
  case when g % 3 = 0 then 1000 else 0 end, case when g % 3 = 0 then 0.25 else 0 end, g, 'away'
from generate_series(1, 5000) g;
insert into pawtom.swaps (chain_id, tx_hash, log_index, pool_id, block_number, block_time, tx_from, amount0, amount1, sqrt_price_x96, tick, log_price)
values (1301, '0x' || lpad(to_hex(1), 64, '0'), 0, '0xabababababababababababababababababababababababababababababababab', 1, now(),
  '0x2a87506f791fbb0fcfbcceaab6be6a2f26b06238', 1, 1, 1, 0, 0)
on conflict (chain_id, tx_hash, log_index) do nothing;
do $$ begin
  if (select count(*) from pawtom.swaps) <> 5000 then raise exception 'idempotent upsert failed'; end if;
  raise notice 'PASS idempotent ingest: 5000 rows, the re-sent log was ignored';
end $$;
-- a uint256 at the type's maximum survives exactly
do $$ begin
  if (select max(amount1) from pawtom.swaps) <> 115792089237316195423570985008687907853269984665640564039457584007913129639934 then raise exception 'uint256 precision lost'; end if;
  raise notice 'PASS uint256 amounts are exact';
end $$;
-- malformed data is rejected by the domains
do $$ begin
  begin
    insert into pawtom.wallets (address) values ('0xNOTANADDRESS');
    raise exception 'bad address accepted';
  exception when check_violation then raise notice 'PASS malformed address rejected';
  end;
  begin
    insert into pawtom.wallets (address) values ('0x2A87506f791FBB0FcFbcCEaAB6BE6A2F26b06238');
    raise exception 'mixed-case address accepted';
  exception when check_violation then raise notice 'PASS addresses must be lowercase (one canonical form)';
  end;
  begin
    insert into pawtom.wallets (address, ens_name) values ('0x' || repeat('1', 40), '<script>alert(1)</script>');
    raise exception 'markup in ens_name accepted';
  exception when check_violation then raise notice 'PASS markup in ENS names rejected';
  end;
end $$;
reset role;
analyze pawtom.swaps;

-- anon reads chain data but cannot write it
set role anon;
do $$ begin
  if (select count(*) from pawtom.swaps) <> 5000 then raise exception 'anon cannot read swaps'; end if;
  raise notice 'PASS anon reads public chain data';
  begin
    insert into pawtom.swaps (chain_id, tx_hash, log_index, pool_id, block_number, block_time, tx_from, amount0, amount1, sqrt_price_x96, tick, log_price)
    values (1301, '0x' || repeat('f', 64), 0, '0xabababababababababababababababababababababababababababababababab', 1, now(), '0x' || repeat('1', 40), 0, 0, 0, 0, 0);
    raise exception 'anon wrote a swap';
  exception when insufficient_privilege then raise notice 'PASS anon cannot write chain data';
  end;
  begin
    perform 1 from pawtom_indexer.cursors;
    raise exception 'anon read indexer schema';
  exception when insufficient_privilege then raise notice 'PASS indexer schema is private';
  end;
  begin
    perform 1 from pawtom.profiles;
    raise exception 'anon read profiles';
  exception when insufficient_privilege then raise notice 'PASS anon cannot read profiles';
  end;
end $$;
reset role;

-- sign-in: a web3 identity creates the profile and wallet from the server-side identity (lowercased)
insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into auth.identities (user_id, provider, provider_id) values
  ('11111111-1111-1111-1111-111111111111', 'web3', 'web3:ethereum:0x2A87506f791FBB0FcFbcCEaAB6BE6A2F26b06238'),
  ('22222222-2222-2222-2222-222222222222', 'web3', 'web3:ethereum:0x000000000000000000000000000000000000dEaD');
do $$ begin
  if (select wallet_address from pawtom.profiles where user_id = '11111111-1111-1111-1111-111111111111') <> '0x2a87506f791fbb0fcfbcceaab6be6a2f26b06238'
    then raise exception 'profile not created from identity'; end if;
  raise notice 'PASS web3 identity creates profile + wallet (lowercased)';
end $$;

-- as user 1
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ declare n int; begin
  select count(*) into n from pawtom.profiles;
  if n <> 1 then raise exception 'user sees % profiles', n; end if;
  raise notice 'PASS a user sees only their own profile';
  -- the client tries to claim another wallet; the trigger overwrites it with their own
  insert into pawtom.app_events (user_id, wallet_address, kind, client_event_id, payload)
  values ('11111111-1111-1111-1111-111111111111', '0x000000000000000000000000000000000000dead', 'tx_submitted', 'aaaaaaaa-0000-0000-0000-000000000001', '{"amount":"100"}');
  if (select wallet_address from pawtom.app_events limit 1) <> '0x2a87506f791fbb0fcfbcceaab6be6a2f26b06238'
    then raise exception 'client chose the wallet'; end if;
  raise notice 'PASS event wallet comes from the profile, not the client';
  begin
    insert into pawtom.app_events (user_id, kind, client_event_id) values ('11111111-1111-1111-1111-111111111111', 'tx_submitted', 'aaaaaaaa-0000-0000-0000-000000000001');
    raise exception 'duplicate client_event_id accepted';
  exception when unique_violation then raise notice 'PASS retried event with the same client_event_id is rejected (idempotent)';
  end;
  begin
    insert into pawtom.app_events (user_id, kind, client_event_id) values ('22222222-2222-2222-2222-222222222222', 'tx_submitted', gen_random_uuid());
    raise exception 'wrote as another user';
  exception when insufficient_privilege then raise notice 'PASS cannot write events as another user';
  end;
  begin
    update pawtom.app_events set kind = 'tx_confirmed';
    raise exception 'update allowed';
  exception when insufficient_privilege then raise notice 'PASS events are append-only (no update)';
  end;
  begin
    update pawtom.profiles set wallet_address = '0x000000000000000000000000000000000000dead';
    raise exception 'profile wallet changed';
  exception when insufficient_privilege then raise notice 'PASS users cannot change their wallet address';
  end;
  begin
    insert into pawtom.app_events (user_id, kind, client_event_id) values ('11111111-1111-1111-1111-111111111111', 'drop_table', gen_random_uuid());
    raise exception 'unknown kind accepted';
  exception when check_violation then raise notice 'PASS unknown event kinds rejected';
  end;
end $$;
-- rate limit: the 61st event inside a minute is refused
do $$ begin
  for i in 1..59 loop
    insert into pawtom.app_events (user_id, kind, client_event_id) values ('11111111-1111-1111-1111-111111111111', 'swap_simulated', gen_random_uuid());
  end loop;
  begin
    insert into pawtom.app_events (user_id, kind, client_event_id) values ('11111111-1111-1111-1111-111111111111', 'swap_simulated', gen_random_uuid());
    raise exception 'rate limit not enforced';
  exception when program_limit_exceeded then raise notice 'PASS at most 60 events per user per minute';
  end;
end $$;
-- as user 2: cannot see user 1's events
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  if (select count(*) from pawtom.app_events) <> 0 then raise exception 'user 2 sees user 1 events'; end if;
  raise notice 'PASS users cannot read each other''s events';
end $$;
reset role;

-- the read helper and the indexes the feeds rely on
set role anon;
select 'pool_totals' as check, * from pawtom.pool_totals(1301, '0xabababababababababababababababababababababababababababababababab');
reset role;
set enable_seqscan = off;
explain (costs off) select * from pawtom.swaps where chain_id = 1301 and pool_id = '0xabababababababababababababababababababababababababababababababab'
  and (block_number, log_index) < (4000, 0) order by block_number desc, log_index desc limit 20;
explain (costs off) select * from pawtom.swaps where tx_from = '0x2a87506f791fbb0fcfbcceaab6be6a2f26b06238' order by block_number desc, log_index desc limit 20;
