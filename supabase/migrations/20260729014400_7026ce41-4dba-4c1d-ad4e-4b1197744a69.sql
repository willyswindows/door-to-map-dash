CREATE TABLE public.pin_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_id uuid NOT NULL REFERENCES public.pins(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  pin_type public.pin_type NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.pin_events TO authenticated;
GRANT ALL ON public.pin_events TO service_role;

ALTER TABLE public.pin_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can view all pin events"
  ON public.pin_events FOR SELECT TO authenticated USING (true);

CREATE POLICY "Users can insert own pin events"
  ON public.pin_events FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can delete pin events"
  ON public.pin_events FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));

CREATE INDEX idx_pin_events_occurred_at ON public.pin_events (occurred_at);
CREATE INDEX idx_pin_events_user_occurred ON public.pin_events (user_id, occurred_at);
CREATE INDEX idx_pin_events_pin_id ON public.pin_events (pin_id);

INSERT INTO public.pin_events (pin_id, user_id, pin_type, occurred_at)
SELECT id, user_id, pin_type, created_at FROM public.pins;