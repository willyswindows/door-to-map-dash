import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Navigation, RotateCcw } from "lucide-react";

export interface ComebackPin {
  id: string;
  latitude: number;
  longitude: number;
  address: string | null;
  lead_name: string | null;
  notes: string | null;
  updated_at: string;
}

const TZ = "America/Vancouver";
const startOfToday = () => {
  const d = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
  // Midnight Pacific, as an instant.
  const probe = new Date(`${d}T12:00:00Z`);
  const offsetH = 12 - Number(probe.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).slice(0, 2));
  return new Date(Date.parse(`${d}T00:00:00Z`) + offsetH * 3_600_000).toISOString();
};

function km(a: [number, number], b: [number, number]) {
  const R = 6371, r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Today's "come back later" doors for this rep, live. */
export function useComebacks(userId: string | undefined) {
  const [pins, setPins] = useState<ComebackPin[]>([]);
  useEffect(() => {
    if (!userId) return;
    const load = async () => {
      const { data } = await supabase
        .from("pins")
        .select("id, latitude, longitude, address, lead_name, notes, updated_at")
        .eq("user_id", userId)
        .eq("pin_type", "comeback")
        .gte("updated_at", startOfToday())
        .order("updated_at");
      setPins(data ?? []);
    };
    void load();
    const ch = supabase
      .channel(`comebacks-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pins", filter: `user_id=eq.${userId}` }, () => void load())
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [userId]);
  return pins;
}

/** End-of-night list: today's comebacks, nearest first. Tapping one jumps to it on the map. */
export function ComebacksSheet(props: {
  open: boolean;
  onClose: () => void;
  pins: ComebackPin[];
  here: [number, number] | null;
  onPick: (p: ComebackPin) => void;
}) {
  const list = [...props.pins].sort((a, b) =>
    props.here ? km(props.here, [a.latitude, a.longitude]) - km(props.here, [b.latitude, b.longitude]) : a.updated_at < b.updated_at ? -1 : 1,
  );
  return (
    <Sheet open={props.open} onOpenChange={(v) => !v && props.onClose()}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[85vh] overflow-y-auto z-[1100]">
        <SheetHeader className="text-left mb-3">
          <SheetTitle className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5" /> Comebacks ({list.length})
          </SheetTitle>
          <SheetDescription>
            Doors that asked you to come back today, nearest first. Update the pin after you knock so it drops off this list.
          </SheetDescription>
        </SheetHeader>
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">No comebacks today. Mark a door "Come Back" when someone asks you to return.</p>
        ) : (
          <ol className="space-y-2">
            {list.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => props.onPick(p)}
                  className="w-full text-left rounded-lg border border-border px-3 py-2.5 hover:bg-accent flex items-start gap-3"
                >
                  <span className="h-6 w-6 rounded-full bg-[var(--pin-comeback)] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium truncate">{p.address ?? p.lead_name ?? "Door (no address)"}</span>
                    <span className="block text-xs text-muted-foreground">
                      Marked {new Date(p.updated_at).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).toLowerCase()}
                      {props.here ? ` · ${km(props.here, [p.latitude, p.longitude]) < 1 ? `${Math.round(km(props.here, [p.latitude, p.longitude]) * 1000)} m` : `${km(props.here, [p.latitude, p.longitude]).toFixed(1)} km`} away` : ""}
                    </span>
                    {p.notes && <span className="block text-xs mt-0.5 truncate">“{p.notes}”</span>}
                  </span>
                  <Navigation className="h-4 w-4 text-primary shrink-0 mt-1" />
                </button>
              </li>
            ))}
          </ol>
        )}
      </SheetContent>
    </Sheet>
  );
}
