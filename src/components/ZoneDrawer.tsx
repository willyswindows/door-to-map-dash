import { useEffect, useRef } from "react";
import { useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import type { LatLng } from "@/lib/zones";

interface ZoneDrawerProps {
  active: boolean;
  points: LatLng[];
  color: string;
}

/**
 * Visual layer that mirrors the in-progress polygon while admin is drawing.
 * - Connects current points with a dashed line
 * - Fills closed shape with a translucent overlay once 3+ points exist
 * - Drops a small dot at each tapped corner
 */
export function ZoneDrawer({ active, points, color }: ZoneDrawerProps) {
  const map = useMap();
  const mapsLib = useMapsLibrary("maps");
  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const polygonRef = useRef<google.maps.Polygon | null>(null);
  const markersRef = useRef<google.maps.Circle[]>([]);

  // Cleanup helper
  const clearAll = () => {
    polylineRef.current?.setMap(null);
    polylineRef.current = null;
    polygonRef.current?.setMap(null);
    polygonRef.current = null;
    for (const m of markersRef.current) m.setMap(null);
    markersRef.current = [];
  };

  useEffect(() => {
    if (!map || !mapsLib) return;
    if (!active) {
      clearAll();
      return;
    }

    const path = points.map(([lat, lng]) => ({ lat, lng }));

    // Polyline — connect points (open)
    if (!polylineRef.current) {
      polylineRef.current = new mapsLib.Polyline({
        map,
        path,
        strokeColor: color,
        strokeOpacity: 0,
        strokeWeight: 0,
        icons: [
          {
            icon: { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 3 },
            offset: "0",
            repeat: "12px",
          },
        ],
        clickable: false,
      });
    } else {
      polylineRef.current.setOptions({ path, strokeColor: color });
    }

    // Polygon fill preview (only when 3+ points)
    if (path.length >= 3) {
      if (!polygonRef.current) {
        polygonRef.current = new mapsLib.Polygon({
          map,
          paths: path,
          strokeColor: color,
          strokeOpacity: 0,
          fillColor: color,
          fillOpacity: 0.18,
          clickable: false,
        });
      } else {
        polygonRef.current.setOptions({ paths: path, strokeColor: color, fillColor: color });
      }
    } else if (polygonRef.current) {
      polygonRef.current.setMap(null);
      polygonRef.current = null;
    }

    // Corner dots — using Circle (radius scales with zoom; small enough to feel like a dot)
    while (markersRef.current.length > points.length) {
      const m = markersRef.current.pop();
      m?.setMap(null);
    }
    // Compute a small radius (~3px) using current zoom; fall back to 2 meters
    const zoom = map.getZoom() ?? 18;
    const radius = Math.max(0.5, 60 / Math.pow(2, zoom - 14));
    for (let i = 0; i < points.length; i++) {
      const [lat, lng] = points[i];
      const existing = markersRef.current[i];
      const opts: google.maps.CircleOptions = {
        center: { lat, lng },
        radius,
        fillColor: color,
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 2,
        clickable: false,
        zIndex: 999,
      };
      if (existing) {
        existing.setOptions(opts);
      } else {
        const c = new mapsLib.Circle({ map, ...opts });
        markersRef.current.push(c);
      }
    }
  }, [map, mapsLib, active, points, color]);

  useEffect(() => {
    return () => clearAll();
  }, []);

  return null;
}
