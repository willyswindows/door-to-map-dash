-- Quotes built in the field app. One row per quote; Jobber ids filled in once synced.
CREATE TABLE public.quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_id uuid REFERENCES public.pins(id) ON DELETE SET NULL,
  user_id uuid NOT NULL,
  first_name text NOT NULL,
  last_name text,
  phone text,
  email text,
  address text,
  plan text NOT NULL CHECK (plan IN ('one_time', 'bi_annual', 'quarterly')),
  inputs jsonb NOT NULL,
  first_visit_items jsonb NOT NULL,
  recurring_visit_items jsonb,
  first_visit_subtotal numeric(10,2) NOT NULL,
  recurring_visit_subtotal numeric(10,2),
  annual_subtotal numeric(10,2) NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'approved', 'converted', 'lost')),
  jobber_client_id text,
  jobber_property_id text,
  jobber_quote_id text,
  jobber_job_id text,
  scheduled_date date,
  closed_at timestamptz,
  closed_at_door boolean,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quotes TO authenticated;
GRANT ALL ON public.quotes TO service_role;

ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;

-- Quotes hold customer contact details, so reps only see their own; admins see all.
CREATE POLICY "Reps view own quotes, admins view all"
  ON public.quotes FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Reps insert own quotes"
  ON public.quotes FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Reps update own quotes, admins update all"
  ON public.quotes FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins delete quotes"
  ON public.quotes FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_quotes_updated_at
  BEFORE UPDATE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_quotes_pin_id ON public.quotes (pin_id);
CREATE INDEX idx_quotes_user_created ON public.quotes (user_id, created_at);
CREATE INDEX idx_quotes_status ON public.quotes (status);
