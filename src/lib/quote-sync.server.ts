import { adminDb, jobberGql } from "@/lib/jobber.server";

export const JOBBER_STATUS_MAP: Record<string, string> = {
  awaiting_response: "sent",
  approved: "approved",
  converted: "converted",
  changes_requested: "sent",
  archived: "lost",
};

type Snapshot = { status?: string; sentAt: string | null; viewedAt: string | null; transitionedAt: string | null; preTax: number | null; jobIds: string[] };

async function fetchQuote(id: string): Promise<Snapshot | null> {
  const r = await jobberGql<any>(
    `query($id: EncodedId!) { quote(id: $id) { quoteStatus sentAt transitionedAt clientHubViewedAt amounts { total taxAmount } jobs(first: 5) { nodes { id } } } }`,
    { id },
  );
  const q = r.quote;
  if (!q) return null;
  const total = Number(q.amounts?.total);
  const tax = Number(q.amounts?.taxAmount ?? 0);
  return {
    status: JOBBER_STATUS_MAP[String(q.quoteStatus ?? "").toLowerCase()],
    sentAt: q.sentAt ?? null,
    viewedAt: q.clientHubViewedAt ?? null,
    transitionedAt: q.transitionedAt ?? null,
    preTax: Number.isFinite(total) ? Math.round((total - tax) * 100) / 100 : null,
    jobIds: (q.jobs?.nodes ?? []).map((j: { id: string }) => j.id),
  };
}

const won = (s?: string | null) => s === "approved" || s === "converted";

/**
 * Pulls status, sent/viewed/approved times and the pre-tax amount from Jobber for one app quote row.
 * The sale moment is the approval of the plan quote for plans that have one, otherwise of the first quote.
 */
export async function refreshQuoteRow(row: {
  id: string;
  plan: string;
  status: string;
  plan_status: string | null;
  jobber_quote_id: string | null;
  jobber_plan_quote_id: string | null;
  jobber_job_id?: string | null;
  jobber_plan_job_id?: string | null;
  cancelled_at?: string | null;
  sent_at?: string | null;
  approved_at?: string | null;
  viewed_at?: string | null;
  lost_at?: string | null;
}): Promise<boolean> {
  const patch: Record<string, unknown> = {};
  const now = new Date().toISOString();
  const main = row.jobber_quote_id ? await fetchQuote(row.jobber_quote_id) : null;
  const plan = row.jobber_plan_quote_id ? await fetchQuote(row.jobber_plan_quote_id) : null;

  if (main) {
    if (main.status && main.status !== row.status) patch.status = main.status;
    if (main.preTax != null) patch.jobber_subtotal = main.preTax;
  }
  if (plan) {
    if (plan.status && plan.status !== row.plan_status) patch.plan_status = plan.status;
    if (plan.preTax != null) patch.jobber_plan_subtotal = plan.preTax;
  }
  const quotes = [main, plan].filter(Boolean) as Snapshot[];
  const firstOf = (xs: (string | null)[]) => xs.filter(Boolean).sort()[0] ?? null;

  const sent = firstOf(quotes.map((q) => q.sentAt));
  if (sent && !row.sent_at) patch.sent_at = sent;
  const viewed = firstOf(quotes.map((q) => q.viewedAt));
  if (viewed && !row.viewed_at) patch.viewed_at = viewed;

  // Which quote decides the sale: the plan quote if there is one, else the first-visit quote.
  // If a plan customer only approves the first visit, that still counts as a (one-time) sale.
  const decider = plan && won(plan.status) ? plan : main && won(main.status) ? main : null;
  if (decider && !row.approved_at) {
    patch.approved_at = decider.transitionedAt ?? now;
    patch.closed_at = patch.approved_at;
  }
  const lost = (plan ? plan.status === "lost" : true) && (main ? main.status === "lost" : true) && (main || plan);
  if (lost && !row.lost_at && !decider) patch.lost_at = firstOf(quotes.map((q) => q.transitionedAt)) ?? now;

  // Track the job made from the sale (also catches ones the office converted by hand),
  // and un-cancel if the office deleted the job and made a new one.
  if (decider && decider.jobIds.length) {
    const jobCol = decider === plan ? "jobber_plan_job_id" : "jobber_job_id";
    const current = (row as Record<string, unknown>)[jobCol] as string | null | undefined;
    if (!current || !decider.jobIds.includes(current)) patch[jobCol] = decider.jobIds[0];
    if (row.cancelled_at) {
      patch.cancelled_at = null;
      patch.cancel_reason = null;
    }
  }

  for (const k of Object.keys(patch)) if ((row as Record<string, unknown>)[k] === patch[k]) delete patch[k];
  if (!Object.keys(patch).length) return false;
  await adminDb().from("quotes").update(patch as never).eq("id", row.id);
  if (patch.approved_at && !row.approved_at) {
    const { notifySale } = await import("@/lib/notify.server");
    await notifySale(row.id);
  }
  return true;
}

/** JOB_DESTROY webhook: if the deleted job was a rep's sale and no other job replaced it, mark the sale cancelled. */
export async function handleJobDestroyed(jobId: string): Promise<string> {
  const db = adminDb();
  const { data } = await db
    .from("quotes")
    .select(QUOTE_SYNC_COLUMNS)
    .or(`jobber_job_id.eq.${jobId},jobber_plan_job_id.eq.${jobId}`)
    .limit(1);
  const row = data?.[0] as Parameters<typeof refreshQuoteRow>[0] | undefined;
  if (!row) return "not a Field Sales job";
  const quoteId = row.jobber_plan_job_id === jobId ? row.jobber_plan_quote_id : row.jobber_quote_id;
  const snap = quoteId ? await fetchQuote(quoteId).catch(() => null) : null;
  const others = (snap?.jobIds ?? []).filter((id) => id !== jobId);
  if (others.length) {
    await db.from("quotes").update({ [row.jobber_plan_job_id === jobId ? "jobber_plan_job_id" : "jobber_job_id"]: others[0] } as never).eq("id", row.id);
    return "replaced by another job";
  }
  if (!row.approved_at) return "not sold";
  await db.from("quotes").update({ cancelled_at: new Date().toISOString(), cancel_reason: "Job deleted in Jobber" } as never).eq("id", row.id);
  return "cancelled";
}

export const QUOTE_SYNC_COLUMNS =
  "id, plan, status, plan_status, jobber_quote_id, jobber_plan_quote_id, jobber_job_id, jobber_plan_job_id, cancelled_at, sent_at, approved_at, viewed_at, lost_at";

/** Webhook entry point: refresh whichever app quote this Jobber quote belongs to. */
export async function refreshByJobberQuoteId(jobberQuoteId: string): Promise<boolean> {
  const { data } = await adminDb()
    .from("quotes")
    .select(QUOTE_SYNC_COLUMNS)
    .or(`jobber_quote_id.eq.${jobberQuoteId},jobber_plan_quote_id.eq.${jobberQuoteId}`)
    .limit(1);
  const row = data?.[0];
  if (!row) return false;
  return refreshQuoteRow(row as never);
}
