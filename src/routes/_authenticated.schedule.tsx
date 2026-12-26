import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getScheduleFn } from "@/lib/schedule.functions";
import type { Block } from "@/lib/schedule";
import { Button } from "@/components/ui/button";
import { OpenSlotsList } from "@/components/OpenSlots";
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

export const Route = createFileRoute("/_authenticated/schedule")({
  head: () => ({
    meta: [
      { title: "Schedule — Field Sales" },
      { name: "description", content: "When and where the crews are booked." },
    ],
  }),
  component: SchedulePage,
});

const TZ = "America/Vancouver";
type Day = { date: string; holiday: string | null; off: string[]; crews: { crewId: string; crewName: string; people: string; blocks: Block[] }[] };

const todayLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const shift = (date: string, n: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const t = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).toLowerCase().replace(":00", "");

// Timeline spans 7 am – 6 pm.
const DAY_FROM = 7 * 60;
const DAY_TO = 18 * 60;
const minutesOf = (iso: string) => {
  const [h, m] = new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  return h * 60 + m;
};
const pct = (min: number) => `${Math.min(100, Math.max(0, ((min - DAY_FROM) / (DAY_TO - DAY_FROM)) * 100))}%`;

function SchedulePage() {
  const [from, setFrom] = useState(todayLocal());
  const [days, setDays] = useState<Day[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noCrews, setNoCrews] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Rep's location, to sort openings nearest first (falls back to no location).
  const [here, setHere] = useState<{ lat: number | null; lng: number | null } | null>(null);
  const [hereReady, setHereReady] = useState(false);
  useEffect(() => {
    if (!navigator.geolocation) return setHereReady(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setHereReady(true);
      },
      () => setHereReady(true),
      { timeout: 6000, maximumAge: 300_000 },
    );
  }, []);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return;
      const res = await getScheduleFn({ data: { accessToken: token, fromDate: from, days: 7, refresh } }).catch(() => null);
      setLoading(false);
      if (!res) return setError("Couldn't reach the server.");
      if (!res.ok) return setError(res.error);
      setDays(res.days);
      setNoCrews(res.noCrews);
      setSyncedAt(res.syncedAt);
    },
    [from],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-24">
      <header className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Schedule</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            From Jobber{syncedAt ? ` · updated ${formatDistanceToNow(new Date(syncedAt), { addSuffix: true })}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setFrom(shift(from, -7))} aria-label="Previous week">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" className="h-9" onClick={() => setFrom(todayLocal())}>
            Today
          </Button>
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setFrom(shift(from, 7))} aria-label="Next week">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => load(true)} disabled={loading} aria-label="Refresh from Jobber">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      <section className="rounded-xl border border-border bg-card p-3 mb-4">
        <h2 className="text-sm font-semibold mb-1">Openings to fill (next 2 weeks)</h2>
        <p className="text-xs text-muted-foreground mb-2">Crews already booked in these areas with room left. Nearest to you first.</p>
        <OpenSlotsList coords={here} enabled={hereReady} limit={5} />
      </section>
      {error && <p className="text-sm text-destructive mb-3">{error}</p>}
      {noCrews && <p className="text-sm text-muted-foreground mb-3">No crews set up yet. An admin can add them under Profile → Crews.</p>}
      {!days && !error && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-10 justify-center">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the Jobber schedule…
        </div>
      )}

      <div className="space-y-4">
        {days?.map((d) => (
          <section key={d.date} className="rounded-xl border border-border bg-card p-3">
            <h2 className="text-sm font-semibold mb-2 flex flex-wrap items-center gap-x-2">
              {dayLabel(d.date)}
              {d.holiday && <span className="text-xs font-medium text-amber-600">{d.holiday} · closed</span>}
              {d.off.length > 0 && <span className="text-xs font-normal text-muted-foreground">Off: {d.off.join(", ")}</span>}
            </h2>
            {d.crews.length === 0 && !d.holiday && <p className="text-xs text-muted-foreground">No crews working.</p>}
            <div className="space-y-3">
              {d.crews.map((c) => (
                <div key={c.crewId}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium">
                      {c.crewName}
                      {c.people && c.people !== c.crewName && <span className="font-normal text-muted-foreground"> · {c.people}</span>}
                    </span>
                    <span className="text-muted-foreground">{c.blocks.length ? `${c.blocks.length} booked` : "Open all day"}</span>
                  </div>
                  <div className="relative h-7 rounded-md bg-muted overflow-hidden">
                    {c.blocks.map((b, i) => (
                      <div
                        key={i}
                        className={`absolute top-0 bottom-0 rounded-sm border-l border-background ${b.estimated ? "bg-primary/40" : "bg-primary/80"}`}
                        style={{ left: pct(minutesOf(b.start)), width: `calc(${pct(minutesOf(b.end))} - ${pct(minutesOf(b.start))})` }}
                        title={`${t(b.start)}–${t(b.end)}${b.city ? ` · ${b.city}` : ""}`}
                      />
                    ))}
                  </div>
                  {c.blocks.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                      {c.blocks.map((b, i) => (
                        <span key={i}>
                          {b.estimated ? "≈ " : ""}
                          {t(b.start)}–{t(b.end)}
                          {b.city ? ` · ${b.city}` : ""}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {days && <p className="text-[11px] text-muted-foreground mt-4">≈ = all-day job in Jobber; time estimated from its price.</p>}
    </div>
  );
}
