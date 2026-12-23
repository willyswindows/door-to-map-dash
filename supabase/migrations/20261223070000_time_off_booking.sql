-- Time off (a person, or everyone when jobber_user_id is null), Jobber webhooks, and booking results.
create table if not exists public.time_off (
  id uuid primary key default gen_random_uuid(),
  jobber_user_id text,
  person_name text not null,
  start_date date not null,
  end_date date not null,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
alter table public.time_off enable row level security;
create policy "Signed-in users can read time off" on public.time_off for select to authenticated using (true);
create policy "Admins manage time off" on public.time_off for all to authenticated
  using (has_role(auth.uid(), 'admin'::app_role)) with check (has_role(auth.uid(), 'admin'::app_role));
grant select, insert, update, delete on public.time_off to authenticated;
grant all on public.time_off to service_role;

create table if not exists public.jobber_webhooks (
  id text primary key,
  topic text not null,
  url text not null,
  created_at timestamptz not null default now()
);
alter table public.jobber_webhooks enable row level security;
grant all on public.jobber_webhooks to service_role;

alter table public.quotes
  add column if not exists booked_at timestamptz,
  add column if not exists booking_note text,
  add column if not exists jobber_plan_job_id text;
