-- Hard delete legacy pin types (comeback, knocked) and remove unused column
DELETE FROM public.pins WHERE pin_type IN ('comeback','knocked');

-- Recreate enum without legacy values
ALTER TABLE public.pins ALTER COLUMN pin_type TYPE TEXT;
DROP TYPE IF EXISTS public.pin_type;
CREATE TYPE public.pin_type AS ENUM ('flyer','not_home','quote','not_interested','sale');
ALTER TABLE public.pins ALTER COLUMN pin_type TYPE public.pin_type USING pin_type::public.pin_type;

-- Drop unused follow_up_datetime column
ALTER TABLE public.pins DROP COLUMN IF EXISTS follow_up_datetime;