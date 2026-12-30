-- Activity items link to their pin so tapping one opens it on the map.
alter table public.activity_events add column if not exists pin_id uuid references public.pins(id) on delete set null;

create or replace function public.activity_fill_pin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.pin_id is null then
    if new.quote_id is not null then
      select pin_id into new.pin_id from quotes where id = new.quote_id;
    elsif new.lead_id is not null then
      select pin_id into new.pin_id from leads where id = new.lead_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists activity_fill_pin on public.activity_events;
create trigger activity_fill_pin before insert on public.activity_events
  for each row execute function public.activity_fill_pin();

update public.activity_events e set pin_id = q.pin_id
  from public.quotes q where e.quote_id = q.id and e.pin_id is null and q.pin_id is not null
  and exists (select 1 from public.pins p where p.id = q.pin_id);
update public.activity_events e set pin_id = l.pin_id
  from public.leads l where e.lead_id = l.id and e.pin_id is null and l.pin_id is not null;
