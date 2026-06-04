import { useEffect, useMemo, useRef } from "react";
import { useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { MarkerClusterer, SuperClusterAlgorithm } from "@googlemaps/markerclusterer";
import { getPinConfig, type PinType } from "@/lib/pin-types";

export type ClusterPin = {
  id: string;
  latitude: number;
  longitude: number;
  pin_type: PinType;
};

interface Props {
  pins: ClusterPin[];
  onPinSelect: (id: string) => void;
}

/**
 * Imperative, clustered marker layer. Renders thousands of pins efficiently
 * by using native google.maps AdvancedMarkerElements + MarkerClusterer
 * instead of one React component per pin.
 */
export function ClusteredPinsLayer({ pins, onPinSelect }: Props) {
  const map = useMap();
  const markerLib = useMapsLibrary("marker") as google.maps.MarkerLibrary | null;
  const clustererRef = useRef<MarkerClusterer | null>(null);
  const markersRef = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);

  // Stable signature so we only rebuild when pins actually change
  const signature = useMemo(
    () =>
      pins
        .map((p) => `${p.id}:${p.pin_type}:${p.latitude.toFixed(6)},${p.longitude.toFixed(6)}`)
        .join("|"),
    [pins],
  );

  useEffect(() => {
    if (!map || !markerLib) return;

    // Clear previous
    if (clustererRef.current) {
      clustererRef.current.clearMarkers();
      clustererRef.current.setMap(null);
      clustererRef.current = null;
    }
    for (const m of markersRef.current) m.map = null;
    markersRef.current = [];

    const { AdvancedMarkerElement } = markerLib;
    const valid = pins.filter(
      (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude),
    );

    const markers = valid.map((pin) => {
      const cfg = getPinConfig(pin.pin_type);
      const el = document.createElement("div");
      el.className = "house-pin";
      el.innerHTML = `
        <svg viewBox="0 0 32 38" xmlns="http://www.w3.org/2000/svg" width="28" height="33">
          <path d="M16 1 L2 12 L2 32 Q2 36 6 36 L26 36 Q30 36 30 32 L30 12 Z"
            fill="${cfg.color}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
          <circle cx="16" cy="33" r="1.6" fill="#ffffff" opacity="0.85"/>
        </svg>
        <span class="pin-emoji">${cfg.emoji}</span>`;

      const marker = new AdvancedMarkerElement({
        position: { lat: pin.latitude, lng: pin.longitude },
        content: el,
      });
      marker.addListener("click", () => onPinSelect(pin.id));
      return marker;
    });

    markersRef.current = markers;

    clustererRef.current = new MarkerClusterer({
      map,
      markers,
      algorithm: new SuperClusterAlgorithm({ radius: 80, maxZoom: 18 }),
    });

    return () => {
      if (clustererRef.current) {
        clustererRef.current.clearMarkers();
        clustererRef.current.setMap(null);
        clustererRef.current = null;
      }
      for (const m of markersRef.current) m.map = null;
      markersRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, markerLib, signature, onPinSelect]);

  return null;
}
