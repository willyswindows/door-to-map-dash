-- Address history for reps: Jobber customers + every D2D interaction at a house.

-- 1. All reps can see every quote (to review past interactions at a door). Editing stays owner/admin.
drop policy if exists "Reps view own quotes, admins view all" on public.quotes;
create policy "Team views all quotes" on public.quotes for select to authenticated using (true);

-- 2. Jobber properties (one row per service address) and their jobs, imported from Jobber.
create table if not exists public.jobber_properties (
  jobber_property_id text primary key,
  jobber_client_id text,
  client_name text,
  street text,
  city text,
  postal_code text,
  address text,
  latitude double precision,
  longitude double precision,
  geocode_failed boolean not null default false,
  synced_at timestamptz not null default now()
);
create index if not exists idx_jobber_properties_latlng on public.jobber_properties (latitude, longitude);
create index if not exists idx_jobber_properties_client on public.jobber_properties (jobber_client_id);
grant select, update on public.jobber_properties to authenticated;
grant all on public.jobber_properties to service_role;
alter table public.jobber_properties enable row level security;
create policy "Team sees Jobber properties" on public.jobber_properties for select to authenticated using (true);
-- Admins fill in map locations for addresses Jobber had no coordinates for.
create policy "Admins set property locations" on public.jobber_properties for update to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

create table if not exists public.jobber_jobs (
  jobber_job_id text primary key,
  jobber_property_id text,
  job_number int,
  title text,
  status text,
  created_at timestamptz,
  start_at timestamptz,
  completed_at timestamptz,
  synced_at timestamptz not null default now()
);
create index if not exists idx_jobber_jobs_property on public.jobber_jobs (jobber_property_id);
grant select on public.jobber_jobs to authenticated;
grant all on public.jobber_jobs to service_role;
alter table public.jobber_jobs enable row level security;
create policy "Team sees Jobber jobs" on public.jobber_jobs for select to authenticated using (true);

-- Done = completed, or Jobber has it in its finished buckets.
create or replace view public.jobber_property_summary with (security_invoker = true) as
select p.*,
  count(j.*) filter (where j.completed_at is not null or j.status in ('archived', 'requires_invoicing'))::int as jobs_done,
  count(j.*) filter (where j.completed_at is null and j.status not in ('archived', 'requires_invoicing'))::int as jobs_open,
  max(coalesce(j.completed_at, j.start_at, j.created_at)) filter (where j.completed_at is not null or j.status in ('archived', 'requires_invoicing')) as last_done_at
from public.jobber_properties p
left join public.jobber_jobs j on j.jobber_property_id = p.jobber_property_id
group by p.jobber_property_id;
grant select on public.jobber_property_summary to authenticated, service_role;

-- 3. Import bookkeeping.
create table if not exists public.jobber_import_state (
  id int primary key default 1 check (id = 1),
  properties_done_at timestamptz,
  jobs_done_at timestamptz,
  properties_count int,
  jobs_count int
);
insert into public.jobber_import_state (id) values (1) on conflict do nothing;
grant select on public.jobber_import_state to authenticated;
grant all on public.jobber_import_state to service_role;
alter table public.jobber_import_state enable row level security;
create policy "Team reads import state" on public.jobber_import_state for select to authenticated using (true);
