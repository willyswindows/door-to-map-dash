// Commission rules for D2D reps (shared by the app and the server that builds invoices).
//
// One-time jobs:  quoted + approved the same day = "on the spot" (20%), approved later = "office" (15%).
// Plans:          same split, on the plan's first-year value (rates set separately in commission_settings).
// Leads:          job found but not quoted by the rep (metal roofs etc), booked by the office = 10%.
// Earned when the customer approves; cancellations after payout come back as chargebacks.
import { PLANS, type PlanType } from "@/lib/pricing";
import { localDate } from "@/lib/schedule";

export type CommissionSettings = {
  one_time_spot: number;
  one_time_office: number;
  plan_spot: number;
  plan_office: number;
  lead_rate: number;
};

export const DEFAULT_SETTINGS: CommissionSettings = {
  one_time_spot: 20,
  one_time_office: 15,
  plan_spot: 20,
  plan_office: 15,
  lead_rate: 10,
};

export type CommissionType = "spot" | "office" | "lead" | "adjustment";

export const TYPE_LABEL: Record<CommissionType, string> = {
  spot: "On the spot",
  office: "Booked by office",
  lead: "Lead",
  adjustment: "Adjustment",
};

export type CommissionQuote = {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string | null;
  address: string | null;
  plan: string;
  status: string;
  plan_status: string | null;
  created_at: string;
  approved_at: string | null;
  lost_at: string | null;
  jobber_quote_id: string | null;
  jobber_plan_quote_id: string | null;
  first_visit_subtotal: number;
  recurring_visit_subtotal: number | null;
  annual_subtotal: number;
  jobber_subtotal: number | null;
  jobber_plan_subtotal: number | null;
  commission_type: string | null;
  commission_override: number | null;
  commission_note: string | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
};

export type CommissionLead = {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string | null;
  address: string | null;
  description: string;
  status: string;
  job_value: number | null;
  booked_at: string | null;
};

export type CommissionAdjustment = {
  id: string;
  user_id: string;
  amount: number;
  reason: string;
  quote_id: string | null;
  occurred_at: string;
};

export type CommissionLine = {
  key: string; // "q:<id>" | "l:<id>" | "a:<id>" — what an invoice records as paid
  userId: string;
  date: string; // ISO time it was earned
  customer: string;
  detail: string;
  type: CommissionType;
  rate: number | null;
  base: number | null;
  amount: number;
  quoteId?: string;
  leadId?: string;
  /** Approved, then cancelled (archived in Jobber) afterwards. */
  cancelled?: boolean;
  overridden?: boolean;
};

export const round2 = (n: number) => Math.round(n * 100) / 100;
const won = (s: string | null | undefined) => s === "approved" || s === "converted";
const name = (f: string, l: string | null) => `${f}${l ? ` ${l}` : ""}`.trim();
const city = (addr: string | null) => addr?.split(",")[1]?.trim() ?? "";
export const money = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function quoteLine(q: CommissionQuote, s: CommissionSettings): CommissionLine | null {
  if (!q.approved_at || q.commission_type === "none") return null;
  const isPlan = q.plan !== "one_time" && won(q.plan_status);
  if (!isPlan && !won(q.status)) return null;

  let base: number;
  let detail: string;
  if (isPlan) {
    const visits = PLANS[q.plan as PlanType]?.visitsPerYear ?? 1;
    const perVisit = q.jobber_plan_subtotal ?? q.recurring_visit_subtotal ?? 0;
    if (q.jobber_quote_id) {
      const first = q.jobber_subtotal ?? q.first_visit_subtotal;
      base = q.jobber_plan_subtotal != null || q.jobber_subtotal != null ? first + perVisit * (visits - 1) : q.annual_subtotal;
    } else {
      base = q.jobber_plan_subtotal != null ? perVisit * visits : q.annual_subtotal;
    }
    detail = `${PLANS[q.plan as PlanType]?.label ?? "Plan"} · first year`;
  } else {
    base = q.jobber_subtotal ?? q.first_visit_subtotal;
    detail = q.plan === "one_time" ? "One-time clean" : "First visit only (plan not signed)";
  }
  base = round2(base);

  const sameDay = localDate(new Date(q.created_at)) === localDate(new Date(q.approved_at));
  const type: "spot" | "office" = q.commission_type === "spot" || q.commission_type === "office" ? q.commission_type : sameDay ? "spot" : "office";
  const rate = isPlan ? (type === "spot" ? s.plan_spot : s.plan_office) : type === "spot" ? s.one_time_spot : s.one_time_office;
  const amount = q.commission_override != null ? Number(q.commission_override) : round2((base * rate) / 100);
  const where = city(q.address);
  return {
    key: `q:${q.id}`,
    userId: q.user_id,
    date: q.approved_at,
    customer: name(q.first_name, q.last_name),
    detail: [detail, where, q.commission_note, q.cancelled_at ? (q.cancel_reason ?? "Cancelled") : null].filter(Boolean).join(" · "),
    type,
    rate: q.commission_override != null ? null : rate,
    base,
    amount,
    quoteId: q.id,
    cancelled: !!q.cancelled_at || (!!q.lost_at && q.lost_at > q.approved_at),
    overridden: q.commission_type != null || q.commission_override != null,
  };
}

export function leadLine(l: CommissionLead, s: CommissionSettings): CommissionLine | null {
  if (l.status !== "booked" || l.job_value == null || !l.booked_at) return null;
  const base = round2(Number(l.job_value));
  return {
    key: `l:${l.id}`,
    userId: l.user_id,
    date: l.booked_at,
    customer: name(l.first_name, l.last_name),
    detail: ["Lead: " + l.description, city(l.address)].filter(Boolean).join(" · "),
    type: "lead",
    rate: s.lead_rate,
    base,
    amount: round2((base * s.lead_rate) / 100),
    leadId: l.id,
  };
}

export function adjustmentLine(a: CommissionAdjustment): CommissionLine {
  return {
    key: `a:${a.id}`,
    userId: a.user_id,
    date: a.occurred_at,
    customer: a.amount < 0 ? "Chargeback" : "Adjustment",
    detail: a.reason,
    type: "adjustment",
    rate: null,
    base: null,
    amount: round2(Number(a.amount)),
    quoteId: a.quote_id ?? undefined,
  };
}

export type RepRates = Partial<Record<keyof CommissionSettings, number | null>>;

/** Company rates with this rep's own rates on top (blank = company default). */
export function ratesFor(s: CommissionSettings, own?: RepRates | null): CommissionSettings {
  const out = { ...s };
  if (own) for (const k of Object.keys(out) as (keyof CommissionSettings)[]) if (own[k] != null) out[k] = Number(own[k]);
  return out;
}

export function allLines(
  quotes: CommissionQuote[],
  leads: CommissionLead[],
  adjustments: CommissionAdjustment[],
  s: CommissionSettings,
  repRates?: Map<string, RepRates>,
): CommissionLine[] {
  const r = (userId: string) => ratesFor(s, repRates?.get(userId));
  return [
    ...quotes.map((q) => quoteLine(q, r(q.user_id))),
    ...leads.map((l) => leadLine(l, r(l.user_id))),
    ...adjustments.map(adjustmentLine),
  ]
    .filter((x): x is CommissionLine => !!x)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Pay periods: 14 days, Sunday → Saturday (e.g. Sep 27 – Oct 10, 2026). ----------
const ANCHOR = "2026-09-27";
const DAY = 86_400_000;
const utcDay = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type PayPeriod = { start: string; end: string };

export function periodOf(date: string): PayPeriod {
  const n = Math.floor((utcDay(date) - utcDay(ANCHOR)) / (14 * DAY));
  const start = utcDay(ANCHOR) + n * 14 * DAY;
  return { start: ymd(start), end: ymd(start + 13 * DAY) };
}

export function shiftPeriod(p: PayPeriod, by: number): PayPeriod {
  return periodOf(ymd(utcDay(p.start) + by * 14 * DAY));
}

export const todayLocal = () => localDate(new Date());
export const earnedOn = (line: CommissionLine) => localDate(new Date(line.date));

export function periodLabel(p: PayPeriod) {
  const f = (d: string) => new Date(utcDay(d)).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${f(p.start)} – ${f(p.end)}, ${p.end.slice(0, 4)}`;
}

/** Invoice can go out from the period's last day (Saturday) on. */
export const canInvoice = (p: PayPeriod) => todayLocal() >= p.end;

/**
 * What a rep's invoice for this period contains: everything earned up to the period end that no
 * earlier invoice paid. Cancelled sales that were never paid simply drop off.
 */
export function statement(lines: CommissionLine[], p: PayPeriod, invoicedKeys: Set<string>) {
  const open = lines.filter((l) => earnedOn(l) <= p.end && !invoicedKeys.has(l.key));
  const paying = open.filter((l) => l.type !== "adjustment" && !l.cancelled);
  const chargebacks = open.filter((l) => l.type === "adjustment");
  const droppedCancelled = open.filter((l) => l.type !== "adjustment" && l.cancelled);
  const subtotal = round2([...paying, ...chargebacks].reduce((a, l) => a + l.amount, 0));
  return { paying, chargebacks, droppedCancelled, subtotal };
}

export const GST_RATE = 0.05;
export function invoiceTotals(subtotal: number, gstNumber: string | null | undefined) {
  const gst = gstNumber?.trim() && subtotal > 0 ? round2(subtotal * GST_RATE) : 0;
  return { subtotal, gst, total: round2(subtotal + gst) };
}

/** Invoiced sales whose quote was later archived — candidates for a chargeback. */
export function needsChargeback(lines: CommissionLine[], invoicedKeys: Set<string>, adjustments: CommissionAdjustment[]) {
  const charged = new Set(adjustments.map((a) => a.quote_id).filter(Boolean));
  return lines.filter((l) => l.cancelled && invoicedKeys.has(l.key) && l.quoteId && !charged.has(l.quoteId));
}

export const INVOICE_TO = "info@willyswindows.ca";

// ---------- GST small-supplier limit ----------
// CRA: a rep stops being a small supplier once their taxable sales pass $30,000 in one calendar quarter or
// over four consecutive calendar quarters. We track this calendar year AND the current + previous 3 quarters
// (only what they invoice us; other income of theirs counts too, so this is a floor).
export const GST_LIMIT = 30_000;
export const GST_WARN = 25_000;

const quarterStart = (date: string) => `${date.slice(0, 4)}-${String(Math.floor((+date.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
function addQuarters(qStart: string, n: number) {
  const m = +qStart.slice(0, 4) * 12 + (+qStart.slice(5, 7) - 1) + n * 3;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`;
}

export function gstStatus(invoices: { period_end: string; subtotal: number }[], today = todayLocal(), pending = 0) {
  const year = today.slice(0, 4);
  const since = addQuarters(quarterStart(today), -3);
  const yearTotal = round2(invoices.filter((i) => i.period_end.startsWith(year)).reduce((a, i) => a + Number(i.subtotal), 0));
  const rollingTotal = round2(invoices.filter((i) => i.period_end >= since).reduce((a, i) => a + Number(i.subtotal), 0));
  const highest = Math.max(yearTotal, rollingTotal) + pending;
  return { yearTotal, rollingTotal, since, over: highest > GST_LIMIT, near: highest >= GST_WARN };
}
