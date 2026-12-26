-- Estimated houses (doors) in each route, from OpenStreetMap building outlines.
alter table public.routes
  add column if not exists door_estimate int,
  add column if not exists door_estimate_at timestamptz;
