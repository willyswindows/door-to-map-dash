import { useEffect, useRef } from "react";
import L, { type LatLngTuple, type Map as LeafletMap } from "leaflet";
import { Locate } from "lucide-react";
import { getPinConfig, type PinType } from "@/lib/pin-types";

L.Icon.Default.mergeOptions({
  iconUrl: "data:image/png;base64,iVBORw0KGgo=",
  iconRetinaUrl: "data:image/png;base64,iVBORw0KGgo=",
  shadowUrl: "data:image/png;base64,iVBORw0KGgo=",
});

type MapPin = {
  id: string;
  latitude: number;
  longitude: number;
  pin_type: PinType;
};

interface PinsMapProps {
  center: LatLngTuple;
  zoom: number;
  userPos: LatLngTuple | null;
  pins: MapPin[];
  onMapClick: (lat: number, lng: number) => void;
  onPinSelect: (pinId: string) => void;
}

function makePinIcon(type: PinType) {
  const cfg = getPinConfig(type);
  return L.divIcon({
    className: "",
    iconSize: [32, 42],
    iconAnchor: [16, 38],
    html: `<div class="pin-marker" style="background:${cfg.color};color:#fff;"><span>${cfg.emoji}</span></div>`,
  });
}

const userLocationIcon = L.divIcon({
  className: "",
  iconSize: [18, 18],
  iconAnchor: [9, 9],
  html: `<div style="width:18px;height:18px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 2px rgba(59,130,246,0.4),0 2px 6px rgba(0,0,0,0.3);"></div>`,
});

function resetLeafletContainer(element: HTMLDivElement) {
  const leafletElement = element as HTMLDivElement & { _leaflet_id?: number };
  if (leafletElement._leaflet_id) {
    delete leafletElement._leaflet_id;
  }
  element.innerHTML = "";
}

export function PinsMap({ center, zoom, userPos, pins, onMapClick, onPinSelect }: PinsMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const pinsLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const onMapClickRef = useRef(onMapClick);
  const onPinSelectRef = useRef(onPinSelect);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
    onPinSelectRef.current = onPinSelect;
  }, [onMapClick, onPinSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    resetLeafletContainer(container);

    const map = L.map(container, { zoomControl: false }).setView(center, zoom);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    const pinsLayer = L.layerGroup().addTo(map);
    pinsLayerRef.current = pinsLayer;

    map.on("click", (event) => {
      onMapClickRef.current(event.latlng.lat, event.latlng.lng);
    });

    mapRef.current = map;
    requestAnimationFrame(() => map.invalidateSize());

    return () => {
      map.off();
      pinsLayer.clearLayers();
      pinsLayerRef.current = null;
      userMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      resetLeafletContainer(container);
    };
  }, [center, zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(center, zoom);
  }, [center, zoom]);

  useEffect(() => {
    const pinsLayer = pinsLayerRef.current;
    if (!pinsLayer) return;

    pinsLayer.clearLayers();

    pins.forEach((pin) => {
      const marker = L.marker([pin.latitude, pin.longitude], {
        icon: makePinIcon(pin.pin_type),
      });

      marker.on("click", () => {
        onPinSelectRef.current(pin.id);
      });

      marker.addTo(pinsLayer);
    });
  }, [pins]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!userPos) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }

    if (!userMarkerRef.current) {
      userMarkerRef.current = L.marker(userPos, {
        icon: userLocationIcon,
        interactive: false,
      }).addTo(map);
      return;
    }

    userMarkerRef.current.setLatLng(userPos);
  }, [userPos]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {userPos && (
        <button
          type="button"
          onClick={() => mapRef.current?.flyTo(userPos, 17)}
          className="absolute right-3 top-3 z-[400] flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-lg transition-colors hover:bg-accent"
          aria-label="Recenter on my location"
        >
          <Locate className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}