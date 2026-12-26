import { useEffect, useRef } from "react";
import { useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import type { RouteRow } from "@/lib/routes";

/**
 * Route outlines with a "Abbotsford 3" label in the middle. Not clickable, so taps still drop pins.
 * Highlighted routes (the rep's route today, or the one being viewed) are drawn bolder.
 */
export function RoutesLayer({ routes, cityName, highlight }: { routes: RouteRow[]; cityName: (id: string) => string | undefined; highlight: Set<string> }) {
  const map = useMap();
  const maps = useMapsLibrary("maps");
  const markerLib = useMapsLibrary("marker");
  const polys = useRef(new Map<string, google.maps.Polygon>());
  const labels = useRef(new Map<string, google.maps.marker.AdvancedMarkerElement>());

  useEffect(() => {
    if (!map || !maps || !markerLib) return;
    const keep = new Set(routes.map((r) => r.id));
    for (const [id, p] of polys.current) if (!keep.has(id)) { p.setMap(null); polys.current.delete(id); }
    for (const [id, m] of labels.current) if (!keep.has(id)) { m.map = null; labels.current.delete(id); }

    for (const r of routes) {
      const hi = highlight.has(r.id);
      const opts: google.maps.PolygonOptions = {
        paths: r.polygon.map(([lat, lng]) => ({ lat, lng })),
        strokeColor: r.color,
        strokeOpacity: hi ? 1 : 0.75,
        strokeWeight: hi ? 4 : 2,
        fillColor: r.color,
        fillOpacity: hi ? 0.15 : 0.04,
        clickable: false,
        zIndex: hi ? 3 : 1,
      };
      const existing = polys.current.get(r.id);
      if (existing) existing.setOptions(opts);
      else polys.current.set(r.id, new maps.Polygon({ ...opts, map }));

      const lat = r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length;
      const lng = r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length;
      const text = `${cityName(r.city_id) ?? "Route"} ${r.number}`;
      let label = labels.current.get(r.id);
      if (!label) {
        const el = document.createElement("div");
        label = new markerLib.AdvancedMarkerElement({ map, position: { lat, lng }, content: el, zIndex: 1 });
        labels.current.set(r.id, label);
      }
      label.position = { lat, lng };
      const el = label.content as HTMLDivElement;
      el.textContent = text;
      el.style.cssText = `pointer-events:none;font:600 11px system-ui,sans-serif;color:#fff;background:${r.color};padding:2px 7px;border-radius:999px;box-shadow:0 1px 3px rgba(0,0,0,.35);opacity:${hi ? 1 : 0.85};white-space:nowrap`;
    }
  }, [map, maps, markerLib, routes, cityName, highlight]);

  useEffect(
    () => () => {
      for (const p of polys.current.values()) p.setMap(null);
      for (const m of labels.current.values()) m.map = null;
    },
    [],
  );
  return null;
}
