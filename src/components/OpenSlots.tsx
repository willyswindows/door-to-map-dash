import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { openSlotsFn } from "@/lib/schedule.functions";
import type { OpenSlot } from "@/lib/schedule";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { CalendarClock, Loader2, MapPin } from "lucide-react";

const TZ = "America/Vancouver";
const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const t = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).toLowerCase().replace(":00", "");

function useOpenSlots(coords: { lat: number | null; lng: number | null } | null, enabled: boolean) {
  const [slots, setSlots] = useState<OpenSlot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    setSlots(null);
    setError(null);
    void (async () => {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) return setError("You're signed out.");
      const res = await openSlotsFn({ data: { accessToken: token, lat: coords?.lat ?? null, lng: coords?.lng ?? null } }).catch(() => null);
      if (!res) setError("Couldn't reach the server.");
      else if (!res.ok) setError(res.error ?? "Couldn't load open slots.");
      else setSlots(res.slots ?? []);
    })();
  }, [enabled, coords?.lat, coords?.lng]);
  return { slots, error };
}

/** List of crew-days that still have room, for reps to fill. */
export function OpenSlotsList({ coords, enabled = true, limit }: { coords: { lat: number | null; lng: number | null } | null; enabled?: boolean; limit?: number }) {
  const { slots, error } = useOpenSlots(coords, enabled);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!slots)
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
        <Loader2 className="h-4 w-4 animate-spin" /> Checking the schedule…
      </div>
    );
  if (!slots.length)
    return <p className="text-sm text-muted-foreground">No partly-booked crew days in the next 2 weeks. Any open day works: use Pick a time on a quote.</p>;
  return (
    <div className="space-y-2">
      {slots.slice(0, limit ?? slots.length).map((s) => {
        const near = s.km != null && s.km <= 25;
        return (
          <div key={s.date + s.crewId} className={`rounded-lg border px-3 py-2.5 ${near ? "border-primary/40 bg-primary/5" : "border-border"}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium text-sm flex items-center gap-1.5">
                <CalendarClock className="h-4 w-4 text-primary" />
                {day(s.date)} · {s.city ?? "Area"}
              </div>
              <div className="text-xs font-semibold text-emerald-700">${s.roomDollars.toLocaleString()} open</div>
            </div>
            <div className="text-xs mt-0.5">
              {s.crewName} has {s.jobs} {s.jobs === 1 ? "job" : "jobs"} there · free {t(s.gapStart)}–{t(s.gapEnd)}
            </div>
            {s.km != null && (
              <div className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                <MapPin className="h-3 w-3" />
                {s.km < 1 ? "Right where you are" : `${s.km.toFixed(s.km < 10 ? 1 : 0)} km from you`}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Opens after clock-in: today's best openings to sell into, near where the rep is starting. */
export function ShiftTargetsSheet() {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null } | null>(null);
  useEffect(() => {
    const onStart = (e: Event) => {
      const d = (e as CustomEvent<{ lat: number | null; lng: number | null }>).detail;
      setCoords({ lat: d?.lat ?? null, lng: d?.lng ?? null });
      setOpen(true);
    };
    window.addEventListener("shift-started", onStart);
    return () => window.removeEventListener("shift-started", onStart);
  }, []);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[85vh] overflow-y-auto z-[1100]">
        <SheetHeader className="text-left mb-3">
          <SheetTitle>Openings to fill</SheetTitle>
          <SheetDescription>
            Crews are already booked in these areas with room left. Quotes near them book easiest, and keep the crews from driving across the valley.
          </SheetDescription>
        </SheetHeader>
        <OpenSlotsList coords={coords} enabled={open} limit={6} />
        <Button className="w-full mt-4" onClick={() => setOpen(false)}>
          Let's go
        </Button>
      </SheetContent>
    </Sheet>
  );
}
