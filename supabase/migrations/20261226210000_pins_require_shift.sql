-- Reps must be clocked in to drop pins, change a pin, or log a door knock. Admins are exempt.
create or replace function public.has_active_shift(_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shifts where user_id = _user and clock_out_time is null)
$$;
grant execute on function public.has_active_shift(uuid) to authenticated;

drop policy if exists "Users can insert own pins" on public.pins;
create policy "Users can insert own pins" on public.pins for insert to authenticated
  with check (auth.uid() = user_id and (public.has_active_shift(auth.uid()) or public.has_role(auth.uid(), 'admin')));

drop policy if exists "Users can update own pins" on public.pins;
create policy "Users can update own pins" on public.pins for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and (public.has_active_shift(auth.uid()) or public.has_role(auth.uid(), 'admin')));

drop policy if exists "Users can insert own pin events" on public.pin_events;
create policy "Users can insert own pin events" on public.pin_events for insert to authenticated
  with check (auth.uid() = user_id and (public.has_active_shift(auth.uid()) or public.has_role(auth.uid(), 'admin')));
