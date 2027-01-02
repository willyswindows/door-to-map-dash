import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PIN_TYPES, getPinConfig, type PinType } from "@/lib/pin-types";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { CalendarClock, Eye, FileText, Lightbulb, Send, Trash2 } from "lucide-react";
import { AddressHistory } from "@/components/AddressHistory";
import { QuoteDetailsDialog } from "@/components/QuoteDetailsDialog";
import { LeadSheet } from "@/components/LeadSheet";
import { measureGuardActive } from "@/components/MeasureSheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { sendChannels, sendQuoteFn, syncQuoteStatusesFn } from "@/lib/jobber.functions";
import { QuoteSheet } from "@/components/QuoteSheet";
import { canMarkPins } from "@/lib/shift-guard";
import { SlotPicker, slotShort } from "@/components/SlotPicker";
import { PLANS, type PlanType } from "@/lib/pricing";
import { format } from "date-fns";

export interface PinDraft {
  latitude: number;
  longitude: number;
}

export interface PinRecord {
  id: string;
  user_id: string;
  lead_name: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  pin_type: PinType;
  notes: string | null;
  
  created_at: string;
  updated_at: string;
  profiles?: { full_name: string | null; email: string } | null;
}

interface PinSheetProps {
  draft: PinDraft | null;
  existing: PinRecord | null;
  onClose: () => void;
  onSaved: () => void;
}

export function PinSheet({ draft, existing, onClose, onSaved }: PinSheetProps) {
  const { user, isAdmin } = useAuth();
  const open = draft !== null || existing !== null;
  const isNew = draft !== null;
  const isOwner = existing?.user_id === user?.id;
  const canEdit = isNew || isOwner || isAdmin;

  const [pinType, setPinType] = useState<PinType>("flyer");
  const [saving, setSaving] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [loggingLead, setLoggingLead] = useState(false);
  const [viewQuote, setViewQuote] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<
    {
      id: string;
      user_id: string;
      first_name: string;
      last_name: string | null;
      phone: string | null;
      email: string | null;
      plan: string;
      first_visit_subtotal: number;
      recurring_visit_subtotal: number | null;
      status: string;
      send_error: string | null;
      jobber_quote_url: string | null;
      jobber_plan_quote_url: string | null;
      plan_status: string | null;
      slot_start: string | null;
      booking_note: string | null;
      booked_at: string | null;
      sms_sent_at: string | null;
      email_sent_at: string | null;
      created_at: string;
    }[]
  >([]);
  /** Annual recurring revenue for plan quotes: plan visit price × visits per year, before GST. */
  const arrOf = (q: { plan: string; recurring_visit_subtotal: number | null }) => {
    const p = PLANS[q.plan as PlanType];
    if (!p || q.plan === "one_time" || q.recurring_visit_subtotal == null) return null;
    return Number(q.recurring_visit_subtotal) * p.visitsPerYear;
  };
  const fmt$ = (n: number) =>
    n.toLocaleString("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2 });

  const [sendTarget, setSendTarget] = useState<(typeof quotes)[number] | null>(null);
  const [slotTarget, setSlotTarget] = useState<(typeof quotes)[number] | null>(null);
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    if (!sendTarget || !existing) return;
    setSending(true);
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) {
      setSending(false);
      toast.error("You're signed out. Sign in again and retry.");
      return;
    }
    try {
      const res = await sendQuoteFn({ data: { quoteId: sendTarget.id, accessToken: token } });
      if (res.ok) {
        toast.success("Quote created in Jobber. Tap Send there to send it to the customer.");
        const first = res.jobberUrl ?? res.jobberPlanUrl;
        if (first) window.open(first, "_blank");
        if (res.jobberUrl && res.jobberPlanUrl) toast.info("Two quotes: send the first visit AND the plan agreement from Jobber.");
      } else {
        toast.error(res.error ?? "Couldn't send the quote.");
      }
      void loadQuotes(existing.id);
    } catch {
      toast.error("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setSending(false);
      setSendTarget(null);
    }
  };

  let syncing = false;
  const loadQuotes = async (pinId: string) => {
    const { data } = await supabase
      .from("quotes")
      .select("id, user_id, first_name, last_name, phone, email, plan, first_visit_subtotal, recurring_visit_subtotal, status, send_error, sms_sent_at, email_sent_at, jobber_quote_url, jobber_plan_quote_url, plan_status, slot_start, booking_note, booked_at, created_at")
      .eq("pin_id", pinId)
      .order("created_at", { ascending: false });
    setQuotes(data ?? []);
    // Pull the latest status from Jobber for quotes that are waiting on a send or an approval.
    const open = (st: string | null) => !st || st === "draft" || st === "sent";
    const pending = (data ?? []).filter(
      (q) => (q.jobber_quote_url && open(q.status)) || (q.jobber_plan_quote_url && open(q.plan_status)),
    );
    if (pending.length && !syncing) {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (token) {
        syncing = true;
        const res = await syncQuoteStatusesFn({ data: { accessToken: token, quoteIds: pending.map((q) => q.id) } }).catch(() => null);
        syncing = false;
        if (res?.updated) void loadQuotes(pinId);
      }
    }
  };

  useEffect(() => {
    setQuotes([]);
    if (existing) void loadQuotes(existing.id);
  }, [existing]);

  useEffect(() => {
    if (existing) {
      setPinType(existing.pin_type);
    } else if (draft) {
      setPinType("flyer");
    }
  }, [draft, existing]);

  const handleSave = async (typeOverride?: PinType) => {
    if (!user) return;
    const lat = draft?.latitude ?? existing?.latitude;
    const lng = draft?.longitude ?? existing?.longitude;
    if (lat == null || lng == null) return;

    const type = typeOverride ?? pinType;
    if (!(await canMarkPins(user.id, isAdmin))) return;
    setSaving(true);
    let error;
    let pinId: string | undefined;
    if (isNew) {
      const res = await supabase
        .from("pins")
        .insert({
          latitude: lat,
          longitude: lng,
          user_id: user.id,
          pin_type: type,
        })
        .select("id")
        .single();
      error = res.error;
      pinId = res.data?.id;
    } else if (existing) {
      ({ error } = await supabase.from("pins").update({ pin_type: type }).eq("id", existing.id));
      pinId = existing.id;
    }

    // Every save — new drop or revisit — is a distinct door interaction for KPIs.
    if (!error && pinId) {
      await supabase.from("pin_events").insert({
        pin_id: pinId,
        user_id: user.id,
        pin_type: type,
      });
    }
    setSaving(false);

    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(isNew ? "Pin saved" : "Pin updated");
    onSaved();
    onClose();
  };

  const handleDelete = async () => {
    if (!existing) return;
    if (!confirm("Delete this pin?")) return;
    setSaving(true);
    const { error } = await supabase.from("pins").delete().eq("id", existing.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Pin deleted");
    onSaved();
    onClose();
  };

  const repName =
    existing?.profiles?.full_name ?? existing?.profiles?.email?.split("@")[0] ?? "Unknown rep";
  const cfg = getPinConfig(pinType);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && !quoting && !loggingLead && !slotTarget && sendTarget === null && !viewQuote && !measureGuardActive() && onClose()}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl max-h-[80vh] overflow-y-auto p-0 z-[1000]"
        // The quote/lead sheet and the measuring map sit on top of this one. Focus moving onto them
        // (e.g. tapping "Use" on the measure map) counts as "outside" here and used to close everything.
        onInteractOutside={(e) => (quoting || loggingLead || !!slotTarget || sendTarget !== null || !!viewQuote || measureGuardActive()) && e.preventDefault()}
        onFocusOutside={(e) => (quoting || loggingLead || !!slotTarget || sendTarget !== null || !!viewQuote || measureGuardActive()) && e.preventDefault()}
      >
        <div className="px-5 pt-5 pb-3 border-b border-border sticky top-0 bg-card z-10">
          <div className="mx-auto h-1.5 w-12 rounded-full bg-muted mb-3" />
          <SheetHeader className="text-left">
            <SheetTitle className="flex items-center gap-2">
              <span
                className="h-7 w-7 rounded-full flex items-center justify-center text-sm shrink-0"
                style={{ background: cfg.color, color: "#fff" }}
              >
                {cfg.emoji}
              </span>
              {isNew ? "Drop a pin" : "Pin details"}
            </SheetTitle>
            {!isNew && (
              <SheetDescription>
                Logged by <span className="font-medium text-foreground">{repName}</span>
                {existing && (
                  <> · {format(new Date(existing.created_at), "MMM d, yyyy h:mm a")}</>
                )}
              </SheetDescription>
            )}
          </SheetHeader>
        </div>

        <div className="px-5 py-4 space-y-3">
          <Label>Pin type</Label>
          <div className="grid grid-cols-3 gap-2">
            {PIN_TYPES.map((t) => {
              const active = pinType === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => {
                    setPinType(t.value);
                    if (isNew) void handleSave(t.value);
                  }}
                  className={cn(
                    "flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition-all min-h-[72px]",
                    active
                      ? "scale-[1.02] shadow-md"
                      : "border-border bg-card hover:bg-accent opacity-80",
                    !canEdit && "cursor-not-allowed",
                  )}
                  style={
                    active
                      ? { background: t.color, borderColor: t.color, color: "#fff" }
                      : undefined
                  }
                >
                  <span className="text-xl leading-none">{t.emoji}</span>
                  <span className="text-[11px] font-medium leading-tight text-center">
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>
          {isNew && (
            <p className="text-xs text-muted-foreground text-center pt-1">
              Tap a type to drop the pin.
            </p>
          )}
        </div>

        {existing && (
          <div className="px-5 pb-4 space-y-2">
            {canEdit && (
              <>
                <Button type="button" variant="secondary" className="w-full h-11" onClick={() => setQuoting(true)}>
                  <FileText className="h-4 w-4 mr-2" />
                  Build quote
                </Button>
                <Button type="button" variant="ghost" className="w-full h-9 text-muted-foreground" onClick={() => setLoggingLead(true)}>
                  <Lightbulb className="h-4 w-4 mr-2" />
                  Can't quote it? Log a lead for the office
                </Button>
              </>
            )}
            {quotes.map((q) => {
              // Anyone can look at a quote; only the rep who made it (or an admin) can act on it.
              const mine = q.user_id === user?.id || isAdmin;
              return (
              <div key={q.id} className="rounded-lg border border-border px-3 py-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">
                    {q.first_name} {q.last_name ?? ""}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {PLANS[q.plan as PlanType]?.label ?? q.plan} · {format(new Date(q.created_at), "MMM d")}
                  </div>
                  {q.send_error && <div className="text-[11px] text-destructive mt-0.5 line-clamp-2">{q.send_error}</div>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="tabular-nums text-right leading-tight">
                    <div className="font-medium">{fmt$(Number(q.first_visit_subtotal))}</div>
                    {arrOf(q) != null && (
                      <div className="text-[11px] text-muted-foreground">({fmt$(arrOf(q)!)} A.R.R.)</div>
                    )}
                  </div>
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => setViewQuote(q.id)} aria-label="View quote">
                    <Eye className="h-4 w-4" />
                  </Button>
                  {mine && needsCreate(q) && (
                    <Button
                      type="button"
                      size="sm"
                      variant={q.send_error ? "destructive" : "default"}
                      className="h-8"
                      onClick={() => setSendTarget(q)}
                    >
                      <Send className="h-3.5 w-3.5 mr-1" />
                      {q.send_error ? "Retry" : "Create in Jobber"}
                    </Button>
                  )}
                </div>
                </div>
                {q.booking_note && (
                  <div className={`mt-1 text-[11px] ${q.booked_at ? "text-emerald-700" : "text-amber-700"}`}>
                    {q.booked_at ? "✓ " : ""}
                    {q.booking_note}
                  </div>
                )}
                {mine && !q.booked_at && (q.status === "draft" || q.status === "sent" || q.slot_start) && (
                  <button
                    type="button"
                    onClick={() => setSlotTarget(q)}
                    disabled={q.status === "approved" || q.status === "converted"}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-primary disabled:text-muted-foreground"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    {q.slot_start ? `Customer picked ${slotShort(q.slot_start)}` : "Pick a time"}
                  </button>
                )}
                {(q.jobber_quote_url || q.jobber_plan_quote_url) && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {q.jobber_quote_url && (
                      <JobberLink href={q.jobber_quote_url} label={q.plan === "one_time" ? "Quote" : "First visit"} status={q.status} />
                    )}
                    {q.jobber_plan_quote_url && <JobberLink href={q.jobber_plan_quote_url} label="Plan" status={q.plan_status} />}
                  </div>
                )}
              </div>
              );
            })}
            <AddressHistory lat={existing.latitude} lng={existing.longitude} address={existing.address ?? null} currentPinId={existing.id} />
          </div>
        )}

        {canEdit && !isNew && (
          <div className="px-5 py-4 border-t border-border sticky bottom-0 bg-card flex gap-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
            {(isOwner || isAdmin) && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-11 w-11 text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={handleDelete}
                disabled={saving}
                aria-label="Delete pin"
              >
                <Trash2 className="h-5 w-5" />
              </Button>
            )}
            <Button type="button" variant="outline" className="flex-1 h-11" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" className="flex-1 h-11" onClick={() => handleSave()} disabled={saving}>
              {saving ? "Saving..." : "Update"}
            </Button>
          </div>
        )}
      </SheetContent>
      {slotTarget && (
        <SlotPicker
          quoteId={slotTarget.id}
          current={slotTarget.slot_start}
          open
          onClose={() => setSlotTarget(null)}
          onSaved={() => existing?.id && void loadQuotes(existing.id)}
        />
      )}
      <AlertDialog open={sendTarget !== null} onOpenChange={(v) => !v && !sending && setSendTarget(null)}>
        <AlertDialogContent className="z-[1200]">
          {sendTarget && (() => {
            const channels = sendChannels(sendTarget);
            const how =
              channels.length === 2 ? "text and email" : channels[0] === "sms" ? "text" : channels[0] === "email" ? "email" : null;
            return (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>Create this quote in Jobber?</AlertDialogTitle>
                  <AlertDialogDescription asChild>
                    <div className="space-y-1 text-sm">
                      <div className="font-medium text-foreground">
                        {sendTarget.first_name} {sendTarget.last_name ?? ""}
                      </div>
                      {sendTarget.phone && <div>Text: {sendTarget.phone}</div>}
                      {sendTarget.email && (
                        <div>
                          Email: <span className="text-base font-semibold text-foreground break-all">{sendTarget.email}</span>
                          <div className="text-xs">Read it back to the customer to make sure it's right.</div>
                        </div>
                      )}
                      <div>
                        Quote: {fmt$(Number(sendTarget.first_visit_subtotal))} + GST
                        {arrOf(sendTarget) != null && (
                          <span className="text-muted-foreground"> ({fmt$(arrOf(sendTarget)!)} A.R.R.)</span>
                        )}
                      </div>
                      <div className="pt-1">
                        {how
                          ? `Next, Jobber opens — tap Send there to ${channels.length === 2 ? "text and email" : how === "text" ? "text" : "email"} it to the customer.`
                          : "No phone or email on this quote — add one before sending."}
                      </div>
                    </div>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={sending}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    disabled={sending || !how}
                    onClick={(e) => {
                      e.preventDefault();
                      void handleSend();
                    }}
                  >
                    {sending ? "Creating…" : "Create in Jobber"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            );
          })()}
        </AlertDialogContent>
      </AlertDialog>
      <LeadSheet pin={loggingLead ? existing : null} onClose={() => setLoggingLead(false)} />
      <QuoteDetailsDialog quoteId={viewQuote} onClose={() => setViewQuote(null)} />
      <QuoteSheet
        pin={quoting ? existing : null}
        onClose={() => setQuoting(false)}
        onSaved={() => {
          if (existing) void loadQuotes(existing.id);
          onSaved();
        }}
      />
    </Sheet>
  );
}

const needsCreate = (q: { plan: string; status: string; jobber_quote_url: string | null; jobber_plan_quote_url: string | null }) =>
  q.status === "draft" && (q.plan === "one_time" ? !q.jobber_quote_url : !q.jobber_plan_quote_url);

const STATUS_LABEL: Record<string, string> = {
  sent: "Sent ✓",
  approved: "Approved ✓",
  converted: "Booked ✓",
  lost: "Archived",
};

/** Opens one Jobber quote (where the rep taps Send) and shows its Jobber status. */
function JobberLink({ href, label, status }: { href: string; label: string; status: string | null }) {
  const done = status && status !== "draft";
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 h-8 text-xs font-medium ${
        done ? "border-emerald-600/30 text-emerald-700" : "border-border bg-secondary text-secondary-foreground"
      }`}
    >
      <Send className="h-3.5 w-3.5" />
      {label}: {done ? STATUS_LABEL[status!] ?? status : "Open in Jobber to send"}
    </a>
  );
}
