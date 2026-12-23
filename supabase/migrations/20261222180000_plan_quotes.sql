-- Plans get a second Jobber quote: the plan agreement (template contract + per-visit price).
alter table public.quotes
  add column if not exists jobber_plan_quote_id text,
  add column if not exists jobber_plan_quote_url text,
  add column if not exists plan_status text;
