-- Daily job emails reps the day before and the day of each pay period's end (invoice day).
create table if not exists public.app_secrets (
  name text primary key,
  value text not null
);
alter table public.app_secrets enable row level security; -- no policies: service role only
grant all on public.app_secrets to service_role;
insert into public.app_secrets (name, value) values ('cron_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (name) do nothing;

create table if not exists public.invoice_reminders (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  kind text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, period_start, kind)
);
alter table public.invoice_reminders enable row level security;
grant all on public.invoice_reminders to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('invoice-reminders') where exists (select 1 from cron.job where jobname = 'invoice-reminders');
select cron.schedule(
  'invoice-reminders',
  '0 16 * * *', -- 9:00 am BC time
  $$ select net.http_post(
       url := 'https://door-to-map-dash.willy-c46.workers.dev/api/cron/invoice-reminders',
       headers := jsonb_build_object('content-type', 'application/json', 'x-cron-key', (select value from public.app_secrets where name = 'cron_key')),
       body := '{}'::jsonb,
       timeout_milliseconds := 120000
     ) $$
);
