import { createServerFn } from "@tanstack/react-start";
import { adminDb, isAdmin, requireUser } from "@/lib/jobber.server";
import { sendGmail } from "@/lib/google.server";
import {
  allLines,
  canInvoice,
  gstStatus,
  GST_LIMIT,
  DEFAULT_SETTINGS,
  INVOICE_TO,
  invoiceTotals,
  money,
  periodLabel,
  periodOf,
  statement,
  todayLocal,
  type CommissionLine,
  type CommissionSettings,
} from "@/lib/commission";
import { buildInvoicePdf, toBase64, type InvoiceData } from "@/lib/invoice-pdf";

export const QUOTE_COMMISSION_COLUMNS =
  "id, user_id, first_name, last_name, address, plan, status, plan_status, created_at, approved_at, lost_at, jobber_quote_id, jobber_plan_quote_id, first_visit_subtotal, recurring_visit_subtotal, annual_subtotal, jobber_subtotal, jobber_plan_subtotal, commission_type, commission_override, commission_note, cancelled_at, cancel_reason";
export const LEAD_COMMISSION_COLUMNS = "id, user_id, first_name, last_name, address, description, status, job_value, booked_at";
export const ADJUSTMENT_COLUMNS = "id, user_id, amount, reason, quote_id, occurred_at";

export const BILL_TO = ["Willy's Window Washing", "35769 Marshall Rd", "Abbotsford, BC", INVOICE_TO];

export async function repLines(userId: string) {
  const db = adminDb();
  const [q, l, a, s, inv, rr] = await Promise.all([
    db.from("quotes").select(QUOTE_COMMISSION_COLUMNS).eq("user_id", userId).not("approved_at", "is", null),
    db.from("leads").select(LEAD_COMMISSION_COLUMNS).eq("user_id", userId).eq("status", "booked"),
    db.from("commission_adjustments").select(ADJUSTMENT_COLUMNS).eq("user_id", userId),
    db.from("commission_settings").select("*").eq("id", 1).maybeSingle(),
    db.from("commission_invoices").select("period_start, period_end, subtotal, lines").eq("user_id", userId),
    db.from("rep_commission_rates").select("*").eq("user_id", userId).maybeSingle(),
  ]);
  const settings = (s.data as CommissionSettings | null) ?? DEFAULT_SETTINGS;
  const rates = new Map(rr.data ? [[userId, rr.data as never]] : []);
  const lines = allLines((q.data ?? []) as never, (l.data ?? []) as never, (a.data ?? []) as never, settings, rates);
  const invoicedKeys = new Set<string>();
  for (const i of inv.data ?? []) for (const line of (i.lines as CommissionLine[]) ?? []) invoicedKeys.add(line.key);
  return { lines, invoicedKeys, invoices: inv.data ?? [] };
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0]!.toUpperCase())
      .join("")
      .replace(/[^A-Z]/g, "")
      .slice(0, 3) || "REP"
  );
}

/** Rep presses "Send invoice": builds the PDF from server-side numbers and emails it to the office. */
export const sendInvoiceFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): { accessToken: string; periodStart: string } => {
    const v = input as { accessToken?: unknown; periodStart?: unknown };
    if (typeof v?.accessToken !== "string" || typeof v?.periodStart !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.periodStart))
      throw new Error("Bad request");
    return { accessToken: v.accessToken, periodStart: v.periodStart };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string; number?: string; total?: number }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      const db = adminDb();
      const period = periodOf(data.periodStart);
      if (!canInvoice(period)) return { ok: false, error: `You can send this invoice on ${period.end} (the last day of the pay period).` };

      const [{ data: prof }, { data: who }] = await Promise.all([
        db.from("rep_invoice_profiles").select("legal_name, address, gst_number").eq("user_id", user.id).maybeSingle(),
        db.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle(),
      ]);
      if (!prof?.legal_name?.trim()) return { ok: false, error: "Add your invoice details (legal name and address) first." };

      const { lines, invoicedKeys, invoices } = await repLines(user.id);
      if (invoices.some((i) => i.period_start === period.start)) return { ok: false, error: "You already sent the invoice for this pay period." };
      const st = statement(lines, period, invoicedKeys);
      if (!st.paying.length && !st.chargebacks.length) return { ok: false, error: "Nothing to invoice for this pay period." };
      const gst = gstStatus(invoices as never, todayLocal(), st.subtotal);
      if (gst.over && !prof.gst_number?.trim()) {
        return {
          ok: false,
          error: `This invoice takes you past the $${GST_LIMIT.toLocaleString()} GST small-supplier limit (${money(Math.max(gst.yearTotal, gst.rollingTotal) + st.subtotal)} invoiced). Register for a GST number with CRA, add it to your invoice details, and send again — 5% GST will be added.`,
        };
      }
      const totals = invoiceTotals(st.subtotal, prof.gst_number);
      // Running count per rep per year: JT-2027001, JT-2027002, …
      const year = period.end.slice(0, 4);
      const seq = invoices.filter((i) => i.period_end.startsWith(year)).length + 1;
      const number = `${initials(prof.legal_name)}-${year}${String(seq).padStart(3, "0")}`;
      const repEmail = who?.email ?? user.email ?? "";

      // Record first: the unique (rep, period) row stops a double tap from sending twice.
      const { data: row, error: insErr } = await db
        .from("commission_invoices")
        .insert({
          user_id: user.id,
          invoice_number: number,
          period_start: period.start,
          period_end: period.end,
          lines: [...st.paying, ...st.chargebacks] as never,
          subtotal: totals.subtotal,
          gst: totals.gst,
          total: totals.total,
          sent_to: INVOICE_TO,
        })
        .select("id")
        .single();
      if (insErr || !row) return { ok: false, error: insErr?.code === "23505" ? "You already sent the invoice for this pay period." : "Couldn't save the invoice. Try again." };

      try {
        const invoice: InvoiceData = {
          number,
          date: todayLocal(),
          period,
          rep: { legalName: prof.legal_name, address: prof.address, email: repEmail, gstNumber: prof.gst_number },
          billTo: BILL_TO,
          paying: st.paying,
          chargebacks: st.chargebacks,
          ...totals,
        };
        const pdf = await buildInvoicePdf(invoice);
        const label = periodLabel(period);
        const summary = `${st.paying.length} sale${st.paying.length === 1 ? "" : "s"}${st.chargebacks.length ? `, ${st.chargebacks.length} chargeback/adjustment${st.chargebacks.length === 1 ? "" : "s"}` : ""}`;
        await sendGmail({
          to: INVOICE_TO,
          cc: repEmail || undefined,
          fromName: `${prof.legal_name} via Field Sales`,
          subject: `Commission invoice ${number} — ${prof.legal_name} — ${label}`,
          text: `Invoice ${number} from ${prof.legal_name} for ${label}.\n${summary}.\nTotal due: ${money(totals.total)}\n\nPDF attached.`,
          html: `<p>Invoice <b>${number}</b> from <b>${prof.legal_name}</b> for ${label}.</p><p>${summary}.<br>Total due: <b>${money(totals.total)}</b></p><p>PDF attached.</p>`,
          attachments: [{ filename: `Invoice ${number}.pdf`, mimeType: "application/pdf", base64: toBase64(pdf) }],
        });
      } catch (e) {
        await db.from("commission_invoices").delete().eq("id", row.id);
        return { ok: false, error: `Couldn't email the invoice: ${e instanceof Error ? e.message : e}` };
      }
      return { ok: true, number, total: totals.total };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

/** A copy of a sent invoice's PDF (rep: own; admin: any). */
export const invoicePdfFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): { accessToken: string; invoiceId: string } => {
    const v = input as { accessToken?: unknown; invoiceId?: unknown };
    if (typeof v?.accessToken !== "string" || typeof v?.invoiceId !== "string") throw new Error("Bad request");
    return { accessToken: v.accessToken, invoiceId: v.invoiceId };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; base64?: string; filename?: string; error?: string }> => {
    try {
      const { db } = await requireUser(data.accessToken);
      // Read through the user's own client so RLS decides who can see it.
      const { data: inv } = await db.from("commission_invoices").select("*").eq("id", data.invoiceId).maybeSingle();
      if (!inv) return { ok: false, error: "Invoice not found." };
      const admin = adminDb();
      const [{ data: prof }, { data: who }] = await Promise.all([
        admin.from("rep_invoice_profiles").select("legal_name, address, gst_number").eq("user_id", inv.user_id).maybeSingle(),
        admin.from("profiles").select("full_name, email").eq("id", inv.user_id).maybeSingle(),
      ]);
      const lines = (inv.lines as CommissionLine[]) ?? [];
      const pdf = await buildInvoicePdf({
        number: inv.invoice_number,
        date: inv.sent_at.slice(0, 10),
        period: { start: inv.period_start, end: inv.period_end },
        rep: {
          legalName: prof?.legal_name ?? who?.full_name ?? "Rep",
          address: prof?.address ?? null,
          email: who?.email ?? "",
          gstNumber: Number(inv.gst) > 0 ? (prof?.gst_number ?? null) : null,
        },
        billTo: BILL_TO,
        paying: lines.filter((l) => l.type !== "adjustment"),
        chargebacks: lines.filter((l) => l.type === "adjustment"),
        subtotal: Number(inv.subtotal),
        gst: Number(inv.gst),
        total: Number(inv.total),
      });
      return { ok: true, base64: toBase64(pdf), filename: `Invoice ${inv.invoice_number}.pdf` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

/** Admin just recorded a chargeback/adjustment or booked a lead: email the rep. */
export const notifyRepFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown): { accessToken: string; kind: "adjustment" | "lead"; id: string } => {
    const v = input as { accessToken?: unknown; kind?: unknown; id?: unknown };
    if (typeof v?.accessToken !== "string" || (v.kind !== "adjustment" && v.kind !== "lead") || typeof v.id !== "string") throw new Error("Bad request");
    return { accessToken: v.accessToken, kind: v.kind, id: v.id };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      if (!(await isAdmin(user.id))) return { ok: false, error: "Admins only" };
      const { notifyAdjustment, notifyLeadBooked } = await import("@/lib/notify.server");
      if (data.kind === "adjustment") await notifyAdjustment(data.id);
      else await notifyLeadBooked(data.id);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
