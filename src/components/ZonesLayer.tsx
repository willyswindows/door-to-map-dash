import { useEffect, useRef } from "react";
import { useMap, useMapsLibrary, AdvancedMarker } from "@vis.gl/react-google-maps";
import { polygonCenter, type ZoneWithAssignees, getZoneActivity, formatZoneRange, isZoneActiveToday } from "@/lib/zones";
import { cn } from "@/lib/utils";

interface ZonesLayerProps {
  zones: ZoneWithAssignees[];
  onZoneClick?: (zoneId: string) => void;
}

/** Renders saved zones as colored polygons + a center label chip per zone. */
export function ZonesLayer({ zones, onZoneClick }: ZonesLayerProps) {
  const map = useMap();
  const mapsLib = useMapsLibrary("maps");
  const polysRef = useRef<Map<string, google.maps.Polygon>>(new Map());

  useEffect(() => {
    if (!map || !mapsLib) return;
    const existing = polysRef.current;
    const nextIds = new Set(zones.map((z) => z.id));

    // Remove polygons no longer present
    for (const [id, poly] of existing.entries()) {
      if (!nextIds.has(id)) {
        google.maps.event.clearInstanceListeners(poly);
        poly.setMap(null);
        existing.delete(id);
      }
    }

    // Add or update polygons
    for (const z of zones) {
      const path = z.polygon.map(([lat, lng]) => ({ lat, lng }));
      const active = isZoneActiveToday(z);
      const opts: google.maps.PolygonOptions = {
        paths: path,
        strokeColor: z.color,
        strokeOpacity: active ? 0.95 : 0.7,
        strokeWeight: active ? 3 : 2,
        fillColor: z.color,
        fillOpacity: active ? 0.22 : 0.12,
        clickable: true,
        zIndex: active ? 50 : 10,
      };

      let poly = existing.get(z.id);
      if (!poly) {
        poly = new mapsLib.Polygon(opts);
        poly.setMap(map);
        poly.addListener("click", () => onZoneClick?.(z.id));
        existing.set(z.id, poly);
      } else {
        poly.setOptions(opts);
      }
    }
  }, [map, mapsLib, zones, onZoneClick]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      for (const poly of polysRef.current.values()) {
        google.maps.event.clearInstanceListeners(poly);
        poly.setMap(null);
      }
      polysRef.current.clear();
    };
  }, []);

  return (
    <>
      {zones.map((z) => {
        const center = polygonCenter(z.polygon);
        if (!center) return null;
        const activity = getZoneActivity(z.activity);
        const active = isZoneActiveToday(z);
        return (
          <AdvancedMarker
            key={z.id}
            position={{ lat: center[0], lng: center[1] }}
            onClick={() => onZoneClick?.(z.id)}
            zIndex={active ? 100 : 20}
          >
            <button
              type="button"
              className={cn(
                "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg border-2 border-white/90 backdrop-blur transition-transform hover:scale-105",
                active && "animate-zone-pulse",
              )}
              style={{ background: z.color }}
              title={`${z.name} · ${formatZoneRange(z.starts_on, z.ends_on)}`}
            >
              <span>{activity.emoji}</span>
              <span className="max-w-[140px] truncate">{z.name}</span>
              <span className="opacity-80">· {formatZoneRange(z.starts_on, z.ends_on)}</span>
            </button>
          </AdvancedMarker>
        );
      })}
    </>
  );
}
