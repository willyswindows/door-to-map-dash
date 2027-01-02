import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { CheckCircle2, ChevronDown, CircleDashed, Eye, History } from "lucide-react";
import { PIN_TYPES } from "@/lib/pin-types";
import { PLANS, type PlanType } from "@/lib/pricing";
import { QuoteDetailsDialog, quoteStatusLabel } from "@/components/QuoteDetailsDialog";

export type JobberMatch = {
  jobber_property_id: string;
  client_name: string | null;
  address: string | null;
  street: string | null;
  latitude: number | null;
  longitude: number | null;
  jobs_done: number;
  jobs_open: number;
  last_done_at: string | null;
  is_plan_member: boolean | null;
  plan_title: string | null;
};
type JobberJob = { jobber_job_id: string; job_number: number | null; title: string | null; status: string | null; job_type: string | null; created_at: string | null; start_at: string | null; completed_at: string | null; visits_completed: number; last_completed_at: string | null; future_visits: number; unscheduled_visits: number };
type PastPin = { id: string; user_id: string; pin_type: string; created_at: string; updated_at: string };
type PastEvent = { id: string; pin_id: string; user_id: string; pin_type: string; created_at: string };
type PastQuote = { id: string; pin_id: string | null; user_id: string; first_name: string; last_name: string | null; plan: string; status: string; plan_status: string | null; first_visit_subtotal: number; created_at: string; booked_at: string | null; cancelled_at: string | null };

const M_LAT = 1 / 111_320; // degrees per metre (latitude)
const metres = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const dy = (aLat - bLat) / M_LAT;
  const dx = ((aLng - bLng) / M_LAT) * Math.cos((aLat * Math.PI) / 180);
  return Math.hypot(dx, dy);
};

/** "35451 Verado Ct, Abbotsford…" → { num: "35451", street: "verado" } */
export function houseKey(address: string | null | undefined) {
  const m = address?.trim().match(/^(\d+[a-z]?)\s+(.+?)(,|$)/i);
  if (!m) return null;
  const words = m[2].toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const skip = new Set(["n", "s", "e", "w", "north", "south", "east", "west"]);
  return { num: m[1].toLowerCase(), street: words.find((w) => !skip.has(w)) ?? words[0] ?? "" };
}

/** Find the Jobber property for a house: same house number + street, or failing that the closest within 25 m. */
export async function findJobberProperty(lat: number, lng: number, address: string | null | undefined): Promise<JobberMatch | null> {
  const key = houseKey(address);
  const span = 150 * M_LAT;
  const [{ data: near }, byNumber] = await Promise.all([
    supabase
      .from("jobber_property_summary")
      .select("jobber_property_id, client_name, address, street, latitude, longitude, jobs_done, jobs_open, last_done_at, is_plan_member, plan_title")
      .gte("latitude", lat - span)
      .lte("latitude", lat + span)
      .gte("longitude", lng - span * 1.6)
      .lte("longitude", lng + span * 1.6)
      .limit(80),
    key
      ? supabase
          .from("jobber_property_summary")
          .select("jobber_property_id, client_name, address, street, latitude, longitude, jobs_done, jobs_open, last_done_at, is_plan_member, plan_title")
          .ilike("street", `${key.num} %`)
          .limit(20)
      : Promise.resolve({ data: [] as JobberMatch[] }),
  ]);
  const all = [...((near ?? []) as JobberMatch[]), ...((byNumber.data ?? []) as JobberMatch[])];
  if (key) {
    const same = all.filter((p) => {
      const k = houseKey(p.street ?? p.address);
      if (!k || k.num !== key.num || k.street !== key.street) return false;
      // Same number + street name in another city is a different house.
      return p.latitude == null || metres(lat, lng, p.latitude, p.longitude!) < 2000;
    });
    if (same.length) return same[0];
  }
  const closest = all
    .filter((p) => p.latitude != null)
    .map((p) => ({ p, d: metres(lat, lng, p.latitude!, p.longitude!) }))
    .sort((a, b) => a.d - b.d)[0];
  return closest && closest.d <= 25 ? closest.p : null;
}

/** Everything we know about a house: Jobber customer status + earlier door knocks and quotes from the app. */
export function AddressHistory({
  lat,
  lng,
  address,
  currentPinId,
  jobber: preset,
}: {
  lat: number;
  lng: number;
  address: string | null;
  currentPinId?: string;
  jobber?: JobberMatch | null;
}) {
  const [jobber, setJobber] = useState<JobberMatch | null | undefined>(preset);
  const [jobs, setJobs] = useState<JobberJob[]>([]);
  const [events, setEvents] = useState<PastEvent[]>([]);
  const [quotes, setQuotes] = useState<PastQuote[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [openQuote, setOpenQuote] = useState<string | null>(null);
  const [showJobs, setShowJobs] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const match = preset !== undefined ? preset : await findJobberProperty(lat, lng, address);
      if (!live) return;
      setJobber(match);
      if (match) {
        const { data } = await supabase
          .from("jobber_jobs")
          .select("jobber_job_id, job_number, title, status, job_type, created_at, start_at, completed_at, visits_completed, last_completed_at, future_visits, unscheduled_visits")
          .eq("jobber_property_id", match.jobber_property_id);
        // A job whose visit day passed but was never marked complete doesn't count for anything, so leave it out.
        const sorted = ((data ?? []) as JobberJob[])
          .filter((j) => jobState(j) !== null)
          .sort((a, b) => (jobWhen(b) ?? "").localeCompare(jobWhen(a) ?? ""));
        if (live) setJobs(sorted);
      }

      // Other pins dropped on this same house over time (GPS drifts a few metres between visits).
      const span = 14 * M_LAT;
      const { data: pins } = await supabase
        .from("pins")
        .select("id, user_id, pin_type, created_at, updated_at")
        .gte("latitude", lat - span)
        .lte("latitude", lat + span)
        .gte("longitude", lng - span * 1.6)
        .lte("longitude", lng + span * 1.6)
        .limit(50);
      const pinIds = ((pins ?? []) as PastPin[]).map((p) => p.id);
      if (currentPinId && !pinIds.includes(currentPinId)) pinIds.push(currentPinId);
      const [{ data: ev }, { data: qs }] = await Promise.all([
        pinIds.length
          ? supabase.from("pin_events").select("id, pin_id, user_id, pin_type, created_at").in("pin_id", pinIds).order("created_at", { ascending: false }).limit(60)
          : Promise.resolve({ data: [] }),
        pinIds.length
          ? supabase
              .from("quotes")
              .select("id, pin_id, user_id, first_name, last_name, plan, status, plan_status, first_visit_subtotal, created_at, booked_at, cancelled_at")
              .in("pin_id", pinIds.filter((id) => id !== currentPinId))
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [] }),
      ]);
      if (!live) return;
      const evs = (ev ?? []) as PastEvent[];
      const qz = (qs ?? []) as PastQuote[];
      setEvents(evs);
      setQuotes(qz);
      const ids = [...new Set([...evs.map((e) => e.user_id), ...qz.map((q) => q.user_id)])];
      if (ids.length) {
        const { data: prof } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
        if (live) setNames(new Map((prof ?? []).map((p) => [p.id, p.full_name || p.email.split("@")[0]])));
      }
    })();
    return () => {
      live = false;
    };
  }, [lat, lng, address, currentPinId, preset]);

  const typeOf = (t: string) => PIN_TYPES.find((p) => p.value === t);
  const shownEvents = showAll ? events : events.slice(0, 5);

  return (
    <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
        <History className="h-3.5 w-3.5" /> History at this address
      </p>

      {/* Jobber */}
      {jobber === undefined ? (
        <div className="h-10 rounded-lg bg-muted animate-pulse" />
      ) : jobber ? (
        <div className="rounded-lg bg-card border border-border p-2.5">
          <div className="flex items-start gap-2">
            {jobber.is_plan_member ? (
              <CheckCircle2 className="h-5 w-5 text-violet-600 shrink-0" />
            ) : jobber.jobs_done > 0 ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            ) : (
              <CircleDashed className="h-5 w-5 text-muted-foreground shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{jobber.client_name ?? "Jobber client"}</p>
              <p className="text-xs text-muted-foreground">
                {jobber.is_plan_member
                  ? `Plan member${jobber.plan_title ? ` (${jobber.plan_title})` : ""}`
                  : jobber.jobs_done > 0
                    ? "Past customer"
                    : jobber.jobs_open > 0
                      ? "Booked, not done yet"
                      : "In Jobber, but we haven't done work here"}
                {jobber.jobs_done > 0
                  ? ` · ${jobber.jobs_done} job${jobber.jobs_done === 1 ? "" : "s"} done${jobber.last_done_at ? `, last ${format(new Date(jobber.last_done_at), "MMM yyyy")}` : ""}`
                  : ""}
                {jobber.jobs_done > 0 && jobber.jobs_open > 0 ? " · more booked" : ""}
              </p>
            </div>
          </div>
          {jobs.length > 0 && (
            <>
              <button type="button" onClick={() => setShowJobs((v) => !v)} className="mt-1.5 text-xs font-medium text-primary inline-flex items-center gap-1">
                {showJobs ? "Hide jobs" : `See ${jobs.length} job${jobs.length === 1 ? "" : "s"}`}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showJobs ? "rotate-180" : ""}`} />
              </button>
              {showJobs && (
                <ul className="mt-1.5 space-y-1">
                  {jobs.map((j) => {
                    const state = jobState(j)!;
                    const when = jobWhen(j);
                    return (
                      <li key={j.jobber_job_id} className="text-xs flex justify-between gap-2">
                        <span className="truncate">
                          {j.title || "Job"}
                          {j.job_number ? <span className="text-muted-foreground"> #{j.job_number}</span> : null}
                        </span>
                        <span className={`shrink-0 ${state === "done" ? "text-emerald-700" : "text-sky-700"}`}>
                          {state === "done"
                            ? `Done${j.visits_completed > 1 ? ` ×${j.visits_completed}` : ""}${when ? ` · last ${format(new Date(when), "MMM yyyy")}` : ""}`
                            : j.future_visits > 0 && j.start_at
                              ? `Booked ${format(new Date(j.start_at), "MMM d")}`
                              : "Booked, not scheduled"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Not a Jobber client.</p>
      )}

      {/* Earlier D2D quotes at this house */}
      {quotes.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase text-muted-foreground">Earlier quotes from the app</p>
          {quotes.map((q) => {
            const st = quoteStatusLabel(q);
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setOpenQuote(q.id)}
                className="w-full text-left rounded-lg bg-card border border-border px-2.5 py-2 flex items-center gap-2 hover:bg-accent"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">
                    {q.first_name} {q.last_name ?? ""}
                    <span className={`ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${st.tone}`}>{st.label}</span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {PLANS[q.plan as PlanType]?.label ?? q.plan} · {format(new Date(q.created_at), "MMM d, yyyy")} · {names.get(q.user_id) ?? "rep"}
                  </p>
                </div>
                <span className="text-sm tabular-nums">${Number(q.first_visit_subtotal).toLocaleString()}</span>
                <Eye className="h-4 w-4 text-muted-foreground" />
              </button>
            );
          })}
        </div>
      )}

      {/* Door knocks */}
      {events.length > 0 ? (
        <div>
          <p className="text-[11px] font-semibold uppercase text-muted-foreground mb-1">Door knocks</p>
          <ul className="space-y-0.5">
            {shownEvents.map((e) => {
              const t = typeOf(e.pin_type);
              return (
                <li key={e.id} className="text-xs flex justify-between gap-2">
                  <span>
                    {t?.emoji} {t?.label ?? e.pin_type}
                  </span>
                  <span className="text-muted-foreground shrink-0">
                    {format(new Date(e.created_at), "MMM d, yyyy")} · {names.get(e.user_id) ?? "rep"}
                  </span>
                </li>
              );
            })}
          </ul>
          {events.length > 5 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs text-primary font-medium mt-1">
              {showAll ? "Show less" : `Show all ${events.length}`}
            </button>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No earlier door knocks logged here.</p>
      )}

      <QuoteDetailsDialog quoteId={openQuote} onClose={() => setOpenQuote(null)} />
    </div>
  );
}

/** done = a visit marked complete; booked = future or unscheduled visits; null = neither (e.g. visit passed, never marked complete). */
function jobState(j: JobberJob): "done" | "booked" | null {
  if (j.visits_completed > 0 || j.completed_at) return "done";
  if (j.future_visits > 0 || j.unscheduled_visits > 0) return "booked";
  return null;
}
function jobWhen(j: JobberJob) {
  return jobState(j) === "done" ? (j.last_completed_at ?? j.completed_at) : j.start_at ?? j.created_at;
}
