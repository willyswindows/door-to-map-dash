-- Brings back the 'Come Back' pin type (for comebacks at the end of the day).
alter type public.pin_type add value if not exists 'comeback';
