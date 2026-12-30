// Emails to reps (from the connected Google Workspace account). Never throws: a failed email
// must not break booking, syncing or an admin action.
import { adminDb } from "@/lib/jobber.server";
import { sendGmail } from "@/lib/google.server";
import { DEFAULT_SETTINGS, leadLine, money, quoteLine, ratesFor, TYPE_LABEL, type CommissionSettings } from "@/lib/commission";

const APP_URL = "https://door-to-map-dash.willy-c46.workers.dev/activity?tab=pay";

async function repAndRates(userId: string) {
  const db = adminDb();
  const [{ data: rep }, { data: s }, { data: own }] = await Promise.all([
    db.from("profiles").select("full_name, email").eq("id", userId).maybeSingle(),
    db.from("commission_settings").select("*").eq("id", 1).maybeSingle(),
    db.from("rep_commission_rates").select("*").eq("user_id", userId).maybeSingle(),
  ]);
  return { rep, rates: ratesFor((s as CommissionSettings | null) ?? DEFAULT_SETTINGS, own as never) };
}

async function mail(to: string | null | undefined, subject: string, lines: string[]) {
  if (!to) return;
  try {
    const text = [...lines, "", `See your commission: ${APP_URL}`].join("\n");
    const html = `${lines.map((l) => `<p>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("")}<p><a href="${APP_URL}">See your commission</a></p>`;
    await sendGmail({ to, subject, text, html, fromName: "Willy's Field Sales" });
  } catch (e) {
    console.error(`Rep email "${subject}" failed:`, e);
  }
}

/** A rep's quote was approved. */
export async function notifySale(quoteId: string) {
  try {
    const { data: q } = await adminDb()
      .from("quotes")
      .select(
        "id, user_id, first_name, last_name, address, plan, status, plan_status, created_at, approved_at, lost_at, jobber_quote_id, jobber_plan_quote_id, first_visit_subtotal, recurring_visit_subtotal, annual_subtotal, jobber_subtotal, jobber_plan_subtotal, commission_type, commission_override, commission_note, cancelled_at, cancel_reason",
      )
      .eq("id", quoteId)
      .maybeSingle();
    if (!q) return;
    const { rep, rates } = await repAndRates(q.user_id);
    const line = quoteLine(q as never, rates);
    if (!line) return;
    await mail(rep?.email, `Sold: ${line.customer} — ${money(line.amount)} commission`, [
      `Nice work${rep?.full_name ? `, ${rep.full_name.split(" ")[0]}` : ""}! ${line.customer} approved their quote.`,
      `${line.detail}. Sale ${money(line.base ?? 0)}.`,
      `Your commission: ${money(line.amount)} (${TYPE_LABEL[line.type]}${line.rate != null ? ` ${line.rate}%` : ""}). It goes on your invoice for this pay period.`,
    ]);
  } catch (e) {
    console.error("notifySale failed:", e);
  }
}

/** Admin added a chargeback (negative) or extra pay (positive). */
export async function notifyAdjustment(adjustmentId: string) {
  const { data: a } = await adminDb().from("commission_adjustments").select("user_id, amount, reason").eq("id", adjustmentId).maybeSingle();
  if (!a) return;
  const { rep } = await repAndRates(a.user_id);
  const n = Number(a.amount);
  if (n < 0) {
    await mail(rep?.email, `Chargeback: ${money(n)} — ${a.reason}`, [
      `A chargeback of ${money(Math.abs(n))} was added to your commission.`,
      `Reason: ${a.reason}`,
      `When a customer cancels after commission was paid, it comes off your next invoice. It will show under Chargebacks when you send it.`,
    ]);
  } else {
    await mail(rep?.email, `Commission added: ${money(n)} — ${a.reason}`, [
      `${money(n)} was added to your commission.`,
      `Reason: ${a.reason}`,
      `It will be on your next invoice.`,
    ]);
  }
}

/** Office booked a lead the rep logged. */
export async function notifyLeadBooked(leadId: string) {
  const { data: l } = await adminDb()
    .from("leads")
    .select("id, user_id, first_name, last_name, address, description, status, job_value, booked_at")
    .eq("id", leadId)
    .maybeSingle();
  if (!l) return;
  const { rep, rates } = await repAndRates(l.user_id);
  const line = leadLine(l as never, rates);
  if (!line) return;
  await mail(rep?.email, `Lead booked: ${line.customer} — ${money(line.amount)} commission`, [
    `Your lead ${line.customer} booked: ${l.description}.`,
    `Job ${money(line.base ?? 0)}. Your commission: ${money(line.amount)} (lead ${line.rate}%).`,
  ]);
}
