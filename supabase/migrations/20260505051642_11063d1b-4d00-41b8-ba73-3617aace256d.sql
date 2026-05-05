CREATE INDEX IF NOT EXISTS idx_pins_created_at_desc ON public.pins (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pins_user_id ON public.pins (user_id);
CREATE INDEX IF NOT EXISTS idx_pins_follow_up ON public.pins (follow_up_datetime) WHERE follow_up_datetime IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shifts_user_open ON public.shifts (user_id) WHERE clock_out_time IS NULL;
CREATE INDEX IF NOT EXISTS idx_shifts_user_clockin ON public.shifts (user_id, clock_in_time DESC);

CREATE INDEX IF NOT EXISTS idx_pings_user_recorded ON public.location_pings (user_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_pings_shift ON public.location_pings (shift_id);

CREATE INDEX IF NOT EXISTS idx_user_roles_user ON public.user_roles (user_id);
CREATE INDEX IF NOT EXISTS idx_zone_assignees_user ON public.zone_assignees (user_id);
CREATE INDEX IF NOT EXISTS idx_zone_assignees_zone ON public.zone_assignees (zone_id);