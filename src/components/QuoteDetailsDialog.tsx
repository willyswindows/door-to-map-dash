import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { format } from "date-fns";
import { ExternalLink, Loader2, Mail, Phone } from "lucide-react";
import { PLANS, type LineItem, type PlanType } from "@/lib/pricing";

type FullQuote = {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  plan: string;
  status: string;
  plan_status: string | null;
  first_visit_items: LineItem[] | null;
  recurring_visit_items: LineItem[] | null;
  first_visit_subtotal: number;
  recurring_visit_subtotal: number | null;
  annual_subtotal: number;
  notes: string | null;
  created_at: string;
  sent_at: string | null;
  approved_at: string | null;
  booked_at: string | null;
  lost_at: string | null;
  cancelled_at: string | null;
  jobber_quote_url: string | null;
  jobber_plan_quote_url: string | null;
};

const money = (n: number) => `$${Number(n).toLocaleString("en-CA", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function quoteStatusLabel(q: { status: string; plan_status?: string | null; plan: string; cancelled_at?: string | null; booked_at?: string | null }) {
  if (q.cancelled_at) return { label: "Job cancelled", tone: "text-red-700 bg-red-50" };
  const s = q.plan !== "one_time" && q.plan_status ? q.plan_status : q.status;
  if (q.booked_at || s === "converted") return { label: "Booked", tone: "text-emerald-700 bg-emerald-50" };
  if (s === "approved") return { label: "Approved", tone: "text-emerald-700 bg-emerald-50" };
  if (s === "sent") return { label: "Sent", tone: "text-sky-700 bg-sky-50" };
  if (s === "lost") return { label: "Not accepted", tone: "text-muted-foreground bg-muted" };
  return { label: "Draft (not sent)", tone: "text-amber-700 bg-amber-50" };
}

/** Read-only view of a saved D2D quote: who, what, how much, and what happened. */
export function QuoteDetailsDialog({ quoteId, onClose }: { quoteId: string | null; onClose: () => void }) {
  const [q, setQ] = useState<FullQuote | null>(null);
  const [rep, setRep] = useState<string>("");

  useEffect(() => {
    if (!quoteId) return;
    setQ(null);
    void (async () => {
      const { data } = await supabase
        .from("quotes")
        .select(
          "id, user_id, first_name, last_name, phone, email, address, plan, status, plan_status, first_visit_items, recurring_visit_items, first_visit_subtotal, recurring_visit_subtotal, annual_subtotal, notes, created_at, sent_at, approved_at, booked_at, lost_at, cancelled_at, jobber_quote_url, jobber_plan_quote_url",
        )
        .eq("id", quoteId)
        .maybeSingle();
      setQ((data as unknown as FullQuote) ?? null);
      if (data?.user_id) {
        const { data: p } = await supabase.from("profiles").select("full_name, email").eq("id", data.user_id).maybeSingle();
        setRep(p?.full_name || p?.email?.split("@")[0] || "");
      }
    })();
  }, [quoteId]);

  const status = q ? quoteStatusLabel(q) : null;
  const plan = q ? PLANS[q.plan as PlanType] : null;

  return (
    <Dialog open={!!quoteId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md z-[1200] max-h-[90dvh] overflow-y-auto">
        {!q ? (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <>
            <DialogHeader className="text-left">
              <DialogTitle className="flex items-center gap-2 flex-wrap">
                {q.first_name} {q.last_name ?? ""}
                {status && <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${status.tone}`}>{status.label}</span>}
              </DialogTitle>
              <DialogDescription>
                {plan?.label ?? q.plan} · quoted {format(new Date(q.created_at), "MMM d, yyyy")}
                {rep ? ` by ${rep}` : ""}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1 text-sm">
              {q.address && <p className="text-muted-foreground">{q.address}</p>}
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {q.phone && (
                  <a href={`tel:${q.phone}`} className="inline-flex items-center gap-1 text-primary">
                    <Phone className="h-3.5 w-3.5" /> {q.phone}
                  </a>
                )}
                {q.email && (
                  <a href={`mailto:${q.email}`} className="inline-flex items-center gap-1 text-primary break-all">
                    <Mail className="h-3.5 w-3.5" /> {q.email}
                  </a>
                )}
              </div>
            </div>

            <Items title={q.plan === "one_time" ? "Services" : "First visit"} items={q.first_visit_items} total={q.first_visit_subtotal} />
            {q.recurring_visit_items?.length ? (
              <Items title={`Each plan visit (${plan?.visitsPerYear ?? ""}× a year)`} items={q.recurring_visit_items} total={q.recurring_visit_subtotal ?? 0} />
            ) : null}
            {q.plan !== "one_time" && (
              <p className="text-sm flex justify-between border-t border-border pt-2">
                <span className="text-muted-foreground">First year</span>
                <span className="font-semibold tabular-nums">{money(q.annual_subtotal)}</span>
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">Prices before tax.</p>

            {q.notes && (
              <div className="text-sm rounded-lg bg-muted/60 p-2.5">
                <p className="text-[11px] font-semibold uppercase text-muted-foreground mb-0.5">Notes</p>
                {q.notes}
              </div>
            )}

            <ul className="text-xs text-muted-foreground space-y-0.5">
              {q.sent_at && <li>Sent {format(new Date(q.sent_at), "MMM d, yyyy h:mm a")}</li>}
              {q.approved_at && <li>Approved {format(new Date(q.approved_at), "MMM d, yyyy h:mm a")}</li>}
              {q.booked_at && <li>Booked {format(new Date(q.booked_at), "MMM d, yyyy")}</li>}
              {q.lost_at && <li>Archived in Jobber {format(new Date(q.lost_at), "MMM d, yyyy")}</li>}
              {q.cancelled_at && <li>Job deleted {format(new Date(q.cancelled_at), "MMM d, yyyy")}</li>}
            </ul>

            {(q.jobber_quote_url || q.jobber_plan_quote_url) && (
              <div className="flex flex-wrap gap-2">
                {q.jobber_quote_url && (
                  <a href={q.jobber_quote_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <ExternalLink className="h-3.5 w-3.5" /> {q.plan === "one_time" ? "Quote" : "First visit"} in Jobber
                  </a>
                )}
                {q.jobber_plan_quote_url && (
                  <a href={q.jobber_plan_quote_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <ExternalLink className="h-3.5 w-3.5" /> Plan in Jobber
                  </a>
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Items({ title, items, total }: { title: string; items: LineItem[] | null; total: number }) {
  return (
    <div className="rounded-lg border border-border">
      <p className="text-[11px] font-semibold uppercase text-muted-foreground px-3 pt-2">{title}</p>
      <ul className="divide-y divide-border">
        {(items ?? []).map((it) => (
          <li key={it.key} className="flex justify-between gap-3 px-3 py-2 text-sm">
            <div className="min-w-0">
              <p>{it.name}</p>
              {it.detail && <p className="text-[11px] text-muted-foreground">{it.detail}</p>}
            </div>
            <span className="tabular-nums shrink-0">{money(it.total)}</span>
          </li>
        ))}
        <li className="flex justify-between px-3 py-2 text-sm font-semibold">
          <span>Total</span>
          <span className="tabular-nums">{money(total)}</span>
        </li>
      </ul>
    </div>
  );
}
