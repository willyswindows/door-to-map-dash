import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { format } from "date-fns";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, FileCheck2, Lightbulb, Pencil, Plus, Send, Settings2 } from "lucide-react";
import {
  allLines,
  canInvoice,
  DEFAULT_SETTINGS,
  earnedOn,
  gstStatus,
  GST_LIMIT,
  INVOICE_TO,
  invoiceTotals,
  money,
  needsChargeback,
  periodLabel,
  periodOf,
  shiftPeriod,
  statement,
  todayLocal,
  TYPE_LABEL,
  type CommissionAdjustment,
  type CommissionLead,
  type CommissionLine,
  type CommissionQuote,
  type CommissionSettings,
  type PayPeriod,
  type RepRates,
  ratesFor,
} from "@/lib/commission";
import { ADJUSTMENT_COLUMNS, LEAD_COMMISSION_COLUMNS, QUOTE_COMMISSION_COLUMNS, invoicePdfFn, notifyRepFn, sendInvoiceFn } from "@/lib/commission.functions";

type Invoice = {
  id: string;
  user_id: string;
  invoice_number: string;
  period_start: string;
  period_end: string;
  lines: CommissionLine[];
  subtotal: number;
  gst: number;
  total: number;
  sent_at: string;
  paid_at: string | null;
};
type Lead = CommissionLead & { phone: string | null; email: string | null; created_at: string; jobber_job_number: string | null; office_note: string | null };
type InvoiceProfile = { legal_name: string; address: string | null; gst_number: string | null };

async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? "";
}

function useCommissionData() {
  const [state, setState] = useState<{
    loading: boolean;
    settings: CommissionSettings;
    quotes: CommissionQuote[];
    leads: Lead[];
    adjustments: CommissionAdjustment[];
    invoices: Invoice[];
    names: Map<string, string>;
    emails: Map<string, string>;
    profile: InvoiceProfile | null;
    repRates: Map<string, RepRates>;
  }>({
    loading: true,
    settings: DEFAULT_SETTINGS,
    quotes: [],
    leads: [],
    adjustments: [],
    invoices: [],
    names: new Map(),
    emails: new Map(),
    profile: null,
    repRates: new Map(),
  });
  const { user } = useAuth();

  const reload = useCallback(async () => {
    if (!user) return;
    const [s, q, l, a, inv, prof, mine, rr] = await Promise.all([
      supabase.from("commission_settings").select("*").eq("id", 1).maybeSingle(),
      supabase.from("quotes").select(QUOTE_COMMISSION_COLUMNS).not("approved_at", "is", null),
      supabase.from("leads").select(`${LEAD_COMMISSION_COLUMNS}, phone, email, created_at, jobber_job_number, office_note`).order("created_at", { ascending: false }),
      supabase.from("commission_adjustments").select(ADJUSTMENT_COLUMNS),
      supabase.from("commission_invoices").select("*").order("period_start", { ascending: false }),
      supabase.from("profiles").select("id, full_name, email"),
      supabase.from("rep_invoice_profiles").select("legal_name, address, gst_number").eq("user_id", user.id).maybeSingle(),
      supabase.from("rep_commission_rates").select("*"),
    ]);
    setState({
      loading: false,
      settings: (s.data as CommissionSettings | null) ?? DEFAULT_SETTINGS,
      quotes: (q.data ?? []) as CommissionQuote[],
      leads: (l.data ?? []) as Lead[],
      adjustments: (a.data ?? []) as CommissionAdjustment[],
      invoices: (inv.data ?? []) as unknown as Invoice[],
      names: new Map((prof.data ?? []).map((p) => [p.id, p.full_name || p.email.split("@")[0]])),
      emails: new Map((prof.data ?? []).map((p) => [p.id, p.email])),
      profile: (mine.data as InvoiceProfile | null) ?? null,
      repRates: new Map((rr.data ?? []).map((r) => [r.user_id, r as RepRates])),
    });
  }, [user]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const lines = useMemo(
    () => allLines(state.quotes, state.leads, state.adjustments, state.settings, state.repRates),
    [state.quotes, state.leads, state.adjustments, state.settings, state.repRates],
  );
  return { ...state, lines, reload };
}

export function Commissions() {
  const { user, isAdmin } = useAuth();
  const data = useCommissionData();
  const [rep, setRep] = useState<string>("overview");
  const [period, setPeriod] = useState<PayPeriod>(() => periodOf(todayLocal()));

  if (data.loading || !user) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-20 rounded-xl bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  const periodNav = (
    <div className="flex items-center justify-between rounded-xl border border-border bg-card px-2 py-1.5 mb-3">
      <Button variant="ghost" size="icon" onClick={() => setPeriod((p) => shiftPeriod(p, -1))} aria-label="Previous pay period">
        <ChevronLeft className="h-5 w-5" />
      </Button>
      <div className="text-center">
        <p className="text-sm font-semibold">{periodLabel(period)}</p>
        <p className="text-[11px] text-muted-foreground">
          {period.end < todayLocal() ? "Ended" : period.start > todayLocal() ? "Upcoming" : "Current pay period"} · invoice due{" "}
          {format(new Date(`${period.end}T12:00:00`), "EEE MMM d")}
        </p>
      </div>
      <Button variant="ghost" size="icon" onClick={() => setPeriod((p) => shiftPeriod(p, 1))} aria-label="Next pay period">
        <ChevronRight className="h-5 w-5" />
      </Button>
    </div>
  );

  if (!isAdmin) {
    return (
      <div>
        {periodNav}
        <RepPay userId={user.id} period={period} setPeriod={setPeriod} data={data} self />
      </div>
    );
  }

  const repIds = [...new Set([...data.lines.map((l) => l.userId), ...data.invoices.map((i) => i.user_id)])];
  return (
    <div>
      <Select value={rep} onValueChange={setRep}>
        <SelectTrigger className="h-10 mb-3">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="overview">All reps — overview</SelectItem>
          {[...data.names.entries()]
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([id, n]) => (
              <SelectItem key={id} value={id}>
                {n}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      {periodNav}
      {rep === "overview" ? (
        <AdminOverview repIds={repIds} period={period} data={data} onPick={setRep} />
      ) : (
        <RepPay userId={rep} period={period} setPeriod={setPeriod} data={data} self={rep === user.id} />
      )}
    </div>
  );
}

type Data = ReturnType<typeof useCommissionData>;

function invoicedKeysFor(invoices: Invoice[], userId: string) {
  const keys = new Set<string>();
  for (const i of invoices) if (i.user_id === userId) for (const l of i.lines ?? []) keys.add(l.key);
  return keys;
}

// ------------------------------------------------------------------ Admin overview
function AdminOverview({ repIds, period, data, onPick }: { repIds: string[]; period: PayPeriod; data: Data; onPick: (id: string) => void }) {
  const rows = repIds
    .map((id) => {
      const keys = invoicedKeysFor(data.invoices, id);
      const mine = data.lines.filter((l) => l.userId === id);
      const inv = data.invoices.find((i) => i.user_id === id && i.period_start === period.start);
      const st = statement(mine, period, keys);
      const earnedHere = mine.filter((l) => l.type !== "adjustment" && !l.cancelled && periodOf(earnedOn(l)).start === period.start);
      return {
        id,
        name: data.names.get(id) ?? "Rep",
        sales: earnedHere.length,
        sold: earnedHere.reduce((a, l) => a + (l.base ?? 0), 0),
        owing: inv ? Number(inv.total) : st.subtotal,
        inv,
        alerts: needsChargeback(mine, keys, data.adjustments).length,
        gst: gstStatus(data.invoices.filter((i) => i.user_id === id)),
        registered: data.invoices.some((i) => i.user_id === id && Number(i.gst) > 0),
      };
    })
    .filter((r) => r.sales || r.inv || r.owing || r.alerts)
    .sort((a, b) => b.owing - a.owing);

  const openLeads = data.leads.filter((l) => l.status === "open");
  const total = rows.reduce((a, r) => a + r.owing, 0);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between px-3 py-2.5 border-b border-border">
          <p className="text-sm font-semibold">Commission this period</p>
          <p className="text-sm font-bold tabular-nums">{money(total)}</p>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground p-4 text-center">No sales or invoices in this pay period.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id}>
                <button className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50" onClick={() => onPick(r.id)}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{r.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.sales} sale{r.sales === 1 ? "" : "s"} · {money(r.sold)} sold
                      {r.alerts ? <span className="text-red-600"> · {r.alerts} to charge back</span> : null}
                      {!r.registered && r.gst.near ? (
                        <span className={r.gst.over ? "text-red-600" : "text-amber-700"}>
                          {" "}· {money(Math.max(r.gst.yearTotal, r.gst.rollingTotal))} of $30k GST limit
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums">{money(r.owing)}</p>
                    <p className={cn("text-[11px]", r.inv?.paid_at ? "text-emerald-700" : r.inv ? "text-sky-700" : "text-muted-foreground")}>
                      {r.inv?.paid_at ? "Paid" : r.inv ? "Invoice received" : "Not invoiced"}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <LeadsQueue leads={openLeads} names={data.names} settings={data.settings} reload={data.reload} />
      <RatesEditor settings={data.settings} reload={data.reload} />
    </div>
  );
}

// ------------------------------------------------------------------ Rep pay view (rep's own, or admin looking at a rep)
function RepPay({
  userId,
  period,
  setPeriod,
  data,
  self,
}: {
  userId: string;
  period: PayPeriod;
  setPeriod: (p: PayPeriod) => void;
  data: Data;
  self: boolean;
}) {
  const { isAdmin } = useAuth();
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editProfile, setEditProfile] = useState(false);
  const [editing, setEditing] = useState<CommissionLine | null>(null);
  const [adjusting, setAdjusting] = useState<{ line?: CommissionLine } | null>(null);

  const mine = useMemo(() => data.lines.filter((l) => l.userId === userId), [data.lines, userId]);
  const keys = useMemo(() => invoicedKeysFor(data.invoices, userId), [data.invoices, userId]);
  const invoices = data.invoices.filter((i) => i.user_id === userId);
  const sent = invoices.find((i) => i.period_start === period.start);
  const st = useMemo(() => statement(mine, period, keys), [mine, period, keys]);
  const profile = self ? data.profile : null;
  const totals = invoiceTotals(st.subtotal, profile?.gst_number);
  const chargebackAlerts = isAdmin ? needsChargeback(mine, keys, data.adjustments) : [];
  const myLeads = data.leads.filter((l) => l.user_id === userId && l.status === "open");
  const gstInfo = gstStatus(invoices, todayLocal(), sent ? 0 : st.subtotal);
  const hasGst = self ? !!profile?.gst_number : invoices.some((i) => Number(i.gst) > 0);

  // Point the rep at an earlier period that still needs its invoice.
  const unsentEarlier = useMemo(() => {
    if (!self) return null;
    const cur = periodOf(todayLocal());
    for (let i = 1; i <= 6; i++) {
      const p = shiftPeriod(cur, -i);
      if (invoices.some((x) => x.period_start === p.start)) return null;
      const s = statement(mine, p, keys);
      if (s.paying.length || s.chargebacks.length) return p;
    }
    return null;
  }, [self, mine, keys, invoices]);

  const lines = sent ? sent.lines : [...st.paying, ...st.chargebacks];
  const paying = lines.filter((l) => l.type !== "adjustment");
  const charges = lines.filter((l) => l.type === "adjustment");

  const send = async () => {
    setSending(true);
    const res = await sendInvoiceFn({ data: { accessToken: await token(), periodStart: period.start } });
    setSending(false);
    setConfirmOpen(false);
    if (!res.ok) return toast.error(res.error ?? "Couldn't send the invoice");
    toast.success(`Invoice ${res.number} sent to ${INVOICE_TO}`);
    await data.reload();
  };

  const download = async (inv: Invoice) => {
    const res = await invoicePdfFn({ data: { accessToken: await token(), invoiceId: inv.id } });
    if (!res.ok || !res.base64) return toast.error(res.error ?? "Couldn't build the PDF");
    const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename ?? "invoice.pdf";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const markPaid = async (inv: Invoice, paid: boolean) => {
    const { error } = await supabase.from("commission_invoices").update({ paid_at: paid ? new Date().toISOString() : null }).eq("id", inv.id);
    if (error) return toast.error(error.message);
    await data.reload();
  };

  const ended = canInvoice(period);
  const future = period.start > todayLocal();

  return (
    <div className="space-y-4">
      {unsentEarlier && unsentEarlier.start !== period.start && (
        <button
          onClick={() => setPeriod(unsentEarlier)}
          className="w-full rounded-xl border border-amber-300 bg-amber-50 text-amber-900 p-3 text-left text-sm"
        >
          <span className="font-semibold">Invoice not sent for {periodLabel(unsentEarlier)}.</span> Tap to review and send it.
        </button>
      )}

      {chargebackAlerts.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-2">
          <p className="text-sm font-semibold text-red-800 flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4" /> Paid, then cancelled
          </p>
          {chargebackAlerts.map((l) => (
            <div key={l.key} className="flex items-center gap-2 text-sm">
              <span className="flex-1 min-w-0 truncate">
                {l.customer} · {money(l.amount)} paid
              </span>
              <Button size="sm" variant="destructive" onClick={() => setAdjusting({ line: l })}>
                Charge back
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Totals */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-baseline justify-between">
          <p className="text-sm text-muted-foreground">{sent ? "Invoiced" : future ? "Nothing yet" : ended ? "Ready to invoice" : "Earned so far"}</p>
          <p className="text-3xl font-bold tabular-nums">{money(sent ? Number(sent.total) : totals.total)}</p>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-lg bg-muted/60 py-1.5">
            <p className="font-semibold tabular-nums text-sm">{money(paying.reduce((a, l) => a + l.amount, 0))}</p>
            <p className="text-muted-foreground">{paying.length} paying</p>
          </div>
          <div className="rounded-lg bg-muted/60 py-1.5">
            <p className={cn("font-semibold tabular-nums text-sm", charges.length && "text-red-700")}>{money(charges.reduce((a, l) => a + l.amount, 0))}</p>
            <p className="text-muted-foreground">{charges.length} chargebacks</p>
          </div>
          <div className="rounded-lg bg-muted/60 py-1.5">
            <p className="font-semibold tabular-nums text-sm">{money(sent ? Number(sent.gst) : totals.gst)}</p>
            <p className="text-muted-foreground">GST</p>
          </div>
        </div>
      </div>

      <GstCard info={gstInfo} hasGst={hasGst} self={self} pending={sent ? 0 : st.subtotal} />
      <RepRatesCard userId={userId} name={data.names.get(userId) ?? "this rep"} data={data} editable={isAdmin} />

      <LineList
        title="Paying"
        empty="No approved sales in this pay period yet."
        lines={paying}
        period={period}
        onEdit={isAdmin && !sent ? setEditing : undefined}
      />
      {(charges.length > 0 || (isAdmin && !sent)) && (
        <LineList
          title="Chargebacks & adjustments"
          empty="None."
          lines={charges}
          period={period}
          action={isAdmin && !sent ? { label: "Add", onClick: () => setAdjusting({}) } : undefined}
        />
      )}
      {!sent && st.droppedCancelled.length > 0 && (
        <LineList title="Cancelled before payout (not paid)" empty="" lines={st.droppedCancelled} period={period} muted />
      )}

      {/* Invoice */}
      {self && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Your invoice</p>
            <Button variant="ghost" size="sm" onClick={() => setEditProfile(true)}>
              <Settings2 className="h-4 w-4 mr-1" /> Invoice details
            </Button>
          </div>
          {profile ? (
            <p className="text-xs text-muted-foreground">
              From {profile.legal_name}
              {profile.gst_number ? ` · GST # ${profile.gst_number} (5% GST added)` : " · no GST number (no GST charged)"}
            </p>
          ) : (
            <p className="text-xs text-amber-700">Add your legal name and address before you send your first invoice.</p>
          )}
          {sent ? (
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-5 w-5 text-emerald-600" />
              <p className="text-sm flex-1">
                Invoice {sent.invoice_number} sent {format(new Date(sent.sent_at), "MMM d")}
                {sent.paid_at ? ` · paid ${format(new Date(sent.paid_at), "MMM d")}` : ""}
              </p>
              <Button variant="outline" size="sm" onClick={() => void download(sent)}>
                <Download className="h-4 w-4 mr-1" /> PDF
              </Button>
            </div>
          ) : (
            <>
              <Button
                className="w-full h-11"
                disabled={!ended || !profile || (!st.paying.length && !st.chargebacks.length)}
                onClick={() => setConfirmOpen(true)}
              >
                <Send className="h-4 w-4 mr-2" /> Send invoice to the office
              </Button>
              <p className="text-[11px] text-muted-foreground text-center">
                {ended
                  ? `Emails a PDF to ${INVOICE_TO}, with a copy to you.`
                  : `You can send it from ${format(new Date(`${period.end}T12:00:00`), "EEEE, MMM d")}, the last day of the pay period.`}
              </p>
            </>
          )}
        </div>
      )}

      {/* Admin: this rep's invoice for the period */}
      {isAdmin && sent && (
        <div className="rounded-xl border border-border bg-card p-3 flex items-center gap-2">
          <p className="text-sm flex-1">
            Invoice {sent.invoice_number} · {money(Number(sent.total))}
            <span className="block text-xs text-muted-foreground">Received {format(new Date(sent.sent_at), "MMM d, h:mm a")}</span>
          </p>
          <Button variant="outline" size="sm" onClick={() => void download(sent)}>
            <Download className="h-4 w-4" />
          </Button>
          <Button size="sm" variant={sent.paid_at ? "secondary" : "default"} onClick={() => void markPaid(sent, !sent.paid_at)}>
            {sent.paid_at ? "Paid ✓" : "Mark paid"}
          </Button>
        </div>
      )}

      {self && myLeads.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-sm font-semibold mb-1 flex items-center gap-1.5">
            <Lightbulb className="h-4 w-4 text-amber-600" /> Leads with the office
          </p>
          <ul className="text-sm space-y-1">
            {myLeads.map((l) => (
              <li key={l.id} className="flex justify-between gap-2">
                <span className="truncate">
                  {l.first_name} {l.last_name ?? ""} · {l.description}
                </span>
                <span className="text-xs text-muted-foreground shrink-0">{format(new Date(l.created_at), "MMM d")}</span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground mt-1">You earn {data.settings.lead_rate}% when the office books one.</p>
        </div>
      )}

      {invoices.length > 0 && (
        <div className="rounded-xl border border-border bg-card">
          <p className="text-sm font-semibold px-3 pt-3 pb-1">Past invoices</p>
          <ul className="divide-y divide-border">
            {invoices.map((i) => (
              <li key={i.id} className="flex items-center gap-2 px-3 py-2">
                <button className="flex-1 text-left text-sm" onClick={() => setPeriod({ start: i.period_start, end: i.period_end })}>
                  {periodLabel({ start: i.period_start, end: i.period_end })}
                  <span className="block text-xs text-muted-foreground">
                    {i.invoice_number} · {i.paid_at ? "paid" : "sent"}
                  </span>
                </button>
                <span className="text-sm font-semibold tabular-nums">{money(Number(i.total))}</span>
                <Button variant="ghost" size="icon" onClick={() => void download(i)} aria-label="Download PDF">
                  <Download className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Confirm send */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send invoice for {money(totals.total)}?</DialogTitle>
            <DialogDescription>
              {st.paying.length} sale{st.paying.length === 1 ? "" : "s"}
              {st.chargebacks.length ? ` and ${st.chargebacks.length} chargeback${st.chargebacks.length === 1 ? "" : "s"}` : ""} for{" "}
              {periodLabel(period)}. A PDF goes to {INVOICE_TO} and a copy to you. You can only send one invoice per pay period.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={sending}>
              Cancel
            </Button>
            <Button onClick={() => void send()} disabled={sending}>
              {sending ? "Sending…" : "Send invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {self && <InvoiceProfileDialog open={editProfile} onClose={() => setEditProfile(false)} profile={profile} reload={data.reload} />}
      {editing && <LineEditDialog line={editing} onClose={() => setEditing(null)} data={data} />}
      {adjusting && (
        <AdjustmentDialog userId={userId} line={adjusting.line} onClose={() => setAdjusting(null)} reload={data.reload} />
      )}
    </div>
  );
}

function LineList({
  title,
  empty,
  lines,
  period,
  onEdit,
  action,
  muted,
}: {
  title: string;
  empty: string;
  lines: CommissionLine[];
  period: PayPeriod;
  onEdit?: (l: CommissionLine) => void;
  action?: { label: string; onClick: () => void };
  muted?: boolean;
}) {
  return (
    <div className={cn("rounded-xl border border-border bg-card", muted && "opacity-70")}>
      <div className="flex items-center justify-between px-3 pt-3 pb-1">
        <p className="text-sm font-semibold">{title}</p>
        {action && (
          <Button variant="ghost" size="sm" onClick={action.onClick}>
            <Plus className="h-4 w-4 mr-1" /> {action.label}
          </Button>
        )}
      </div>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground px-3 pb-3">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {lines.map((l) => {
            const carried = earnedOn(l) < period.start;
            return (
              <li key={l.key} className="flex gap-2 px-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">
                    {l.customer}
                    {carried && <span className="ml-1.5 text-[10px] font-semibold uppercase text-amber-700">carried over</span>}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">{l.detail}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {format(new Date(l.date), "MMM d")}
                    {l.type !== "adjustment" && (
                      <>
                        {" · "}
                        <span className={cn("font-medium", l.type === "spot" ? "text-emerald-700" : l.type === "lead" ? "text-amber-700" : "text-sky-700")}>
                          {TYPE_LABEL[l.type]}
                          {l.rate != null ? ` ${l.rate}%` : " (custom)"}
                        </span>
                        {l.base != null ? ` of ${money(l.base)}` : ""}
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-start gap-1">
                  <span className={cn("text-sm font-semibold tabular-nums", l.amount < 0 && "text-red-700")}>{money(l.amount)}</span>
                  {onEdit && l.quoteId && (
                    <button className="p-1 text-muted-foreground" onClick={() => onEdit(l)} aria-label="Edit commission">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Dialogs
function InvoiceProfileDialog({ open, onClose, profile, reload }: { open: boolean; onClose: () => void; profile: InvoiceProfile | null; reload: () => Promise<void> }) {
  const { user } = useAuth();
  const [legal, setLegal] = useState("");
  const [address, setAddress] = useState("");
  const [gst, setGst] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setLegal(profile?.legal_name ?? "");
    setAddress(profile?.address ?? "");
    setGst(profile?.gst_number ?? "");
  }, [open, profile]);
  const save = async () => {
    if (!user) return;
    if (!legal.trim()) return toast.error("Add your legal name (or business name).");
    if (!address.trim()) return toast.error("Add your mailing address.");
    setSaving(true);
    const { error } = await supabase
      .from("rep_invoice_profiles")
      .upsert({ user_id: user.id, legal_name: legal.trim(), address: address.trim(), gst_number: gst.trim() || null, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) return toast.error(error.message);
    await reload();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invoice details</DialogTitle>
          <DialogDescription>As a subcontractor, this is who the invoice is from. Only you and the office can see it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Legal name or business name</Label>
            <Input value={legal} onChange={(e) => setLegal(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Mailing address</Label>
            <Textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} placeholder="123 Main St, Abbotsford, BC V2S 1A1" />
          </div>
          <div className="space-y-1">
            <Label>GST number (only if you're registered)</Label>
            <Input value={gst} onChange={(e) => setGst(e.target.value)} placeholder="123456789 RT0001" />
            <p className="text-[11px] text-muted-foreground">With a GST number, 5% GST is added to your invoice.</p>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LineEditDialog({ line, onClose, data }: { line: CommissionLine; onClose: () => void; data: Data }) {
  const q = data.quotes.find((x) => x.id === line.quoteId);
  const [type, setType] = useState<string>(q?.commission_type ?? "auto");
  const [amount, setAmount] = useState(q?.commission_override != null ? String(q.commission_override) : "");
  const [note, setNote] = useState(q?.commission_note ?? "");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!q) return;
    const amt = amount.trim() ? Number(amount) : null;
    if (amt != null && !Number.isFinite(amt)) return toast.error("Amount must be a number.");
    setSaving(true);
    const { error } = await supabase
      .from("quotes")
      .update({ commission_type: type === "auto" ? null : type, commission_override: amt, commission_note: note.trim() || null })
      .eq("id", q.id);
    setSaving(false);
    if (error) return toast.error(error.message);
    await data.reload();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{line.customer}</DialogTitle>
          <DialogDescription>
            Sale {money(line.base ?? 0)}. Quote made {q ? format(new Date(q.created_at), "MMM d, h:mm a") : ""}, approved{" "}
            {q?.approved_at ? format(new Date(q.approved_at), "MMM d, h:mm a") : ""}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Commission type</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automatic (same day = on the spot)</SelectItem>
                <SelectItem value="spot">On the spot</SelectItem>
                <SelectItem value="office">Booked by office</SelectItem>
                <SelectItem value="none">No commission</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Custom amount (optional)</Label>
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Leave blank to use the rate" />
          </div>
          <div className="space-y-1">
            <Label>Note (shows on the invoice line)</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Split with Carter" />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AdjustmentDialog({ userId, line, onClose, reload }: { userId: string; line?: CommissionLine; onClose: () => void; reload: () => Promise<void> }) {
  const { user } = useAuth();
  const [kind, setKind] = useState<"chargeback" | "bonus">("chargeback");
  const [amount, setAmount] = useState(line ? String(line.amount) : "");
  const [reason, setReason] = useState(line ? `Cancelled: ${line.customer}` : "");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const n = Math.abs(Number(amount));
    if (!Number.isFinite(n) || n === 0) return toast.error("Enter an amount.");
    if (!reason.trim()) return toast.error("Add a reason.");
    setSaving(true);
    const { data: row, error } = await supabase
      .from("commission_adjustments")
      .insert({
        user_id: userId,
        amount: kind === "chargeback" ? -n : n,
        reason: reason.trim(),
        quote_id: line?.quoteId ?? null,
        created_by: user?.id ?? null,
      })
      .select("id")
      .single();
    setSaving(false);
    if (error) return toast.error(error.message);
    const sent = await notifyRepFn({ data: { accessToken: await token(), kind: "adjustment", id: row.id } }).catch(() => null);
    toast.success(sent?.ok ? "Saved. The rep was emailed." : "Saved (couldn't email the rep).");
    await reload();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{line ? "Charge back" : "Add chargeback or adjustment"}</DialogTitle>
          <DialogDescription>Comes off (or adds to) the rep's next invoice.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {!line && (
            <div className="flex gap-1 border border-border rounded-md p-0.5">
              <Button size="sm" variant={kind === "chargeback" ? "default" : "ghost"} className="flex-1" onClick={() => setKind("chargeback")}>
                Chargeback
              </Button>
              <Button size="sm" variant={kind === "bonus" ? "default" : "ghost"} className="flex-1" onClick={() => setKind("bonus")}>
                Add money
              </Button>
            </div>
          )}
          <div className="space-y-1">
            <Label>Amount</Label>
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
          </div>
          <div className="space-y-1">
            <Label>Reason</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Admin: leads + rates
function LeadsQueue({ leads, names, settings, reload }: { leads: Lead[]; names: Map<string, string>; settings: CommissionSettings; reload: () => Promise<void> }) {
  const [booking, setBooking] = useState<Lead | null>(null);
  const [value, setValue] = useState("");
  const [jobNo, setJobNo] = useState("");
  const markLost = async (l: Lead) => {
    const { error } = await supabase.from("leads").update({ status: "lost" }).eq("id", l.id);
    if (error) return toast.error(error.message);
    await reload();
  };
  const book = async () => {
    if (!booking) return;
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0) return toast.error("Enter the job's pre-tax value.");
    const { error } = await supabase
      .from("leads")
      .update({ status: "booked", job_value: v, jobber_job_number: jobNo.trim() || null, booked_at: new Date().toISOString() })
      .eq("id", booking.id);
    if (error) return toast.error(error.message);
    void notifyRepFn({ data: { accessToken: await token(), kind: "lead", id: booking.id } }).catch(() => null);
    setBooking(null);
    await reload();
  };
  return (
    <div className="rounded-xl border border-border bg-card">
      <p className="text-sm font-semibold px-3 pt-3 pb-1 flex items-center gap-1.5">
        <Lightbulb className="h-4 w-4 text-amber-600" /> Leads to quote ({leads.length})
      </p>
      {leads.length === 0 ? (
        <p className="text-sm text-muted-foreground px-3 pb-3">No open leads from reps.</p>
      ) : (
        <ul className="divide-y divide-border">
          {leads.map((l) => (
            <li key={l.id} className="px-3 py-2.5 space-y-1">
              <p className="text-sm font-medium">
                {l.first_name} {l.last_name ?? ""} <span className="text-xs text-muted-foreground font-normal">· from {names.get(l.user_id) ?? "rep"}</span>
              </p>
              <p className="text-sm">{l.description}</p>
              <p className="text-xs text-muted-foreground">
                {[l.address, l.phone, l.email, format(new Date(l.created_at), "MMM d")].filter(Boolean).join(" · ")}
              </p>
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  onClick={() => {
                    setBooking(l);
                    setValue("");
                    setJobNo("");
                  }}
                >
                  Booked
                </Button>
                <Button size="sm" variant="outline" onClick={() => void markLost(l)}>
                  Didn't book
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!booking} onOpenChange={(o) => !o && setBooking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lead booked</DialogTitle>
            <DialogDescription>
              {booking?.first_name}'s job. The rep earns {settings.lead_rate}% of the pre-tax job value.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Job value before tax</Label>
              <Input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="850" />
            </div>
            <div className="space-y-1">
              <Label>Jobber job # (optional)</Label>
              <Input value={jobNo} onChange={(e) => setJobNo(e.target.value)} />
            </div>
            {Number(value) > 0 && (
              <p className="text-sm">
                Commission: <b>{money(Math.round(Number(value) * settings.lead_rate) / 100)}</b>
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setBooking(null)}>
              Cancel
            </Button>
            <Button onClick={() => void book()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RatesEditor({ settings, reload }: { settings: CommissionSettings; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState(settings);
  useEffect(() => setVals(settings), [settings]);
  const save = async () => {
    const { error } = await supabase
      .from("commission_settings")
      .update({ ...vals, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) return toast.error(error.message);
    toast.success("Rates saved");
    await reload();
    setOpen(false);
  };
  const field = (k: keyof CommissionSettings, label: string) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <div className="relative">
        <Input
          value={String(vals[k])}
          onChange={(e) => setVals((v) => ({ ...v, [k]: Number(e.target.value) || 0 }))}
          inputMode="decimal"
          className="pr-7"
        />
        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
      </div>
    </div>
  );
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <button className="w-full flex items-center justify-between text-sm font-semibold" onClick={() => setOpen((o) => !o)}>
        Commission rates
        <span className="text-xs font-normal text-muted-foreground">
          One-time {settings.one_time_spot}/{settings.one_time_office} · Plans {settings.plan_spot}/{settings.plan_office} · Leads {settings.lead_rate}%
        </span>
      </button>
      {open && (
        <div className="pt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {field("one_time_spot", "One-time, on the spot")}
            {field("one_time_office", "One-time, booked by office")}
            {field("plan_spot", "Plan, on the spot (first-year value)")}
            {field("plan_office", "Plan, booked by office (first-year value)")}
            {field("lead_rate", "Lead (not quoted)")}
          </div>
          <p className="text-[11px] text-muted-foreground">
            "On the spot" = the customer approved on the same day the rep made the quote. Changing a rate changes every sale not yet invoiced.
          </p>
          <Button className="w-full" onClick={() => void save()}>
            Save rates
          </Button>
        </div>
      )}
    </div>
  );
}

function GstCard({ info, hasGst, self, pending }: { info: ReturnType<typeof gstStatus>; hasGst: boolean; self: boolean; pending: number }) {
  const top = Math.max(info.yearTotal, info.rollingTotal);
  const pct = Math.min(100, (top / GST_LIMIT) * 100);
  const withPending = top + pending;
  const tone = hasGst ? "emerald" : withPending > GST_LIMIT ? "red" : withPending >= 25_000 ? "amber" : "muted";
  return (
    <div
      className={cn(
        "rounded-xl border p-3",
        tone === "red" ? "border-red-200 bg-red-50" : tone === "amber" ? "border-amber-300 bg-amber-50" : "border-border bg-card",
      )}
    >
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-semibold">Invoiced {new Date().getFullYear()}</p>
        <p className="text-sm font-bold tabular-nums">{money(info.yearTotal)}</p>
      </div>
      <p className="text-xs text-muted-foreground">Last 4 quarters (since {format(new Date(`${info.since}T12:00:00`), "MMM yyyy")}): {money(info.rollingTotal)}</p>
      {!hasGst && (
        <>
          <div className="h-2 rounded-full bg-muted overflow-hidden mt-2">
            <div className={cn("h-full rounded-full", tone === "red" ? "bg-red-500" : tone === "amber" ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
          </div>
          <p className={cn("text-[11px] mt-1.5", tone === "red" ? "text-red-800" : tone === "amber" ? "text-amber-900" : "text-muted-foreground")}>
            {withPending > GST_LIMIT
              ? self
                ? `This invoice takes you past the $30,000 small-supplier limit. Register for GST with CRA and add your GST number in Invoice details before sending.`
                : `Past the $30,000 small-supplier limit with no GST number. They need to register and charge GST.`
              : withPending >= 25_000
                ? `Getting close to $30,000. Past that, ${self ? "you" : "they"} must register for GST and charge 5%.`
                : `GST registration is needed past $30,000 in a quarter or over 4 quarters (all income counts, not just Willy's).`}
          </p>
        </>
      )}
      {hasGst && <p className="text-[11px] text-emerald-800 mt-1">GST registered: 5% GST is added to invoices.</p>}
    </div>
  );
}

function RepRatesCard({ userId, name, data, editable }: { userId: string; name: string; data: Data; editable: boolean }) {
  const own = data.repRates.get(userId) ?? null;
  const eff = ratesFor(data.settings, own);
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    const v: Record<string, string> = {};
    for (const k of ["one_time_spot", "one_time_office", "plan_spot", "plan_office", "lead_rate"] as const) v[k] = own?.[k] != null ? String(own[k]) : "";
    setVals(v);
  }, [open, own]);
  const save = async () => {
    const row: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(vals)) {
      if (!v.trim()) row[k] = null;
      else if (!Number.isFinite(Number(v))) return toast.error("Rates must be numbers.");
      else row[k] = Number(v);
    }
    const { error } = await supabase.from("rep_commission_rates").upsert({ user_id: userId, ...row, updated_at: new Date().toISOString() });
    if (error) return toast.error(error.message);
    toast.success(`Rates saved for ${name}`);
    await data.reload();
    setOpen(false);
  };
  const custom = own && Object.entries(own).some(([k, v]) => k !== "user_id" && k !== "updated_at" && v != null);
  const label: [keyof CommissionSettings, string][] = [
    ["one_time_spot", "One-time, on the spot"],
    ["one_time_office", "One-time, booked by office"],
    ["plan_spot", "Plan, on the spot"],
    ["plan_office", "Plan, booked by office"],
    ["lead_rate", "Lead"],
  ];
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <button className="w-full flex items-center justify-between text-left" onClick={() => editable && setOpen((o) => !o)}>
        <div>
          <p className="text-sm font-semibold">{editable ? `${name}'s commission rates` : "Your commission rates"}</p>
          <p className="text-xs text-muted-foreground">
            One-time {eff.one_time_spot}% spot / {eff.one_time_office}% office · Plans {eff.plan_spot}% / {eff.plan_office}% of first year · Leads {eff.lead_rate}%
          </p>
        </div>
        {editable && <span className="text-xs text-primary shrink-0 ml-2">{custom ? "Custom" : "Company default"} · Edit</span>}
      </button>
      {open && (
        <div className="pt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {label.map(([k, l]) => (
              <div key={k} className="space-y-1">
                <Label className="text-xs">{l}</Label>
                <Input
                  value={vals[k] ?? ""}
                  onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))}
                  inputMode="decimal"
                  placeholder={`${data.settings[k]} (default)`}
                />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">Leave a box blank to use the company rate. Changes apply to sales not yet invoiced.</p>
          <Button className="w-full" onClick={() => void save()}>
            Save rates for {name}
          </Button>
        </div>
      )}
    </div>
  );
}
