import { createServerFn } from "@tanstack/react-start";
import { adminDb, isAdmin, jobberGql, requireUser } from "./jobber.server";
import { addDays, findSlots, localDate, scheduleView, slotLabel, type Crew, type Slot, type Visit } from "./schedule";

const SYNC_EVERY_MIN = 10;
const WEEKS_AHEAD = 9;

type Auth = { accessToken: string };
const authOnly = (input: unknown): Auth => {
  const v = input as Partial<Auth>;
  if (typeof v?.accessToken !== "string") throw new Error("Bad request");
  return { accessToken: v.accessToken };
};

/** Copies upcoming Jobber visits (time, techs, city, location, $) into schedule_visits, at most every 10 minutes. */
export async function syncSchedule(force = false) {
  const db = adminDb();
  const { data: meta } = await db.from("schedule_sync").select("*").eq("id", 1).maybeSingle();
  if (!force && meta?.synced_at && Date.now() - Date.parse(meta.synced_at) < SYNC_EVERY_MIN * 60_000) return meta.synced_at;

  const today = localDate(new Date());
  const after = `${today}T00:00:00-08:00`;
  const before = `${addDays(today, WEEKS_AHEAD * 7)}T00:00:00-08:00`;
  const rows: any[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 40; page++) {
    let res: any;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await jobberGql<any>(
          `query($after: String, $filter: VisitFilterAttributes) {
            visits(first: 40, after: $after, filter: $filter) {
              nodes {
                id startAt endAt allDay
                assignedUsers { nodes { id } }
                property { address { city coordinates { latitude longitude } } }
                lineItems(first: 15) { nodes { totalPrice } }
              }
              pageInfo { hasNextPage endCursor }
            }
          }`,
          { after: cursor, filter: { startAt: { after, before } } },
        );
        break;
      } catch (e) {
        // Jobber rate limit: wait and retry a few times.
        if (attempt < 4 && String(e).includes("Throttled")) await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
        else throw e;
      }
    }
    for (const v of res.visits.nodes) {
      const c = v.property?.address?.coordinates;
      rows.push({
        id: v.id,
        start_at: v.startAt,
        end_at: v.endAt,
        all_day: !!v.allDay,
        user_ids: (v.assignedUsers?.nodes ?? []).map((u: any) => u.id),
        city: v.property?.address?.city ?? null,
        lat: c?.latitude ?? null,
        lng: c?.longitude ?? null,
        value: (v.lineItems?.nodes ?? []).reduce((s: number, l: any) => s + Number(l.totalPrice ?? 0), 0),
        synced_at: new Date().toISOString(),
      });
    }
    if (!res.visits.pageInfo.hasNextPage) break;
    cursor = res.visits.pageInfo.endCursor;
  }
  // Replace the window: visits moved or deleted in Jobber disappear here too.
  await db.from("schedule_visits").delete().gte("start_at", after);
  for (let i = 0; i < rows.length; i += 200) await db.from("schedule_visits").upsert(rows.slice(i, i + 200));
  const now = new Date().toISOString();
  await db.from("schedule_sync").upsert({ id: 1, synced_at: now, range_start: after, range_end: before });
  return now;
}

async function loadCrews(): Promise<Crew[]> {
  const { data } = await adminDb().from("crews").select("*").eq("active", true).order("sort").order("name");
  return (data ?? []).map((c) => ({ ...c, members: (c.members as any[]) ?? [] })) as Crew[];
}

async function loadVisits(): Promise<Visit[]> {
  const { data } = await adminDb().from("schedule_visits").select("*").limit(5000);
  return (data ?? []).map((v) => ({
    id: v.id,
    start: new Date(v.start_at),
    end: v.end_at ? new Date(v.end_at) : null,
    allDay: v.all_day,
    userIds: v.user_ids ?? [],
    lat: v.lat,
    lng: v.lng,
    city: v.city,
    value: Number(v.value ?? 0),
  }));
}

// ---------- server functions ----------

/** The next 3 open arrival times for a saved quote, near its pin. */
export const findSlotsFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const v = input as { accessToken?: unknown; quoteId?: unknown };
    if (typeof v?.accessToken !== "string" || typeof v?.quoteId !== "string") throw new Error("Bad request");
    return { accessToken: v.accessToken, quoteId: v.quoteId };
  })
  .handler(async ({ data }) => performFindSlots(data.accessToken, data.quoteId));

/** Shared by the Pick a time button and the admin test hook. */
export async function performFindSlots(accessToken: string, quoteId: string): Promise<{ ok: boolean; slots?: Slot[]; error?: string }> {
  const data = { accessToken, quoteId };
  {
    let db;
    try {
      ({ db } = await requireUser(data.accessToken));
    } catch {
      return { ok: false, error: "You're signed out. Sign in again." };
    }
    const { data: quote } = await db.from("quotes").select("id, pin_id, first_visit_subtotal").eq("id", data.quoteId).maybeSingle();
    if (!quote) return { ok: false, error: "Quote not found." };
    const { data: pin } = quote.pin_id
      ? await adminDb().from("pins").select("latitude, longitude").eq("id", quote.pin_id).maybeSingle()
      : { data: null };
    if (pin?.latitude == null) return { ok: false, error: "This quote isn't on a pin, so there's no location to schedule near." };

    const crews = await loadCrews();
    if (!crews.length) return { ok: false, error: "No crews are set up yet. An admin can add them under Profile → Crews." };
    try {
      await syncSchedule();
    } catch (e) {
      return { ok: false, error: `Couldn't read the Jobber schedule: ${e instanceof Error ? e.message : e}` };
    }
    const slots = findSlots({
      crews,
      visits: await loadVisits(),
      lat: pin.latitude,
      lng: pin.longitude,
      value: Number(quote.first_visit_subtotal),
      fromDate: addDays(localDate(new Date()), 1),
    });
    if (!slots.length) return { ok: false, error: "No openings in the next 8 weeks that fit this job and area." };
    return { ok: true, slots };
  }
}

/** Saves (or clears) the arrival time the customer picked, and notes it on the Jobber quote. */
export const saveSlotFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const v = input as { accessToken?: unknown; quoteId?: unknown; slot?: any };
    if (typeof v?.accessToken !== "string" || typeof v?.quoteId !== "string") throw new Error("Bad request");
    const s = v.slot;
    const slot =
      s && typeof s.start === "string" && typeof s.end === "string" && typeof s.crewId === "string"
        ? { start: s.start, end: s.end, crewId: s.crewId, crewName: String(s.crewName ?? "") }
        : null;
    return { accessToken: v.accessToken, quoteId: v.quoteId, slot };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string }> => {
    let db;
    try {
      ({ db } = await requireUser(data.accessToken));
    } catch {
      return { ok: false, error: "You're signed out. Sign in again." };
    }
    const { data: quote } = await db.from("quotes").select("id, jobber_quote_id, jobber_plan_quote_id").eq("id", data.quoteId).maybeSingle();
    if (!quote) return { ok: false, error: "Quote not found." };
    const s = data.slot;
    await adminDb()
      .from("quotes")
      .update({ slot_start: s?.start ?? null, slot_end: s?.end ?? null, slot_crew_id: s?.crewId ?? null })
      .eq("id", quote.id);
    // Note it on the Jobber quote(s) so the office sees the requested time.
    const message = s ? `Customer picked: ${slotLabel(s.start)} (${s.crewName}). Book this when approved.` : "Customer's picked time was cleared.";
    for (const id of [quote.jobber_quote_id, quote.jobber_plan_quote_id].filter(Boolean) as string[]) {
      await jobberGql(
        `mutation($quoteId: EncodedId!, $input: QuoteCreateNoteInput!) { quoteCreateNote(quoteId: $quoteId, input: $input) { userErrors { message } } }`,
        { quoteId: id, input: { message, pinned: false } },
      ).catch(() => undefined);
    }
    return { ok: true };
  });

/** Crew schedule for reps: busy times and city only (no customer names, addresses or prices). */
export const getScheduleFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const v = input as { accessToken?: unknown; fromDate?: unknown; days?: unknown; refresh?: unknown };
    if (typeof v?.accessToken !== "string") throw new Error("Bad request");
    const fromDate = typeof v.fromDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.fromDate) ? v.fromDate : localDate(new Date());
    return { accessToken: v.accessToken, fromDate, days: Math.min(42, Math.max(1, Number(v.days) || 7)), refresh: v.refresh === true };
  })
  .handler(async ({ data }) => {
    try {
      await requireUser(data.accessToken);
    } catch {
      return { ok: false as const, error: "You're signed out. Sign in again." };
    }
    const crews = await loadCrews();
    let syncedAt: string | null = null;
    try {
      syncedAt = await syncSchedule(data.refresh);
    } catch (e) {
      return { ok: false as const, error: `Couldn't read the Jobber schedule: ${e instanceof Error ? e.message : e}` };
    }
    return { ok: true as const, syncedAt, noCrews: crews.length === 0, days: scheduleView(crews, await loadVisits(), data.fromDate, data.days) };
  });

/** Jobber team members, for building crews (admins only). */
export const jobberUsersFn = createServerFn({ method: "POST" })
  .inputValidator(authOnly)
  .handler(async ({ data }): Promise<{ ok: boolean; users?: { id: string; name: string }[]; error?: string }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      if (!(await isAdmin(user.id))) return { ok: false, error: "Admins only." };
      const res = await jobberGql<any>(`{ users(first: 50) { nodes { id name { full } } } }`);
      return {
        ok: true,
        users: res.users.nodes
          .map((u: any) => ({ id: u.id, name: u.name.full }))
          .filter((u: any) => u.name !== "Sales" && u.name !== "Marketing"),
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Couldn't load Jobber users." };
    }
  });
