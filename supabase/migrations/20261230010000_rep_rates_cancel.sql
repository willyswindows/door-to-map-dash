-- Job deleted in Jobber after the sale = cancelled (drops off unpaid commission, flags a chargeback if paid).
alter table public.quotes
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text;

-- Each rep can have their own commission structure; blank = company default.
create table if not exists public.rep_commission_rates (
  user_id uuid primary key references auth.users(id) on delete cascade,
  one_time_spot numeric(5,2),
  one_time_office numeric(5,2),
  plan_spot numeric(5,2),
  plan_office numeric(5,2),
  lead_rate numeric(5,2),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.rep_commission_rates to authenticated;
grant all on public.rep_commission_rates to service_role;
alter table public.rep_commission_rates enable row level security;
create policy "Own rates or admin" on public.rep_commission_rates for select to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'::app_role));
create policy "Admins manage rep rates" on public.rep_commission_rates for all to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role)) with check (public.has_role(auth.uid(), 'admin'::app_role));

-- Keep reps from editing the cancel fields too.
create or replace function public.guard_quote_sales_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.has_role(auth.uid(), 'admin'::app_role) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.plan_status := null;
    new.sent_at := null; new.approved_at := null; new.viewed_at := null; new.lost_at := null; new.closed_at := null;
    new.cancelled_at := null; new.cancel_reason := null;
    new.jobber_subtotal := null; new.jobber_plan_subtotal := null;
    new.commission_type := null; new.commission_override := null; new.commission_note := null;
  else
    new.status := old.status;
    new.plan_status := old.plan_status;
    new.sent_at := old.sent_at; new.approved_at := old.approved_at; new.viewed_at := old.viewed_at;
    new.lost_at := old.lost_at; new.closed_at := old.closed_at;
    new.cancelled_at := old.cancelled_at; new.cancel_reason := old.cancel_reason;
    new.jobber_subtotal := old.jobber_subtotal; new.jobber_plan_subtotal := old.jobber_plan_subtotal;
    new.commission_type := old.commission_type; new.commission_override := old.commission_override;
    new.commission_note := old.commission_note;
    new.user_id := old.user_id;
  end if;
  return new;
end $$;

-- Feed event when a sold job is deleted.
create or replace function public.log_quote_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cancelled_at is not null and old.cancelled_at is null then
    delete from activity_events where quote_id = new.id and kind = 'job_cancelled';
    insert into activity_events (occurred_at, kind, user_id, quote_id, customer, city, amount, plan)
      values (new.cancelled_at, 'job_cancelled', new.user_id, new.id,
              trim(new.first_name || ' ' || coalesce(left(new.last_name, 1) || '.', '')), quote_city(new.address),
              case when new.plan = 'one_time' then coalesce(new.jobber_subtotal, new.first_visit_subtotal) else new.annual_subtotal end,
              new.plan);
  end if;
  return new;
end $$;
drop trigger if exists log_quote_cancel on public.quotes;
create trigger log_quote_cancel after update on public.quotes
  for each row execute function public.log_quote_cancel();
