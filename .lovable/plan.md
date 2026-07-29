## Goal

A rep who returns to a "Not Home" door and updates the existing pin should:
- keep **one pin** on the map (unchanged behaviour), but
- have that revisit counted as a **separate door knocked** (and separate convo/quote/sale) in KPIs.

Today KPIs count rows in `pins`, so updates are invisible.

## Approach

Record an immutable **activity event** every time a pin is created or its type is changed. KPIs read events; the map keeps reading pins.

### 1. New table `pin_events`

Columns: `pin_id` (references pins, cascade delete), `user_id`, `pin_type`, `occurred_at`.

Access rules:
- Any signed-in user can view events (matches current "everyone can view all pins").
- A user can add events for themselves only.
- Admins can remove events; no edits (events are a log).

### 2. Backfill

Insert one event per existing pin using its current `user_id`, `pin_type`, and `created_at`, so historical KPI numbers stay exactly the same after the switch.

### 3. Write path (`src/components/PinSheet.tsx`)

- On **create**: insert the pin, then insert one event.
- On **update of pin type**: update the pin (so the map shows the latest status) *and* insert a new event with the new type and current timestamp.
- On **re-save with the same type** (rep re-knocked a "Not Home" and it's still not home): also log an event — that's a genuine second knock. The sheet's save button stays a single tap.
- On **delete**: pin deletion cascades and removes its events.

### 4. KPI page (`src/routes/_authenticated.kpis.tsx`)

Swap the pins query for a `pin_events` query over the same date range and rep filter, using `occurred_at`. The funnel maths (doors / convos / quotes / closed) is unchanged — it just runs over events instead of pins, so a door knocked twice counts twice.

### 5. Activity page

Leave `src/routes/_authenticated.activity.tsx` on pins for now unless you want the feed to show revisits too — say the word and I'll switch it to events as well.

## Technical notes

- Index on `(user_id, occurred_at)` and `(occurred_at)` for KPI range scans.
- Grants for `authenticated` and `service_role` alongside RLS.
- `src/lib/fetch-all-pins.ts` pagination is reused for event fetches so KPIs aren't capped at 1,000 rows.
