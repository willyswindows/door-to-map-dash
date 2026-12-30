import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { findSlotsFn, saveSlotFn } from "@/lib/schedule.functions";
import type { Slot } from "@/lib/schedule";
import { CalendarClock, Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";

const TZ = "America/Vancouver";
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" });
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).toLowerCase();

/** Finds the next 3 open arrival times for a quote; the rep taps the one the customer wants. */
export function SlotPicker({
  quoteId,
  current,
  open,
  onClose,
  onSaved,
}: {
  quoteId: string;
  current: string | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSlots(null);
    setError(null);
    void (async () => {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return setError("You're signed out. Sign in again.");
      const res = await findSlotsFn({ data: { accessToken: token, quoteId } }).catch(() => null);
      if (!res) setError("Couldn't reach the server. Check your signal and try again.");
      else if (!res.ok) setError(res.error ?? "Couldn't find openings.");
      else setSlots(res.slots ?? []);
    })();
  }, [open, quoteId]);

  const save = async (slot: Slot | null) => {
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) return;
    setSaving(slot?.start ?? "clear");
    const res = await saveSlotFn({ data: { accessToken: token, quoteId, slot } }).catch(() => null);
    setSaving(null);
    if (!res?.ok) return toast.error(res?.error ?? "Couldn't save the time.");
    toast.success(slot ? `Saved: ${day(slot.start)}, ${time(slot.start)}` : "Time cleared");
    onSaved();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm z-[1200]">
        <DialogHeader>
          <DialogTitle>Next open times</DialogTitle>
          <DialogDescription>Tap the one the customer wants. It's booked in Jobber when they approve.</DialogDescription>
        </DialogHeader>
        {!slots && !error && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-6 justify-center">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking the schedule…
          </div>
        )}
        {error && <p className="text-sm text-destructive py-2">{error}</p>}
        {slots && (
          <div className="space-y-2">
            {slots.map((s) => (
              <button
                key={s.start + s.crewId}
                type="button"
                disabled={saving !== null}
                onClick={() => save(s)}
                className={`w-full text-left rounded-lg border px-3 py-2.5 hover:bg-accent transition-colors ${
                  current === s.start ? "border-primary bg-primary/5" : "border-border"
                }`}
              >
                <div className="font-medium flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-primary" />
                  {day(s.start)}
                  {saving === s.start && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                </div>
                <div className="text-sm">
                  Arrive {time(s.start)} · {s.crewName}
                </div>
                {s.nearbyJobs > 0 ? (
                  <div className="text-xs text-emerald-700 flex items-center gap-1 mt-0.5">
                    <MapPin className="h-3 w-3" />
                    Best fit: crew already has {s.nearbyJobs} {s.nearbyJobs === 1 ? "job" : "jobs"}
                    {s.nearbyCity ? ` in ${s.nearbyCity}` : ""}
                    {s.nearestKm != null ? ` (${s.nearestKm < 1 ? "next door" : `${s.nearestKm} km away`})` : ""}
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground mt-0.5">Open day: nothing booked nearby yet</div>
                )}
              </button>
            ))}
          </div>
        )}
        {current && (
          <Button type="button" variant="ghost" size="sm" disabled={saving !== null} onClick={() => save(null)}>
            Clear picked time
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function slotShort(iso: string) {
  return `${new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" })}, ${time(iso)}`;
}
