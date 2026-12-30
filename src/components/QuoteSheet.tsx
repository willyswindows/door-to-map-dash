import { useEffect, useMemo, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { reverseGeocode } from "@/lib/geocode";
import {
  CATALOG,
  PLANS,
  SOP_ITEMS,
  isSopItem,
  priceQuote,
  type GutterType,
  type PlanType,
  type QuoteInput,
  type SidingType,
  type VisitPrice,
} from "@/lib/pricing";
import type { PinRecord } from "@/components/PinSheet";
import { cn } from "@/lib/utils";
import { isEmailFormatValid, normalizeEmail, suggestEmail } from "@/lib/email-check";
import { checkEmailDomainFn } from "@/lib/email.functions";
import { canMarkPins } from "@/lib/shift-guard";
import { toast } from "sonner";
import { Minus, Plus, Ruler, Search, X } from "lucide-react";
import { MeasureSheet, measureGuardActive, type MeasureMode } from "@/components/MeasureSheet";

const money = (n: number) =>
  n.toLocaleString("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2 });

const GUTTER_LABELS: Record<GutterType, string> = {
  interior: "Interior",
  interior_vac: "Interior (Vac)",
  exterior: "Exterior",
};
const SIDING_LABELS: Record<SidingType, string> = {
  vinyl: "Vinyl / Hardie / Painted",
  stucco: "Stucco",
  cedar: "Cedar / Stained",
};

interface QuoteSheetProps {
  pin: PinRecord | null;
  onClose: () => void;
  onSaved: () => void;
}

function NumberField({
  label,
  value,
  onChange,
  suffix,
  hint,
  onMeasure,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
  hint?: string;
  onMeasure?: () => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <Label className="text-xs">{label}</Label>
        {onMeasure && (
          <button type="button" onClick={onMeasure} className="text-xs font-medium text-primary flex items-center gap-1">
            <Ruler className="h-3.5 w-3.5" /> Measure on map
          </button>
        )}
      </div>
      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          min={0}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-11 pr-14 text-base"
          placeholder="0"
        />
        {suffix && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ChoiceRow<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "flex-1 rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
            value === o.value
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card hover:bg-accent",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function VisitSummary({ visit, note }: { visit: VisitPrice; note?: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold">{visit.label}</span>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {visit.lineItems.map((li) => (
        <div key={li.key} className="flex justify-between gap-3 text-xs">
          <span className="text-muted-foreground">
            {li.name}
            {li.detail && <span className="opacity-70"> · {li.detail}</span>}
          </span>
          <span className="tabular-nums">{money(li.total)}</span>
        </div>
      ))}
      <div className="flex justify-between text-xs pt-1 border-t border-border">
        <span className="text-muted-foreground">Subtotal · GST</span>
        <span className="tabular-nums">
          {money(visit.subtotal)} · {money(visit.gst)}
        </span>
      </div>
      <div className="flex justify-between text-sm font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{money(visit.total)}</span>
      </div>
    </div>
  );
}

export function QuoteSheet({ pin, onClose, onSaved }: QuoteSheetProps) {
  const { user, isAdmin } = useAuth();
  const open = pin !== null;

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");

  const [plan, setPlan] = useState<PlanType>("one_time");
  const [exteriorPanes, setExteriorPanes] = useState("");
  const [interiorPanes, setInteriorPanes] = useState("");
  const [gutterFt, setGutterFt] = useState("");
  const [gutterType, setGutterType] = useState<GutterType>("interior");
  const [roofSqFt, setRoofSqFt] = useState("");
  const [washSqFt, setWashSqFt] = useState("");
  // Measuring on the satellite map: which field it fills.
  const [measuring, setMeasuring] = useState<null | { field: "gutters" | "roof" | "wash"; mode: MeasureMode; title: string }>(null);
  const [stories, setStories] = useState("2");
  const [siding, setSiding] = useState<SidingType>("vinyl");
  const [addOns, setAddOns] = useState<{ jobberId: string; quantity: number }[]>([]);
  const [addOnSearch, setAddOnSearch] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [emailProblem, setEmailProblem] = useState<string | null>(null);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const emailSuggestion = email.trim() ? suggestEmail(email) : null;

  const phoneDigits = phone.replace(/\D/g, "");
  const phoneProblem =
    phone.trim() && !(phoneDigits.length === 10 || (phoneDigits.length === 11 && phoneDigits.startsWith("1")))
      ? "Phone number should be 10 digits."
      : null;

  /** Returns an error message if the email can't receive mail, otherwise null. */
  const verifyEmail = async (value: string): Promise<string | null> => {
    const v = normalizeEmail(value);
    if (!v) return null;
    if (!isEmailFormatValid(v)) return "That email isn't complete — check it with the customer.";
    setCheckingEmail(true);
    try {
      const res = await checkEmailDomainFn({ data: { email: v } });
      return res.deliverable === false ? `${res.reason ?? "That email can't receive mail."} Check it with the customer.` : null;
    } catch {
      return null; // offline or DNS hiccup: don't block the rep
    } finally {
      setCheckingEmail(false);
    }
  };

  // Reset the form each time a new pin is opened, and prefill the address.
  useEffect(() => {
    if (!pin) return;
    setFirstName(pin.lead_name ?? "");
    setLastName("");
    setPhone("");
    setEmail("");
    setAddress(pin.address ?? "");
    setPlan("one_time");
    setExteriorPanes("");
    setInteriorPanes("");
    setGutterFt("");
    setGutterType("interior");
    setRoofSqFt("");
    setWashSqFt("");
    setStories("2");
    setSiding("vinyl");
    setAddOns([]);
    setAddOnSearch("");
    setNotes("");
    setEmailProblem(null);
    if (!pin.address) {
      void reverseGeocode(pin.latitude, pin.longitude).then((a) => a && setAddress(a));
    }
  }, [pin]);

  const input: QuoteInput = useMemo(
    () => ({
      plan,
      exteriorPanes: Number(exteriorPanes) || 0,
      interiorPanes: Number(interiorPanes) || 0,
      gutterLinearFt: Number(gutterFt) || 0,
      gutterType,
      roofSqFt: Number(roofSqFt) || 0,
      houseWashSqFt: Number(washSqFt) || 0,
      houseWashStories: Number(stories) || 0,
      sidingType: siding,
      addOns,
    }),
    [plan, exteriorPanes, interiorPanes, gutterFt, gutterType, roofSqFt, washSqFt, stories, siding, addOns],
  );
  const result = useMemo(() => priceQuote(input), [input]);
  const hasServices = result.firstVisit.lineItems.length > 0;

  const addOnMatches = useMemo(() => {
    const q = addOnSearch.trim().toLowerCase();
    if (!q) return [];
    return CATALOG.filter(
      (c) =>
        !isSopItem(c.jobberId) &&
        !addOns.some((a) => a.jobberId === c.jobberId) &&
        c.name.toLowerCase().includes(q),
    ).slice(0, 6);
  }, [addOnSearch, addOns]);

  const setAddOnQty = (jobberId: string, quantity: number) =>
    setAddOns((prev) =>
      quantity <= 0
        ? prev.filter((a) => a.jobberId !== jobberId)
        : prev.map((a) => (a.jobberId === jobberId ? { ...a, quantity } : a)),
    );

  const handleSave = async () => {
    if (!pin || !user) return;
    if (!(await canMarkPins(user.id, isAdmin))) return;
    if (!firstName.trim()) {
      toast.error("Enter the customer's first name.");
      return;
    }
    if (result.errors.length) {
      toast.error(result.errors[0]);
      return;
    }
    // Jobber needs a property on every quote: street and city at minimum.
    const addrParts = address.split(",").map((p) => p.trim()).filter(Boolean);
    if (addrParts.length < 2 || !/\d/.test(addrParts[0])) {
      toast.error("Enter the full address (street number and name, then city).");
      return;
    }
    if (phoneProblem) {
      toast.error(phoneProblem);
      return;
    }
    const emailErr = await verifyEmail(email);
    setEmailProblem(emailErr);
    if (emailErr) {
      toast.error(emailErr);
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("quotes").insert({
      pin_id: pin.id,
      user_id: user.id,
      first_name: firstName.trim(),
      last_name: lastName.trim() || null,
      phone: phone.trim() || null,
      email: normalizeEmail(email) || null,
      address: address.trim() || null,
      plan,
      inputs: input as unknown as never,
      first_visit_items: result.firstVisit.lineItems as unknown as never,
      recurring_visit_items: (result.recurringVisit?.lineItems ?? null) as unknown as never,
      first_visit_subtotal: result.firstVisit.subtotal,
      recurring_visit_subtotal: result.recurringVisit?.subtotal ?? null,
      annual_subtotal: result.annualSubtotal,
      notes: notes.trim() || null,
    });

    // A quote at this door is a "Quote Given" interaction, unless it's already marked as a sale.
    if (!error && pin.pin_type !== "quote" && pin.pin_type !== "sale") {
      await supabase.from("pins").update({ pin_type: "quote" }).eq("id", pin.id);
      await supabase.from("pin_events").insert({ pin_id: pin.id, user_id: user.id, pin_type: "quote" });
    }
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Quote saved");
    onSaved();
    onClose();
  };

  const applyMeasure = (value: number) => {
    if (!measuring) return;
    const v = String(value);
    if (measuring.field === "gutters") setGutterFt(v);
    if (measuring.field === "roof") {
      setRoofSqFt(v);
      if (!washSqFt) toast("Roof footprint saved", { action: { label: "Use for house wash too", onClick: () => setWashSqFt(v) } });
    }
    if (measuring.field === "wash") {
      setWashSqFt(v);
      if (!roofSqFt) toast("House footprint saved", { action: { label: "Use for roof too", onClick: () => setRoofSqFt(v) } });
    }
    setMeasuring(null);
  };

  return (
    <>
    <MeasureSheet
      open={!!measuring}
      mode={measuring?.mode ?? "area"}
      title={measuring?.title ?? ""}
      center={pin ? { lat: pin.latitude, lng: pin.longitude } : null}
      onClose={() => setMeasuring(null)}
      onUse={applyMeasure}
    />
    <Sheet open={open} onOpenChange={(v) => !v && !(measuring || measureGuardActive()) && onClose()}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl h-[94vh] overflow-y-auto p-0 z-[1100]"
        // While the measuring map is open on top (and just after), taps or focus there must not close the quote.
        onPointerDownOutside={(e) => (measuring || measureGuardActive()) && e.preventDefault()}
        onInteractOutside={(e) => (measuring || measureGuardActive()) && e.preventDefault()}
        onFocusOutside={(e) => (measuring || measureGuardActive()) && e.preventDefault()}
      >
        <div className="px-5 pt-5 pb-3 border-b border-border sticky top-0 bg-card z-10">
          <div className="mx-auto h-1.5 w-12 rounded-full bg-muted mb-3" />
          <SheetHeader className="text-left">
            <SheetTitle>Build quote</SheetTitle>
            <SheetDescription className="truncate">{address || "Locating address…"}</SheetDescription>
          </SheetHeader>
        </div>

        <div className="px-5 py-4 space-y-6">
          {/* Customer */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Customer</h3>
            <div className="grid grid-cols-2 gap-2">
              <Input className="h-11" placeholder="First name *" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              <Input className="h-11" placeholder="Last name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
            <Input className="h-11" type="tel" inputMode="tel" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            {phoneProblem && <p className="text-xs text-destructive -mt-1">{phoneProblem}</p>}
            <Input
              className={cn("h-11", emailProblem && "border-destructive")}
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="Email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setEmailProblem(null);
              }}
              onBlur={() => void verifyEmail(email).then(setEmailProblem)}
            />
            {emailSuggestion && (
              <button
                type="button"
                className="w-full text-left text-xs rounded-md bg-amber-100 text-amber-900 px-3 py-2 -mt-1"
                onClick={() => {
                  setEmail(emailSuggestion);
                  setEmailProblem(null);
                }}
              >
                Did you mean <span className="font-semibold">{emailSuggestion}</span>? Tap to fix.
              </button>
            )}
            {checkingEmail && <p className="text-xs text-muted-foreground -mt-1">Checking email…</p>}
            {emailProblem && <p className="text-xs text-destructive -mt-1">{emailProblem}</p>}
            <Input className="h-11" placeholder="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          </section>

          {/* Plan */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Plan</h3>
            <ChoiceRow
              value={plan}
              onChange={setPlan}
              options={(Object.keys(PLANS) as PlanType[]).map((p) => ({ value: p, label: PLANS[p].label }))}
            />
          </section>

          {/* Windows */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Windows</h3>
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Exterior panes" value={exteriorPanes} onChange={setExteriorPanes} suffix="panes" />
              <NumberField
                label="Interior panes"
                value={interiorPanes}
                onChange={setInteriorPanes}
                suffix="panes"
                hint={Number(exteriorPanes) > 0 ? "$5.50/pane with exteriors" : "$9/pane without exteriors"}
              />
            </div>
          </section>

          {/* Gutters & roof */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Gutters & roof</h3>
            <NumberField
              label="Gutter length"
              value={gutterFt}
              onChange={setGutterFt}
              suffix="ft"
              onMeasure={() => setMeasuring({ field: "gutters", mode: "length", title: "Measure gutters" })}
            />
            <ChoiceRow
              value={gutterType}
              onChange={setGutterType}
              options={(Object.keys(SOP_ITEMS.gutters) as GutterType[]).map((g) => ({ value: g, label: GUTTER_LABELS[g] }))}
            />
            <NumberField
              label="Roof area (asphalt)"
              value={roofSqFt}
              onChange={setRoofSqFt}
              suffix="sq ft"
              onMeasure={() => setMeasuring({ field: "roof", mode: "area", title: "Measure roof (footprint from above)" })}
              hint="Roof cleaning includes gutter cleaning — enter gutter length too."
            />
          </section>

          {/* House wash */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">House wash</h3>
            <NumberField
              label="House size"
              value={washSqFt}
              onChange={setWashSqFt}
              suffix="sq ft"
              onMeasure={() => setMeasuring({ field: "wash", mode: "area", title: "Measure house (footprint from above)" })}
              hint="Includes an exterior window clean at $7/pane — enter exterior panes above."
            />
            <Label className="text-xs">Stories</Label>
            <ChoiceRow
              value={stories}
              onChange={setStories}
              options={[
                { value: "1", label: "1" },
                { value: "2", label: "2" },
                { value: "3", label: "3" },
              ]}
            />
            <Label className="text-xs">Siding</Label>
            <ChoiceRow
              value={siding}
              onChange={setSiding}
              options={(Object.keys(SOP_ITEMS.houseWash) as SidingType[]).map((s) => ({ value: s, label: SIDING_LABELS[s] }))}
            />
          </section>

          {/* Add-ons */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Add-ons</h3>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                className="h-11 pl-9"
                placeholder="Search Jobber items (screens, tracks, skylights…)"
                value={addOnSearch}
                onChange={(e) => setAddOnSearch(e.target.value)}
              />
            </div>
            {addOnMatches.length > 0 && (
              <div className="rounded-lg border border-border divide-y divide-border">
                {addOnMatches.map((c) => (
                  <button
                    key={c.jobberId}
                    type="button"
                    className="w-full flex justify-between px-3 py-2.5 text-sm text-left hover:bg-accent"
                    onClick={() => {
                      setAddOns((prev) => [...prev, { jobberId: c.jobberId, quantity: 1 }]);
                      setAddOnSearch("");
                    }}
                  >
                    <span>{c.name.trim()}</span>
                    <span className="text-muted-foreground tabular-nums">{money(c.defaultPrice)}</span>
                  </button>
                ))}
              </div>
            )}
            {addOns.map((a) => {
              const c = CATALOG.find((x) => x.jobberId === a.jobberId);
              if (!c) return null;
              return (
                <div key={a.jobberId} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{c.name.trim()}</div>
                    <div className="text-xs text-muted-foreground">{money(c.defaultPrice)} each</div>
                  </div>
                  <Button type="button" variant="outline" size="icon" className="h-9 w-9" onClick={() => setAddOnQty(a.jobberId, a.quantity - 1)}>
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input
                    type="number"
                    inputMode="numeric"
                    className="h-9 w-16 text-center"
                    value={a.quantity}
                    onChange={(e) => setAddOnQty(a.jobberId, Number(e.target.value) || 0)}
                  />
                  <Button type="button" variant="outline" size="icon" className="h-9 w-9" onClick={() => setAddOnQty(a.jobberId, a.quantity + 1)}>
                    <Plus className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9" onClick={() => setAddOnQty(a.jobberId, 0)} aria-label="Remove">
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Notes</h3>
            <textarea
              className="w-full min-h-[72px] rounded-md border border-input bg-background px-3 py-2 text-sm"
              placeholder="Anything the crew or office should know"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </section>

          {/* Price */}
          {hasServices && (
            <section className="rounded-xl border border-border bg-muted/40 p-4 space-y-4">
              <VisitSummary visit={result.firstVisit} />
              {result.recurringVisit && (
                <VisitSummary
                  visit={result.recurringVisit}
                  note={`× ${result.recurringVisitCount} more this year`}
                />
              )}
              {result.recurringVisit && (
                <div className="flex justify-between text-sm pt-2 border-t border-border">
                  <span className="text-muted-foreground">First-year value (before GST)</span>
                  <span className="font-semibold tabular-nums">{money(result.annualSubtotal)}</span>
                </div>
              )}
            </section>
          )}
          {result.errors.length > 0 && hasServices && (
            <div className="rounded-lg bg-destructive/10 text-destructive text-sm px-3 py-2">{result.errors[0]}</div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-border sticky bottom-0 bg-card flex gap-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
          <Button type="button" variant="outline" className="flex-1 h-12" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            className="flex-[2] h-12"
            onClick={handleSave}
            disabled={saving || !hasServices || result.errors.length > 0}
          >
            {saving ? "Saving…" : hasServices ? `Save quote · ${money(result.firstVisit.total)}` : "Save quote"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
    </>
  );
}
