-- Google Workspace (Gmail send) connection for the company sending account (sales@). Server-only.
CREATE TABLE public.google_connection (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  email text NOT NULL,
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  connected_by uuid,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.google_connection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.google_connection FROM anon, authenticated;
GRANT ALL ON public.google_connection TO service_role;

-- Reuse the OAuth state table for Google too.
ALTER TABLE public.jobber_oauth_states ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'jobber';

CREATE OR REPLACE FUNCTION public.google_status()
RETURNS TABLE (connected boolean, email text, connected_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT true, g.email, g.connected_at
  FROM public.google_connection g
  WHERE public.has_role(auth.uid(), 'admin'::app_role)
$$;
REVOKE ALL ON FUNCTION public.google_status() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.google_status() TO authenticated;

-- Track delivery per channel so the app can show what went out and what failed.
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS sms_sent_at timestamptz;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS email_sent_at timestamptz;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS send_error text;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS jobber_quote_url text;
