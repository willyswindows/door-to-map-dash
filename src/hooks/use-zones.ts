import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { ZoneWithAssignees, LatLng } from "@/lib/zones";

/**
 * Loads all zones the current user can see (RLS handles filtering for reps),
 * enriched with assignee profile info. Subscribes to realtime changes.
 */
export function useZones() {
  const [zones, setZones] = useState<ZoneWithAssignees[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [zonesRes, assigneesRes, profilesRes] = await Promise.all([
      supabase.from("zones").select("*").order("starts_on", { ascending: true }),
      supabase.from("zone_assignees").select("*"),
      supabase.from("profiles").select("id, full_name, email"),
    ]);
    if (zonesRes.error) {
      setLoading(false);
      return;
    }
    const profileMap = new Map(
      (profilesRes.data ?? []).map((p) => [p.id, { full_name: p.full_name, email: p.email }]),
    );
    const assigneesByZone = new Map<string, { user_id: string; full_name: string | null; email: string }[]>();
    for (const a of assigneesRes.data ?? []) {
      const arr = assigneesByZone.get(a.zone_id) ?? [];
      const prof = profileMap.get(a.user_id);
      arr.push({
        user_id: a.user_id,
        full_name: prof?.full_name ?? null,
        email: prof?.email ?? "Unknown",
      });
      assigneesByZone.set(a.zone_id, arr);
    }
    const enriched: ZoneWithAssignees[] = (zonesRes.data ?? []).map((z) => ({
      ...z,
      polygon: z.polygon as unknown as LatLng[],
      assignees: assigneesByZone.get(z.id) ?? [],
    }));
    setZones(enriched);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const channel = supabase
      .channel("zones-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "zones" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "zone_assignees" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  return { zones, loading, reload: load };
}
