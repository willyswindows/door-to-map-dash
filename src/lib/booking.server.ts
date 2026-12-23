/**
 * Part 2 of scheduling: when a customer approves a quote in Jobber, book the job in the time they picked.
 *
 * - One-time quote, or a plan's first-visit quote: a one-off job at the picked time, assigned to the crew.
 * - Plan quote: a recurring job like the existing plan jobs (visit-based billing, every 3 or 6 months,
 *   5 years, all-day visits). For a windows-only plan its first visit is moved to the picked time and crew;
 *   when there's a separate first-visit job, the plan starts one interval after it.
 * - No time picked, or the office already converted the quote: nothing is booked; the reason is recorded.
 */
import { adminDb, jobberGql } from "./jobber.server";
import { loadCrews, loadHolds, loadTimeOff, loadVisits, markScheduleStale, syncDay } from "./schedule.functions";
import { localDate, slotLabel, slotStillFits, TZ } from "./schedule";

const PLAN_MONTHS: Record<string, number> = { quarterly: 3, bi_annual: 6 };
const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** "HH:MM:SS" of an instant in Pacific time. */
function localTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour12: false });
}

function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  // Keep the same "nth weekday" feel by landing in the same week of the month.
  const day = Math.min(d, 28);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Same rule style as the existing plan jobs, e.g. FREQ=MONTHLY;INTERVAL=3;BYDAY=3TU. */
function planRule(startDate: string, months: number) {
  const d = Number(startDate.slice(8, 10));
  const wd = new Date(`${startDate}T12:00:00Z`).getUTCDay();
  const nth = Math.ceil(d / 7);
  return `RRULE:FREQ=MONTHLY;INTERVAL=${months};BYDAY=${nth >= 5 ? -1 : nth}${DAY_CODES[wd]}`;
}

async function note(quoteRowId: string, booking_note: string, extra: Record<string, unknown> = {}) {
  await adminDb().from("quotes").update({ booking_note, ...extra }).eq("id", quoteRowId);
}

export async function bookApprovedQuote(jobberQuoteId: string): Promise<string> {
  const db = adminDb();
  const { data: rows } = await db
    .from("quotes")
    .select("*")
    .or(`jobber_quote_id.eq.${jobberQuoteId},jobber_plan_quote_id.eq.${jobberQuoteId}`)
    .limit(1);
  const quote = rows?.[0];
  if (!quote) return "not a Field Sales quote";

  const isPlanQuote = quote.jobber_plan_quote_id === jobberQuoteId;
  const hasFirstVisitQuote = !!quote.jobber_quote_id && quote.plan !== "one_time";
  await db
    .from("quotes")
    .update(isPlanQuote ? { plan_status: "approved", closed_at: new Date().toISOString() } : { status: "approved", ...(quote.plan === "one_time" ? { closed_at: new Date().toISOString() } : {}) })
    .eq("id", quote.id);

  if (isPlanQuote ? quote.jobber_plan_job_id : quote.jobber_job_id) return "already booked";
  if (!quote.slot_start || !quote.slot_end) {
    await note(quote.id, "Approved with no time picked. Book it in Jobber.");
    return "no slot";
  }

  // Office may have converted it by hand already: don't double-book.
  const jq = await jobberGql<any>(
    `query($id: EncodedId!) { quote(id: $id) {
      title
      jobs(first: 1) { nodes { id } }
      lineItems(first: 50) { nodes { id name description quantity unitPrice taxable linkedProductOrService { id } } }
    } }`,
    { id: jobberQuoteId },
  );
  // Jobber doesn't copy line items from the quote by itself, so pass them (linked back to the quote's lines).
  const lineItems = (jq.quote?.lineItems?.nodes ?? []).map((l: any) => ({
    quoteLineItemId: l.id,
    name: l.name,
    description: l.description ?? "",
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    taxable: l.taxable,
    saveToProductsAndServices: false,
    ...(l.linkedProductOrService?.id ? { productOrServiceId: l.linkedProductOrService.id } : {}),
  }));
  const title = jq.quote?.title ?? undefined;
  const existingJob = jq.quote?.jobs?.nodes?.[0]?.id;
  if (existingJob) {
    await note(quote.id, "Already converted to a job in Jobber.", isPlanQuote ? { jobber_plan_job_id: existingJob } : { jobber_job_id: existingJob });
    return "already converted";
  }

  const crews = await loadCrews();
  const crew = crews.find((c) => c.id === quote.slot_crew_id);
  const assignedTo = crew?.members.map((m) => m.jobberUserId) ?? [];
  const date = localDate(new Date(quote.slot_start));

  // Is the picked time still free? Book it either way (the customer was promised it), but flag a clash.
  let warning = "";
  if (!isPlanQuote || !hasFirstVisitQuote) {
    try {
      await syncDay(date);
      const { data: pin } = await db.from("pins").select("latitude, longitude").eq("id", quote.pin_id ?? "").maybeSingle();
      const fit = slotStillFits({
        crews,
        visits: [...(await loadVisits()), ...(await loadHolds(quote.id))],
        timeOff: await loadTimeOff(),
        crewId: quote.slot_crew_id ?? "",
        start: quote.slot_start,
        end: quote.slot_end,
        lat: pin?.latitude ?? 0,
        lng: pin?.longitude ?? 0,
        value: Number(quote.first_visit_subtotal),
      });
      if (!fit.ok) warning = ` Heads up: ${fit.reason}`;
    } catch {
      // Schedule check is best-effort.
    }
  }

  const rep = (await db.from("profiles").select("full_name").eq("id", quote.user_id).maybeSingle()).data?.full_name ?? "a rep";
  const jobNote = `Booked by the Field Sales app (sold by ${rep}). Customer picked ${slotLabel(quote.slot_start)}${crew ? ` with ${crew.name}` : ""}.${warning}`;

  let jobId: string;
  if (!isPlanQuote) {
    // One-off job at the picked time.
    const res = await jobberGql<any>(
      `mutation($input: JobCreateAttributes!) { jobCreate(input: $input) { job { id jobNumber } userErrors { message } } }`,
      {
        input: {
          quoteId: jobberQuoteId,
          ...(quote.jobber_property_id ? { propertyId: quote.jobber_property_id } : {}),
          ...(title ? { title } : {}),
          lineItems,
          timeframe: { startAt: date },
          scheduling: { createVisits: true, notifyTeam: false, assignedTo, startTime: localTime(quote.slot_start), endTime: localTime(quote.slot_end) },
          invoicing: { invoicingType: "FIXED_PRICE", invoicingSchedule: "ON_COMPLETION" },
        },
      },
    );
    const errs = res.jobCreate?.userErrors ?? [];
    if (errs.length) throw new Error(errs.map((e: any) => e.message).join("; "));
    jobId = res.jobCreate.job.id;
    await db.from("quotes").update({ jobber_job_id: jobId, booked_at: new Date().toISOString(), booking_note: `Booked for ${slotLabel(quote.slot_start)}.${warning}`, status: "converted" }).eq("id", quote.id);
  } else {
    // Recurring plan job, matching the existing plan jobs.
    const months = PLAN_MONTHS[quote.plan] ?? 3;
    const start = hasFirstVisitQuote ? addMonths(date, months) : date;
    const res = await jobberGql<any>(
      `mutation($input: JobCreateAttributes!) { jobCreate(input: $input) {
        job { id jobNumber visits(first: 1) { nodes { id } } } userErrors { message } } }`,
      {
        input: {
          quoteId: jobberQuoteId,
          ...(quote.jobber_property_id ? { propertyId: quote.jobber_property_id } : {}),
          ...(title ? { title } : {}),
          lineItems,
          timeframe: { startAt: start, durationUnits: "YEARS", durationValue: 5 },
          scheduling: { createVisits: true, notifyTeam: false, recurrence: planRule(start, months) },
          invoicing: { invoicingType: "VISIT_BASED", invoicingSchedule: "PER_VISIT" },
        },
      },
    );
    const errs = res.jobCreate?.userErrors ?? [];
    if (errs.length) throw new Error(errs.map((e: any) => e.message).join("; "));
    jobId = res.jobCreate.job.id;
    const firstVisit = res.jobCreate.job.visits?.nodes?.[0]?.id;
    // Windows-only plan: its first visit is the one the customer picked.
    if (!hasFirstVisitQuote && firstVisit) {
      await jobberGql(
        `mutation($id: EncodedId!, $input: VisitEditScheduleInput!) { visitEditSchedule(id: $id, input: $input) { userErrors { message } } }`,
        {
          id: firstVisit,
          input: {
            startAt: { date, time: localTime(quote.slot_start), timezone: TZ },
            endAt: { date, time: localTime(quote.slot_end), timezone: TZ },
          },
        },
      ).catch(() => undefined);
      if (assignedTo.length) {
        await jobberGql(
          `mutation($id: EncodedId!, $input: VisitEditAssignedUsersInput!) { visitEditAssignedUsers(visitId: $id, input: $input) { userErrors { message } } }`,
          { id: firstVisit, input: { assignedUserIds: assignedTo } },
        ).catch(() => undefined);
      }
    }
    await db
      .from("quotes")
      .update({
        jobber_plan_job_id: jobId,
        booked_at: new Date().toISOString(),
        plan_status: "converted",
        booking_note: hasFirstVisitQuote ? `Plan booked, starting ${start}.` : `Plan booked; first visit ${slotLabel(quote.slot_start)}.${warning}`,
      })
      .eq("id", quote.id);
  }

  await jobberGql(
    `mutation($jobId: EncodedId!, $input: JobCreateNoteInput!) { jobCreateNote(jobId: $jobId, input: $input) { userErrors { message } } }`,
    { jobId, input: { message: jobNote, pinned: true } },
  ).catch(() => undefined);
  await markScheduleStale();
  return "booked";
}

