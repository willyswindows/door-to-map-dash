-- Archived pins stay in the database (KPIs, activity and team counts keep their history) but are hidden from the map.
alter table public.pins add column if not exists archived_at timestamptz;
create index if not exists pins_active_idx on public.pins (latitude, longitude) where archived_at is null;
update public.pins set archived_at = now() where archived_at is null;
