-- Activity log + commission tracking + rep (subcontractor) invoices.

-- 1. Quote timing from Jobber, and admin overrides for commission.
alter table public.quotes
  add column if not exists sent_at timestamptz,
  add column if not exists approved_at timestamptz,
  add column if not exists viewed_at timestamptz,
  add column if not exists lost_at timestamptz,
  add column if not exists jobber_subtotal numeric(10,2),
  add column if not exists jobber_plan_subtotal numeric(10,2),
  add column if not exists commission_type text check (commission_type in ('spot', 'office', 'none')),
  add column if not exists commission_override numeric(10,2),
  add column if not exists commission_note text;

update public.quotes set approved_at = closed_at where approved_at is null and closed_at is not null;
update public.quotes set sent_at = least(coalesce(sms_sent_at, email_sent_at), coalesce(email_sent_at, sms_sent_at))
  where sent_at is null and (sms_sent_at is not null or email_sent_at is not null);
update public.quotes set lost_at = updated_at where lost_at is null and status = 'lost';

-- Reps can edit their own quotes (typo fixes), but never the sale timing, status or commission.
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
    new.jobber_subtotal := null; new.jobber_plan_subtotal := null;
    new.commission_type := null; new.commission_override := null; new.commission_note := null;
  else
    new.status := old.status;
    new.plan_status := old.plan_status;
    new.sent_at := old.sent_at; new.approved_at := old.approved_at; new.viewed_at := old.viewed_at;
    new.lost_at := old.lost_at; new.closed_at := old.closed_at;
    new.jobber_subtotal := old.jobber_subtotal; new.jobber_plan_subtotal := old.jobber_plan_subtotal;
    new.commission_type := old.commission_type; new.commission_override := old.commission_override;
    new.commission_note := old.commission_note;
    new.user_id := old.user_id;
  end if;
  return new;
end $$;
drop trigger if exists guard_quote_sales_fields on public.quotes;
create trigger guard_quote_sales_fields before insert or update on public.quotes
  for each row execute function public.guard_quote_sales_fields();

-- 2. Leads: jobs the rep found but didn't quote (metal roofs etc). Office quotes and books them.
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pin_id uuid references public.pins(id) on delete set null,
  first_name text not null,
  last_name text,
  phone text,
  email text,
  address text,
  description text not null,
  status text not null default 'open' check (status in ('open', 'booked', 'lost')),
  job_value numeric(10,2),
  jobber_job_number text,
  office_note text,
  booked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.leads to authenticated;
grant all on public.leads to service_role;
alter table public.leads enable row level security;
create policy "Reps see own leads, admins all" on public.leads for select to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'::app_role));
create policy "Reps log own leads" on public.leads for insert to authenticated
  with check (auth.uid() = user_id and status = 'open' and job_value is null);
create policy "Admins update leads" on public.leads for update to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));
create policy "Admins delete leads" on public.leads for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));
create trigger update_leads_updated_at before update on public.leads
  for each row execute function public.update_updated_at_column();
create index if not exists idx_leads_user on public.leads (user_id, created_at);

-- 3. Commission rates (one row). Plan rates apply to the plan's first-year value.
create table if not exists public.commission_settings (
  id int primary key default 1 check (id = 1),
  one_time_spot numeric(5,2) not null default 20,
  one_time_office numeric(5,2) not null default 15,
  plan_spot numeric(5,2) not null default 20,
  plan_office numeric(5,2) not null default 15,
  lead_rate numeric(5,2) not null default 10,
  updated_at timestamptz not null default now()
);
insert into public.commission_settings (id) values (1) on conflict do nothing;
grant select, update on public.commission_settings to authenticated;
grant all on public.commission_settings to service_role;
alter table public.commission_settings enable row level security;
create policy "Everyone reads rates" on public.commission_settings for select to authenticated using (true);
create policy "Admins edit rates" on public.commission_settings for update to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

-- 4. Chargebacks and other manual adjustments (negative = taken off the next cheque).
create table if not exists public.commission_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(10,2) not null,
  reason text not null,
  quote_id uuid references public.quotes(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  occurred_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.commission_adjustments to authenticated;
grant all on public.commission_adjustments to service_role;
alter table public.commission_adjustments enable row level security;
create policy "Reps see own adjustments, admins all" on public.commission_adjustments for select to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'::app_role));
create policy "Admins manage adjustments" on public.commission_adjustments for all to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role)) with check (public.has_role(auth.uid(), 'admin'::app_role));

-- 5. Rep invoice details (subcontractors). Private: own row + admins.
create table if not exists public.rep_invoice_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  legal_name text not null,
  address text,
  gst_number text,
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.rep_invoice_profiles to authenticated;
grant all on public.rep_invoice_profiles to service_role;
alter table public.rep_invoice_profiles enable row level security;
create policy "Own invoice profile or admin" on public.rep_invoice_profiles for select to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'::app_role));
create policy "Insert own invoice profile" on public.rep_invoice_profiles for insert to authenticated
  with check (auth.uid() = user_id);
create policy "Update own invoice profile" on public.rep_invoice_profiles for update to authenticated
  using (auth.uid() = user_id);

-- 6. Invoices reps sent. Written only by the server (service role), read by the rep and admins.
create table if not exists public.commission_invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  invoice_number text not null,
  period_start date not null,
  period_end date not null,
  lines jsonb not null,
  subtotal numeric(10,2) not null,
  gst numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  sent_to text not null,
  sent_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (user_id, period_start)
);
grant select, update on public.commission_invoices to authenticated;
grant all on public.commission_invoices to service_role;
alter table public.commission_invoices enable row level security;
create policy "Own invoices or admin" on public.commission_invoices for select to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'::app_role));
create policy "Admins mark invoices paid" on public.commission_invoices for update to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

-- 7. Activity feed (Jobber-style). Filled by triggers so every path (app, webhook, sync) is logged.
create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  kind text not null,
  user_id uuid references auth.users(id) on delete set null,
  quote_id uuid references public.quotes(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  customer text,
  city text,
  amount numeric(10,2),
  plan text
);
grant select on public.activity_events to authenticated;
grant all on public.activity_events to service_role;
alter table public.activity_events enable row level security;
create policy "Team sees activity" on public.activity_events for select to authenticated using (true);
create index if not exists idx_activity_time on public.activity_events (occurred_at desc);
create unique index if not exists uq_activity_quote_kind on public.activity_events (quote_id, kind) where quote_id is not null;
create unique index if not exists uq_activity_lead_kind on public.activity_events (lead_id, kind) where lead_id is not null;

create or replace function public.quote_city(addr text) returns text language sql immutable as $$
  select nullif(trim(split_part(addr, ',', 2)), '')
$$;

create or replace function public.log_quote_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  who text := trim(new.first_name || ' ' || coalesce(left(new.last_name, 1) || '.', ''));
  amt numeric := case when new.plan = 'one_time' then coalesce(new.jobber_subtotal, new.first_visit_subtotal) else new.annual_subtotal end;
begin
  if tg_op = 'INSERT' then
    insert into activity_events (occurred_at, kind, user_id, quote_id, customer, city, amount, plan)
      values (new.created_at, 'quote_saved', new.user_id, new.id, who, quote_city(new.address), amt, new.plan)
      on conflict do nothing;
    return new;
  end if;
  if new.jobber_quote_id is not null and old.jobber_quote_id is null
     or new.jobber_plan_quote_id is not null and old.jobber_plan_quote_id is null then
    insert into activity_events (kind, user_id, quote_id, customer, city, amount, plan)
      values ('quote_in_jobber', new.user_id, new.id, who, quote_city(new.address), amt, new.plan) on conflict do nothing;
  end if;
  if new.sent_at is not null and old.sent_at is null then
    insert into activity_events (occurred_at, kind, user_id, quote_id, customer, city, amount, plan)
      values (new.sent_at, 'quote_sent', new.user_id, new.id, who, quote_city(new.address), amt, new.plan) on conflict do nothing;
  end if;
  if new.viewed_at is not null and old.viewed_at is null then
    insert into activity_events (occurred_at, kind, user_id, quote_id, customer, city, amount, plan)
      values (new.viewed_at, 'quote_viewed', new.user_id, new.id, who, quote_city(new.address), amt, new.plan) on conflict do nothing;
  end if;
  if new.approved_at is not null and old.approved_at is null then
    insert into activity_events (occurred_at, kind, user_id, quote_id, customer, city, amount, plan)
      values (new.approved_at, 'quote_approved', new.user_id, new.id, who, quote_city(new.address), amt, new.plan) on conflict do nothing;
  end if;
  if (new.jobber_job_id is not null and old.jobber_job_id is null)
     or (new.jobber_plan_job_id is not null and old.jobber_plan_job_id is null) then
    insert into activity_events (kind, user_id, quote_id, customer, city, amount, plan)
      values ('job_booked', new.user_id, new.id, who, quote_city(new.address), amt, new.plan) on conflict do nothing;
  end if;
  if new.lost_at is not null and old.lost_at is null then
    insert into activity_events (occurred_at, kind, user_id, quote_id, customer, city, amount, plan)
      values (new.lost_at, 'quote_lost', new.user_id, new.id, who, quote_city(new.address), amt, new.plan) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists log_quote_activity on public.quotes;
create trigger log_quote_activity after insert or update on public.quotes
  for each row execute function public.log_quote_activity();

create or replace function public.log_lead_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text := trim(new.first_name || ' ' || coalesce(left(new.last_name, 1) || '.', ''));
begin
  if tg_op = 'INSERT' then
    insert into activity_events (occurred_at, kind, user_id, lead_id, customer, city)
      values (new.created_at, 'lead_logged', new.user_id, new.id, who, quote_city(new.address)) on conflict do nothing;
  elsif new.status = 'booked' and old.status <> 'booked' then
    insert into activity_events (occurred_at, kind, user_id, lead_id, customer, city, amount)
      values (coalesce(new.booked_at, now()), 'lead_booked', new.user_id, new.id, who, quote_city(new.address), new.job_value)
      on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists log_lead_activity on public.leads;
create trigger log_lead_activity after insert or update on public.leads
  for each row execute function public.log_lead_activity();

-- Backfill the feed from existing quotes.
insert into public.activity_events (occurred_at, kind, user_id, quote_id, customer, city, amount, plan)
select e.at, e.kind, q.user_id, q.id,
       trim(q.first_name || ' ' || coalesce(left(q.last_name, 1) || '.', '')), public.quote_city(q.address),
       case when q.plan = 'one_time' then q.first_visit_subtotal else q.annual_subtotal end, q.plan
from public.quotes q
cross join lateral (values ('quote_saved', q.created_at), ('quote_sent', q.sent_at), ('quote_approved', q.approved_at),
                           ('job_booked', q.booked_at), ('quote_lost', q.lost_at)) as e(kind, at)
where e.at is not null
on conflict do nothing;

alter publication supabase_realtime add table public.activity_events;
