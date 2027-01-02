import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { format } from "date-fns";
import { Users } from "lucide-react";
import { jobberImportFn } from "@/lib/jobber-import.functions";
import { getGoogleMapsKey } from "@/lib/maps-key.functions";

type State = { properties_done_at: string | null; jobs_done_at: string | null; properties_count: number | null; jobs_count: number | null };

async function token() {
  return (await supabase.auth.getSession()).data.session?.access_token ?? "";
}

async function loadGoogle(): Promise<typeof google | null> {
  const w = window as unknown as { google?: typeof google };
  if (w.google?.maps?.Geocoder) return w.google;
  const { key } = (await getGoogleMapsKey()) as { key?: string };
  if (!key) return null;
  await new Promise<void>((resolve, reject) => {
    const cb = `__gm_${Date.now()}`;
    (window as unknown as Record<string, () => void>)[cb] = () => resolve();
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=${cb}&loading=async`;
    s.async = true;
    s.onerror = () => reject(new Error("Couldn't load Google Maps"));
    document.head.appendChild(s);
  });
  return w.google ?? null;
}

/** Admin: copy Jobber clients/properties/jobs into the app so reps see past customers at the door. */
export function JobberCustomersAdmin() {
  const [state, setState] = useState<State | null>(null);
  const [missing, setMissing] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  const refresh = async () => {
    const [{ data }, { count }] = await Promise.all([
      supabase.from("jobber_import_state").select("*").eq("id", 1).maybeSingle(),
      supabase.from("jobber_properties").select("*", { count: "exact", head: true }).is("latitude", null).eq("geocode_failed", false),
    ]);
    setState((data as State | null) ?? null);
    setMissing(count ?? 0);
  };
  useEffect(() => {
    void refresh();
  }, []);

  const runImport = async () => {
    setBusy("Importing properties…");
    setProgress(0);
    let total = 0;
    try {
      for (const phase of ["properties", "jobs"] as const) {
        setBusy(phase === "properties" ? "Importing clients and properties…" : "Importing jobs…");
        let cursor: string | null = null;
        let rows = 0;
        let waits = 0;
        for (;;) {
          const res: Awaited<ReturnType<typeof jobberImportFn>> = await jobberImportFn({ data: { accessToken: await token(), phase, cursor } });
          if (!res.ok) throw new Error(res.error);
          rows += res.rows ?? 0;
          total += res.rows ?? 0;
          const label = `${phase === "properties" ? "Properties" : "Jobs"}: ${rows} imported`;
          if (res.throttled) {
            // Jobber limits how fast we can read. Wait for it to refill, then carry on from the same spot.
            if (++waits > 30) throw new Error("Jobber kept asking us to slow down. Try again in a few minutes.");
            cursor = res.next || cursor;
            setBusy(`${label}… Jobber asked us to slow down, continuing in 20 seconds…`);
            await new Promise((r) => setTimeout(r, 20_000));
            continue;
          }
          waits = 0;
          cursor = res.next ?? null;
          setProgress((p) => Math.min(95, p + 3));
          setBusy(`${label}…`);
          if (!cursor) break;
          await new Promise((r) => setTimeout(r, 1_500)); // pace requests so Jobber doesn't throttle
        }
      }
      setProgress(100);
      toast.success(`Imported ${total} records from Jobber`);
    } catch (e) {
      toast.error(`Import stopped: ${e instanceof Error ? e.message : e}`);
    }
    setBusy(null);
    await refresh();
  };

  const locate = async () => {
    setBusy("Finding map locations…");
    setProgress(0);
    try {
      const g = await loadGoogle();
      if (!g) throw new Error("Google Maps isn't available");
      const geocoder = new g.maps.Geocoder();
      const { data: rows } = await supabase
        .from("jobber_properties")
        .select("jobber_property_id, address")
        .is("latitude", null)
        .eq("geocode_failed", false)
        .limit(3000);
      const list = rows ?? [];
      let done = 0;
      let found = 0;
      for (const r of list) {
        let lat: number | null = null;
        let lng: number | null = null;
        if (r.address) {
          try {
            const { results } = await geocoder.geocode({ address: `${r.address}, Canada`, region: "ca" });
            const loc = results[0]?.geometry.location;
            if (loc) ((lat = loc.lat()), (lng = loc.lng()));
          } catch {
            // no match: marked below
          }
        }
        await supabase
          .from("jobber_properties")
          .update(lat != null ? { latitude: lat, longitude: lng } : { geocode_failed: true })
          .eq("jobber_property_id", r.jobber_property_id);
        if (lat != null) found++;
        done++;
        setProgress(Math.round((done / list.length) * 100));
        setBusy(`Finding map locations… ${done} of ${list.length}`);
        await new Promise((res) => setTimeout(res, 120)); // stay under Google's rate limit
      }
      toast.success(`Placed ${found} of ${list.length} addresses on the map`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
    await refresh();
  };

  return (
    <section className="mt-6">
      <div className="flex items-center gap-2 mb-3 px-1">
        <Users className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Jobber customers on the map</h2>
      </div>
      <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
        <p className="text-sm text-muted-foreground">
          Shows reps who we've done work for at each house. New clients and jobs update automatically once imported.
        </p>
        <p className="text-sm">
          {state?.properties_done_at
            ? `${state.properties_count ?? 0} properties and ${state.jobs_count ?? 0} jobs · imported ${format(new Date(state.jobs_done_at ?? state.properties_done_at), "MMM d, h:mm a")}`
            : "Not imported yet."}
        </p>
        {busy && (
          <div className="space-y-1.5">
            <Progress value={progress} />
            <p className="text-xs text-muted-foreground">{busy} Keep this page open.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void runImport()} disabled={!!busy}>
            {state?.properties_done_at ? "Re-import from Jobber" : "Import from Jobber"}
          </Button>
          {!!missing && (
            <Button variant="outline" onClick={() => void locate()} disabled={!!busy}>
              Place {missing} addresses on the map
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
