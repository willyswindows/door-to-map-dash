import { useEffect, useRef, useState } from "react";
import { useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { supabase } from "@/integrations/supabase/client";
import type { JobberMatch } from "@/components/AddressHistory";

type Bounds = { north: number; south: number; east: number; west: number };

const COLORS = { plan: "#7c3aed", done: "#059669", booked: "#0284c7", client: "#64748b" } as const;
export const customerKind = (c: JobberMatch) => (c.is_plan_member ? "plan" : c.jobs_done > 0 ? "done" : c.jobs_open > 0 ? "booked" : "client");

/**
 * Small house badges for Jobber clients, only when zoomed in to street level (keeps the map fast).
 * Purple = plan member, green = we've done work there, blue = job booked, grey = in Jobber but no work yet.
 */
export function CustomersLayer({ bounds, enabled, onSelect }: { bounds: Bounds | null; enabled: boolean; onSelect: (c: JobberMatch) => void }) {
  const map = useMap();
  const markerLib = useMapsLibrary("marker");
  const [rows, setRows] = useState<JobberMatch[]>([]);
  const markers = useRef(new Map<string, google.maps.marker.AdvancedMarkerElement>());
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

  const zoomedIn = !!bounds && bounds.north - bounds.south <= 0.02;

  useEffect(() => {
    if (!enabled || !zoomedIn || !bounds) {
      setRows([]);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from("jobber_property_summary")
        .select("jobber_property_id, client_name, address, street, latitude, longitude, jobs_done, jobs_open, last_done_at, is_plan_member, plan_title")
        .gte("latitude", bounds.south)
        .lte("latitude", bounds.north)
        .gte("longitude", bounds.west)
        .lte("longitude", bounds.east)
        .limit(1500);
      if (live) setRows((data ?? []) as JobberMatch[]);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [enabled, zoomedIn, bounds?.north, bounds?.south, bounds?.east, bounds?.west]);

  useEffect(() => {
    if (!map || !markerLib) return;
    const keep = new Set(rows.map((r) => r.jobber_property_id));
    for (const [id, m] of markers.current) {
      if (!keep.has(id)) {
        m.map = null;
        markers.current.delete(id);
      }
    }
    for (const r of rows) {
      if (r.latitude == null || r.longitude == null || markers.current.has(r.jobber_property_id)) continue;
      const el = document.createElement("div");
      const kind = customerKind(r);
      el.title = `${r.client_name ?? "Jobber client"}${kind === "plan" ? " (plan member)" : kind === "done" ? " (past customer)" : ""}`;
      el.style.cssText = `width:22px;height:22px;border-radius:6px;background:${COLORS[kind]};color:#fff;display:flex;align-items:center;justify-content:center;font:700 11px system-ui;box-shadow:0 1px 3px rgba(0,0,0,.4);border:2px solid #fff;transform:translate(12px,6px)`;
      el.textContent = kind === "plan" ? "P" : kind === "done" ? "✓" : kind === "booked" ? "•" : "J";
      const m = new markerLib.AdvancedMarkerElement({ map, position: { lat: r.latitude, lng: r.longitude }, content: el, zIndex: 5, gmpClickable: true });
      m.addListener("click", () => selectRef.current(r));
      markers.current.set(r.jobber_property_id, m);
    }
  }, [map, markerLib, rows]);

  useEffect(
    () => () => {
      for (const m of markers.current.values()) m.map = null;
      markers.current.clear();
    },
    [],
  );

  return null;
}
