-- Customer status from real visit data: plan member / past customer (a visit marked complete) / booked (future or
-- unscheduled visit). A visit whose day passed but was never marked complete counts as nothing.
alter table public.jobber_jobs
  add column if not exists job_type text,
  add column if not exists visits_completed int not null default 0,
  add column if not exists last_completed_at timestamptz,
  add column if not exists future_visits int not null default 0,
  add column if not exists unscheduled_visits int not null default 0;

drop view if exists public.jobber_property_summary;
create view public.jobber_property_summary with (security_invoker = true) as
select p.*,
  count(j.*) filter (where j.visits_completed > 0 or j.completed_at is not null)::int as jobs_done,
  count(j.*) filter (where (j.future_visits > 0 or j.unscheduled_visits > 0) and j.visits_completed = 0 and j.completed_at is null)::int as jobs_open,
  greatest(max(j.last_completed_at), max(j.completed_at) filter (where j.visits_completed > 0)) as last_done_at,
  bool_or((j.job_type = 'recurring' or j.title ilike '%plan%') and coalesce(j.status, '') <> 'archived' and j.completed_at is null) as is_plan_member,
  (array_agg(j.title order by j.created_at desc) filter (where (j.job_type = 'recurring' or j.title ilike '%plan%') and coalesce(j.status, '') <> 'archived' and j.completed_at is null))[1] as plan_title
from public.jobber_properties p
left join public.jobber_jobs j on j.jobber_property_id = p.jobber_property_id
group by p.jobber_property_id;
grant select on public.jobber_property_summary to authenticated, service_role;
