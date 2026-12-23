-- Scheduling: fixed crew list, a server-side copy of the Jobber schedule, and the slot a customer picked.
create table if not exists public.crews (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  members jsonb not null default '[]'::jsonb, -- [{ "jobberUserId": "...", "name": "..." }]
  work_days int[] not null default '{1,2,3,4,5}', -- 0 = Sunday … 6 = Saturday
  day_start time not null default '08:00',
  day_end time not null default '16:30',
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.crews enable row level security;
create policy "Signed-in users can read crews" on public.crews for select to authenticated using (true);
create policy "Admins manage crews" on public.crews for all to authenticated
  using (has_role(auth.uid(), 'admin'::app_role)) with check (has_role(auth.uid(), 'admin'::app_role));

-- Copy of upcoming Jobber visits (no customer names). Only the server (service role) reads or writes it.
create table if not exists public.schedule_visits (
  id text primary key,
  start_at timestamptz not null,
  end_at timestamptz,
  all_day boolean not null default false,
  user_ids text[] not null default '{}',
  city text,
  lat double precision,
  lng double precision,
  value numeric(10,2) not null default 0,
  synced_at timestamptz not null default now()
);
alter table public.schedule_visits enable row level security;

create table if not exists public.schedule_sync (
  id int primary key default 1,
  synced_at timestamptz,
  range_start timestamptz,
  range_end timestamptz
);
alter table public.schedule_sync enable row level security;

alter table public.quotes
  add column if not exists slot_start timestamptz,
  add column if not exists slot_end timestamptz,
  add column if not exists slot_crew_id uuid references public.crews(id) on delete set null;

grant select, insert, update, delete on public.crews to authenticated;
grant all on public.crews, public.schedule_visits, public.schedule_sync to service_role;
