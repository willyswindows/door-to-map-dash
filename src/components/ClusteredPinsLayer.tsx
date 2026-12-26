import { useEffect, useRef } from "react";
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
  // id → marker (and the type it was drawn with), kept across updates so only changes are redrawn.
  const markersRef = useRef(new Map<string, { marker: google.maps.marker.AdvancedMarkerElement; type: PinType; key: string }>());
  // Latest tap handler without rebuilding markers when the parent re-renders.
  const selectRef = useRef(onPinSelect);
  selectRef.current = onPinSelect;

  // Create the clusterer once per map.
  useEffect(() => {
    if (!map || !markerLib) return;
    clustererRef.current = new MarkerClusterer({
      map,
      markers: [],
      algorithm: new SuperClusterAlgorithm({ radius: 80, maxZoom: 18 }),
    });
    const markers = markersRef.current;
    return () => {
      clustererRef.current?.clearMarkers();
      clustererRef.current?.setMap(null);
      clustererRef.current = null;
      for (const { marker } of markers.values()) marker.map = null;
      markers.clear();
    };
  }, [map, markerLib]);

  // Diff the pin list against what's drawn: add new, drop gone, redraw changed.
  useEffect(() => {
    const clusterer = clustererRef.current;
    if (!clusterer || !markerLib) return;
    const { AdvancedMarkerElement } = markerLib;
    const drawn = markersRef.current;
    const next = new Set<string>();
    const toAdd: google.maps.marker.AdvancedMarkerElement[] = [];
    const toRemove: google.maps.marker.AdvancedMarkerElement[] = [];

    for (const pin of pins) {
      if (!Number.isFinite(pin.latitude) || !Number.isFinite(pin.longitude)) continue;
      next.add(pin.id);
      const key = `${pin.pin_type}:${pin.latitude.toFixed(6)},${pin.longitude.toFixed(6)}`;
      const existing = drawn.get(pin.id);
      if (existing && existing.key === key) continue;
      if (existing) toRemove.push(existing.marker);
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
      const marker = new AdvancedMarkerElement({ position: { lat: pin.latitude, lng: pin.longitude }, content: el });
      const id = pin.id;
      marker.addListener("click", () => selectRef.current(id));
      drawn.set(id, { marker, type: pin.pin_type, key });
      toAdd.push(marker);
    }
    for (const [id, { marker }] of drawn) {
      if (!next.has(id)) {
        toRemove.push(marker);
        drawn.delete(id);
      }
    }
    if (toRemove.length) clusterer.removeMarkers(toRemove, true);
    if (toAdd.length) clusterer.addMarkers(toAdd, true);
    if (toRemove.length || toAdd.length) clusterer.render();
  }, [pins, markerLib]);

  return null;
}
