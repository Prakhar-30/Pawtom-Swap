-- Runs the indexer every minute: pg_cron fires, pg_net posts to the pawtom-indexer Edge Function with the project's
-- secret key. The key and the project URL are read from Vault at run time, so neither is in this file or in git:
--   select vault.create_secret('<secret key>', 'pawtom_indexer_key');
--   select vault.create_secret('https://<ref>.supabase.co', 'pawtom_project_url');
-- A run that overlaps the previous one gives up at the stream lock, so a slow minute never doubles the writes.
-- Where pg_cron is not available (a plain local Postgres) this migration does nothing.
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron or pg_net not available: indexer schedule skipped';
    return;
  end if;

  create extension if not exists pg_cron;
  create extension if not exists pg_net with schema extensions;

  -- Re-running the migration replaces the jobs rather than adding copies.
  perform cron.unschedule(jobid) from cron.job where jobname in ('pawtom-indexer', 'pawtom-cron-history');

  perform cron.schedule(
    'pawtom-indexer',
    '* * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'pawtom_project_url')
               || '/functions/v1/pawtom-indexer',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'pawtom_indexer_key')),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );
    $job$
  );

  -- Keep three days of our own run history; other jobs' history is left alone.
  perform cron.schedule(
    'pawtom-cron-history',
    '17 3 * * *',
    $job$
      delete from cron.job_run_details
      where jobid in (select jobid from cron.job where jobname like 'pawtom-%')
        and end_time < now() - interval '3 days';
    $job$
  );
end
$outer$;
