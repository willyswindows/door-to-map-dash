import { createServerFn } from "@tanstack/react-start";
import { adminDb, isAdmin, jobberGql, requireUser } from "./jobber.server";
import { zoned } from "./schedule";
import { addDays, findSlots, localDate, openSlots, scheduleView, slotLabel, slotStillFits, type OpenSlot, type TimeOff, type Crew, type Slot, type Visit } from "./schedule";

/** Jobber webhooks keep the copy live; this full re-sync is only a safety net. */
const SYNC_EVERY_MIN = 10;
const WEEKS_AHEAD = 9;

type Auth = { accessToken: string };
const authOnly = (input: unknown): Auth => {
  const v = input as Partial<Auth>;
  if (typeof v?.accessToken !== "string") throw new Error("Bad request");
  return { accessToken: v.accessToken };
};

const VISIT_FIELDS = `id startAt endAt allDay
  assignedUsers { nodes { id } }
  property { address { city coordinates { latitude longitude } } }
  lineItems(first: 15) { nodes { totalPrice } }`;

function visitRow(v: any) {
  const c = v.property?.address?.coordinates;
  return {
    id: v.id as string,
    start_at: v.startAt as string,
    end_at: (v.endAt as string) ?? null,
    all_day: !!v.allDay,
    user_ids: (v.assignedUsers?.nodes ?? []).map((u: any) => u.id as string),
    city: (v.property?.address?.city as string) ?? null,
    lat: (c?.latitude as number) ?? null,
    lng: (c?.longitude as number) ?? null,
    value: (v.lineItems?.nodes ?? []).reduce((s: number, l: any) => s + Number(l.totalPrice ?? 0), 0),
    synced_at: new Date().toISOString(),
  };
}

async function gqlRetry<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await jobberGql<T>(query, variables);
    } catch (e) {
      // Jobber rate limit: wait and retry a few times.
      if (attempt < 4 && String(e).includes("Throttled")) await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
      else throw e;
    }
  }
}

/** Replaces the copy of Jobber visits between two instants with what Jobber has now. */
async function syncRange(after: string, before: string) {
  const rows: ReturnType<typeof visitRow>[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 40; page++) {
    const res: any = await gqlRetry<any>(
      `query($after: String, $filter: VisitFilterAttributes) {
        visits(first: 40, after: $after, filter: $filter) { nodes { ${VISIT_FIELDS} } pageInfo { hasNextPage endCursor } }
      }`,
      { after: cursor, filter: { startAt: { after, before } } },
    );
    rows.push(...res.visits.nodes.map(visitRow));
    if (!res.visits.pageInfo.hasNextPage) break;
    cursor = res.visits.pageInfo.endCursor;
  }
  const db = adminDb();
  // Visits moved or deleted in Jobber disappear here too.
  await db.from("schedule_visits").delete().gte("start_at", after).lt("start_at", before);
  for (let i = 0; i < rows.length; i += 200) await db.from("schedule_visits").upsert(rows.slice(i, i + 200));
}

/** Full copy of the next 9 weeks, at most every 10 minutes (or when forced). */
export async function syncSchedule(force = false) {
  const db = adminDb();
  const { data: meta } = await db.from("schedule_sync").select("*").eq("id", 1).maybeSingle();
  if (!force && meta?.synced_at && Date.now() - Date.parse(meta.synced_at) < SYNC_EVERY_MIN * 60_000) return meta.synced_at;
  const today = localDate(new Date());
  const after = zonedIso(today);
  const before = zonedIso(addDays(today, WEEKS_AHEAD * 7));
  await syncRange(after, before);
  const now = new Date().toISOString();
  await db.from("schedule_sync").upsert({ id: 1, synced_at: now, range_start: after, range_end: before });
  return now;
}

/** Fresh copy of one day straight from Jobber (used right before saving or booking a time). */
export async function syncDay(date: string) {
  await syncRange(zonedIso(date), zonedIso(addDays(date, 1)));
}

const zonedIso = (date: string) => zoned(date, "00:00").toISOString();

/** Applies one Jobber webhook: re-reads that visit (or removes it). Anything else marks the copy stale. */
export async function applyVisitWebhook(topic: string, visitId: string) {
  const db = adminDb();
  if (topic === "VISIT_DESTROY") {
    await db.from("schedule_visits").delete().eq("id", visitId);
    return;
  }
  const res = await gqlRetry<any>(`query($id: EncodedId!) { visit(id: $id) { ${VISIT_FIELDS} } }`, { id: visitId });
  if (!res.visit) await db.from("schedule_visits").delete().eq("id", visitId);
  else await db.from("schedule_visits").upsert(visitRow(res.visit));
}

export async function markScheduleStale() {
  await adminDb().from("schedule_sync").upsert({ id: 1, synced_at: null });
}

export async function loadCrews(): Promise<Crew[]> {
  const { data } = await adminDb().from("crews").select("*").eq("active", true).order("sort").order("name");
  return (data ?? []).map((c) => ({ ...c, members: (c.members as any[]) ?? [] })) as Crew[];
}

export async function loadVisits(): Promise<Visit[]> {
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

export async function loadTimeOff(): Promise<TimeOff[]> {
  const { data } = await adminDb().from("time_off").select("jobber_user_id, start_date, end_date").gte("end_date", localDate(new Date()));
  return (data ?? []).map((t) => ({ jobberUserId: t.jobber_user_id, start_date: t.start_date, end_date: t.end_date }));
}

/**
 * Times customers picked on quotes that aren't approved yet, held like booked jobs so two reps can't
 * offer the same opening. A hold ends when the quote is approved (then it's a real Jobber visit) or lost.
 */
export async function loadHolds(excludeQuoteId?: string): Promise<Visit[]> {
  const db = adminDb();
  const { data } = await db
    .from("quotes")
    .select("id, pin_id, slot_start, slot_end, slot_crew_id, first_visit_subtotal, status, plan_status, booked_at")
    .not("slot_start", "is", null)
    .gte("slot_start", new Date().toISOString())
    .is("booked_at", null)
    .in("status", ["draft", "sent"]);
  const rows = (data ?? []).filter((q) => q.id !== excludeQuoteId);
  if (!rows.length) return [];
  const { data: crews } = await db.from("crews").select("id, members");
  const { data: pins } = await db.from("pins").select("id, latitude, longitude").in("id", rows.map((q) => q.pin_id).filter(Boolean) as string[]);
  return rows.map((q) => {
    const crew = crews?.find((c) => c.id === q.slot_crew_id);
    const pin = pins?.find((p) => p.id === q.pin_id);
    return {
      id: `hold:${q.id}`,
      start: new Date(q.slot_start!),
      end: q.slot_end ? new Date(q.slot_end) : null,
      allDay: false,
      userIds: ((crew?.members as any[]) ?? []).map((m) => m.jobberUserId),
      lat: pin?.latitude ?? null,
      lng: pin?.longitude ?? null,
      city: null,
      value: Number(q.first_visit_subtotal ?? 0),
    };
  });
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
export async function performFindSlots(accessToken: string, quoteId: string, fromDate?: string): Promise<{ ok: boolean; slots?: Slot[]; error?: string }> {
  const data = { accessToken, quoteId };
  void data;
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
      visits: [...(await loadVisits()), ...(await loadHolds(quoteId))],
      timeOff: await loadTimeOff(),
      lat: pin.latitude,
      lng: pin.longitude,
      value: Number(quote.first_visit_subtotal),
      fromDate: fromDate ?? addDays(localDate(new Date()), 1),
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
    const { data: quote } = await db
      .from("quotes")
      .select("id, pin_id, first_visit_subtotal, jobber_quote_id, jobber_plan_quote_id")
      .eq("id", data.quoteId)
      .maybeSingle();
    if (!quote) return { ok: false, error: "Quote not found." };
    const s = data.slot;
    if (s) {
      // Re-check against Jobber right now, in case the office just moved something.
      const { data: pin } = await adminDb().from("pins").select("latitude, longitude").eq("id", quote.pin_id ?? "").maybeSingle();
      try {
        await syncDay(localDate(new Date(s.start)));
      } catch {
        // If Jobber is unreachable, fall back to the latest copy.
      }
      const fit = slotStillFits({
        crews: await loadCrews(),
        visits: [...(await loadVisits()), ...(await loadHolds(quote.id))],
        timeOff: await loadTimeOff(),
        crewId: s.crewId,
        start: s.start,
        end: s.end,
        lat: pin?.latitude ?? 0,
        lng: pin?.longitude ?? 0,
        value: Number(quote.first_visit_subtotal),
      });
      if (!fit.ok) return { ok: false, error: `${fit.reason} Tap Pick a time again for fresh openings.` };
    }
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
    return {
      ok: true as const,
      syncedAt,
      noCrews: crews.length === 0,
      days: scheduleView(crews, await loadVisits(), data.fromDate, data.days, await loadTimeOff()),
    };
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

const WEBHOOK_TOPICS = ["VISIT_CREATE", "VISIT_UPDATE", "VISIT_DESTROY", "QUOTE_APPROVED", "QUOTE_SENT", "QUOTE_UPDATE", "JOB_UPDATE", "JOB_DESTROY", "JOB_CREATE", "JOB_CLOSED", "PROPERTY_CREATE", "PROPERTY_UPDATE", "PROPERTY_DESTROY", "CLIENT_UPDATE", "VISIT_COMPLETE"];

/** Whether Jobber is sending live updates to the app (admins only). */
export const webhookStatusFn = createServerFn({ method: "POST" })
  .inputValidator(authOnly)
  .handler(async ({ data }): Promise<{ ok: boolean; topics?: string[]; error?: string }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      if (!(await isAdmin(user.id))) return { ok: false, error: "Admins only." };
      const { data: rows } = await adminDb().from("jobber_webhooks").select("topic");
      return { ok: true, topics: (rows ?? []).map((r) => r.topic) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

/** Registers the app's webhooks with Jobber so schedule changes and approvals arrive instantly (admins only). */
export const registerWebhooksFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const v = input as { accessToken?: unknown; origin?: unknown };
    if (typeof v?.accessToken !== "string" || typeof v?.origin !== "string" || !/^https:\/\//.test(v.origin)) throw new Error("Bad request");
    return { accessToken: v.accessToken, origin: v.origin };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; topics?: string[]; error?: string }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      if (!(await isAdmin(user.id))) return { ok: false, error: "Admins only." };
      const url = `${data.origin}/api/jobber/webhook`;
      const db = adminDb();
      const { data: existing } = await db.from("jobber_webhooks").select("topic, url");
      for (const topic of WEBHOOK_TOPICS) {
        if (existing?.some((w) => w.topic === topic && w.url === url)) continue;
        const res = await jobberGql<any>(
          `mutation($input: WebhookEndpointCreateInput!) { webhookEndpointCreate(input: $input) { webhookEndpoint { id topic url } userErrors { message } } }`,
          { input: { topic, url } },
        );
        const errs = res.webhookEndpointCreate?.userErrors ?? [];
        if (errs.length) throw new Error(`${topic}: ${errs.map((e: any) => e.message).join("; ")}`);
        const w = res.webhookEndpointCreate.webhookEndpoint;
        await db.from("jobber_webhooks").upsert({ id: w.id, topic: w.topic, url: w.url });
      }
      await syncSchedule(true);
      const { data: rows } = await db.from("jobber_webhooks").select("topic");
      return { ok: true, topics: (rows ?? []).map((r) => r.topic) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

/** Booked crew-days with room left, nearest to the rep first: shown at clock-in and on the Schedule tab. */
export const openSlotsFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const v = input as { accessToken?: unknown; lat?: unknown; lng?: unknown };
    if (typeof v?.accessToken !== "string") throw new Error("Bad request");
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
    return { accessToken: v.accessToken, lat: num(v.lat), lng: num(v.lng) };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; slots?: OpenSlot[]; error?: string }> => {
    try {
      await requireUser(data.accessToken);
    } catch {
      return { ok: false, error: "You're signed out. Sign in again." };
    }
    try {
      await syncSchedule();
    } catch {
      // Use the latest copy if Jobber is unreachable.
    }
    const slots = openSlots({
      crews: await loadCrews(),
      visits: [...(await loadVisits()), ...(await loadHolds())],
      timeOff: await loadTimeOff(),
      fromDate: addDays(localDate(new Date()), 1),
      days: 14,
      lat: data.lat,
      lng: data.lng,
    });
    return { ok: true, slots: slots.slice(0, 10) };
  });
