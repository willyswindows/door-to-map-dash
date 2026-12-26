-- Route planning: numbered routes per city (Abbotsford 1, 2, …) and dated rep assignments.
create table if not exists public.route_cities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.routes (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.route_cities(id) on delete cascade,
  number int not null,
  nickname text,
  polygon jsonb not null, -- [[lat, lng], …]
  color text not null default '#2563eb',
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (city_id, number) deferrable initially deferred
);

create table if not exists public.route_assignments (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.routes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index if not exists route_assignments_dates on public.route_assignments (starts_on, ends_on);

alter table public.route_cities enable row level security;
alter table public.routes enable row level security;
alter table public.route_assignments enable row level security;
create policy "Signed-in users read route cities" on public.route_cities for select to authenticated using (true);
create policy "Signed-in users read routes" on public.routes for select to authenticated using (true);
create policy "Signed-in users read route assignments" on public.route_assignments for select to authenticated using (true);
create policy "Admins manage route cities" on public.route_cities for all to authenticated
  using (has_role(auth.uid(), 'admin'::app_role)) with check (has_role(auth.uid(), 'admin'::app_role));
create policy "Admins manage routes" on public.routes for all to authenticated
  using (has_role(auth.uid(), 'admin'::app_role)) with check (has_role(auth.uid(), 'admin'::app_role));
create policy "Admins manage route assignments" on public.route_assignments for all to authenticated
  using (has_role(auth.uid(), 'admin'::app_role)) with check (has_role(auth.uid(), 'admin'::app_role));
grant select, insert, update, delete on public.route_cities, public.routes, public.route_assignments to authenticated;
grant all on public.route_cities, public.routes, public.route_assignments to service_role;

-- Renumbers a city's routes 1..n in the given order, in one step (admins only).
create or replace function public.reorder_routes(_city uuid, _ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role(auth.uid(), 'admin'::app_role) then raise exception 'Admins only'; end if;
  update public.routes r set number = x.pos, updated_at = now()
  from unnest(_ids) with ordinality as x(id, pos)
  where r.id = x.id and r.city_id = _city;
end $$;
grant execute on function public.reorder_routes(uuid, uuid[]) to authenticated;

alter publication supabase_realtime add table public.routes, public.route_assignments, public.route_cities;

insert into public.route_cities (name, sort) values
  ('Abbotsford', 1), ('Chilliwack', 2), ('Langley', 3), ('Maple Ridge', 4), ('Mission', 5)
on conflict (name) do nothing;
