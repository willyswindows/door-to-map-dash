import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { LatLng, RouteAssignment, RouteCity, RouteRow } from "@/lib/routes";

export interface Person {
  id: string;
  full_name: string | null;
  email: string;
}

/** Cities, routes, assignments and people, kept live with realtime. */
export function useRoutes() {
  const [cities, setCities] = useState<RouteCity[]>([]);
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [assignments, setAssignments] = useState<RouteAssignment[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [c, r, a, p] = await Promise.all([
      supabase.from("route_cities").select("id, name, sort").order("sort").order("name"),
      supabase.from("routes").select("id, city_id, number, nickname, polygon, color, notes, door_estimate").order("number"),
      supabase.from("route_assignments").select("id, route_id, user_id, starts_on, ends_on").order("starts_on"),
      supabase.from("profiles").select("id, full_name, email").order("full_name"),
    ]);
    setCities(c.data ?? []);
    setRoutes((r.data ?? []).map((x) => ({ ...x, polygon: x.polygon as unknown as LatLng[] })));
    setAssignments(a.data ?? []);
    setPeople((p.data as Person[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const ch = supabase
      .channel("routes-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "routes" }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "route_assignments" }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "route_cities" }, () => void load())
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [load]);

  return { cities, routes, assignments, people, loading, reload: load };
}

export const personName = (people: Person[], id: string) => {
  const p = people.find((x) => x.id === id);
  return p?.full_name || p?.email || "Someone";
};
