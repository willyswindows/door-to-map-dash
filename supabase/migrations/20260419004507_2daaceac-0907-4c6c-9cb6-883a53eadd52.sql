-- Zones table
CREATE TABLE public.zones (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  created_by UUID NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#ef4444',
  activity TEXT NOT NULL DEFAULT 'knocking',
  polygon JSONB NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Zone assignees (empty rows = open to whole team)
CREATE TABLE public.zone_assignees (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (zone_id, user_id)
);

CREATE INDEX idx_zone_assignees_zone ON public.zone_assignees(zone_id);
CREATE INDEX idx_zone_assignees_user ON public.zone_assignees(user_id);
CREATE INDEX idx_zones_dates ON public.zones(starts_on, ends_on);

ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zone_assignees ENABLE ROW LEVEL SECURITY;

-- ZONES policies
-- Admins: full CRUD
CREATE POLICY "Admins manage zones - select"
  ON public.zones FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins manage zones - insert"
  ON public.zones FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins manage zones - update"
  ON public.zones FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins manage zones - delete"
  ON public.zones FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Reps: see zones they are assigned to OR zones with no assignees (open to team)
CREATE POLICY "Reps view assigned or open zones"
  ON public.zones FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.zone_assignees za
      WHERE za.zone_id = zones.id AND za.user_id = auth.uid()
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.zone_assignees za WHERE za.zone_id = zones.id
    )
  );

-- ZONE_ASSIGNEES policies
CREATE POLICY "Admins manage assignees - select"
  ON public.zone_assignees FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins manage assignees - insert"
  ON public.zone_assignees FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins manage assignees - delete"
  ON public.zone_assignees FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Reps can see their own assignment rows (so the client can show "assigned to you")
CREATE POLICY "Reps view own assignment"
  ON public.zone_assignees FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- updated_at trigger
CREATE TRIGGER update_zones_updated_at
  BEFORE UPDATE ON public.zones
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();