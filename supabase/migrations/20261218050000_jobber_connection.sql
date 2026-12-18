-- Jobber OAuth connection for the whole company (one row). Server-only: RLS on, no policies,
-- so only the service role (the app's server) can read or write the tokens.
CREATE TABLE public.jobber_connection (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  account_name text,
  connected_by uuid,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.jobber_connection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jobber_connection FROM anon, authenticated;
GRANT ALL ON public.jobber_connection TO service_role;

-- Short-lived "state" values that tie a Jobber approval back to the admin who started it.
CREATE TABLE public.jobber_oauth_states (
  state text PRIMARY KEY,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.jobber_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jobber_oauth_states FROM anon, authenticated;
GRANT ALL ON public.jobber_oauth_states TO service_role;

-- Lets admins see whether Jobber is connected without exposing any tokens.
CREATE OR REPLACE FUNCTION public.jobber_status()
RETURNS TABLE (connected boolean, account_name text, connected_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT true, c.account_name, c.connected_at
  FROM public.jobber_connection c
  WHERE public.has_role(auth.uid(), 'admin'::app_role)
$$;
REVOKE ALL ON FUNCTION public.jobber_status() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jobber_status() TO authenticated;

-- Remember which Jobber user each rep is, so quotes are credited to the right salesperson.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS jobber_user_id text;
