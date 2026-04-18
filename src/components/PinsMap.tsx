import { useEffect, useRef } from "react";
import L, { type LatLngTuple, type Map as LeafletMap } from "leaflet";
import { Locate, LocateFixed, Layers, Loader2 } from "lucide-react";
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
  label?: string | null;
};

interface PinsMapProps {
  center: LatLngTuple;
  zoom: number;
  userPos: LatLngTuple | null;
  userAccuracy?: number | null;
  pins: MapPin[];
  draggablePinIds?: Set<string>;
  onMapClick: (lat: number, lng: number) => void;
  onPinSelect: (pinId: string) => void;
  onPinDragEnd?: (pinId: string, lat: number, lng: number) => void;
  onLocateMe?: () => void;
  locating?: boolean;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

function makeHousePinIcon(type: PinType, label?: string | null) {
  const cfg = getPinConfig(type);
  const svg = `
    <svg viewBox="0 0 32 38" xmlns="http://www.w3.org/2000/svg">
      <path d="M16 1 L2 12 L2 32 Q2 36 6 36 L26 36 Q30 36 30 32 L30 12 Z"
        fill="${cfg.color}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="16" cy="33" r="1.6" fill="#ffffff" opacity="0.85"/>
    </svg>`;
  const labelHtml = label ? `<span class="pin-label">${escapeHtml(label)}</span>` : "";
  return L.divIcon({
    className: "",
    iconSize: [120, 56],
    iconAnchor: [60, 36],
    popupAnchor: [0, -32],
    html: `<div class="house-pin-wrap"><div class="house-pin">${svg}<span class="pin-emoji">${cfg.emoji}</span></div>${labelHtml}</div>`,
  });
}

const userLocationIcon = L.divIcon({
  className: "",
  iconSize: [22, 22],
  iconAnchor: [11, 11],
  html: `<div class="user-location-dot"><span class="user-location-pulse"></span><span class="user-location-core"></span></div>`,
});

function resetLeafletContainer(element: HTMLDivElement) {
  const leafletElement = element as HTMLDivElement & { _leaflet_id?: number };
  if (leafletElement._leaflet_id) {
    delete leafletElement._leaflet_id;
  }
  element.innerHTML = "";
}

const STREET_TILES = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const STREET_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const SAT_TILES =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const SAT_ATTR = "Tiles &copy; Esri";

export function PinsMap({
  center,
  zoom,
  userPos,
  userAccuracy,
  pins,
  draggablePinIds,
  onMapClick,
  onPinSelect,
  onPinDragEnd,
  onLocateMe,
  locating,
}: PinsMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const pinsLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const userAccuracyRef = useRef<L.Circle | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const layerModeRef = useRef<"satellite" | "street">("satellite");
  const onMapClickRef = useRef(onMapClick);
  const onPinSelectRef = useRef(onPinSelect);
  const onPinDragEndRef = useRef(onPinDragEnd);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
    onPinSelectRef.current = onPinSelect;
    onPinDragEndRef.current = onPinDragEnd;
  }, [onMapClick, onPinSelect, onPinDragEnd]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    resetLeafletContainer(container);

    const map = L.map(container, { zoomControl: false }).setView(center, zoom);

    const tile = L.tileLayer(SAT_TILES, { attribution: SAT_ATTR, maxZoom: 19 }).addTo(map);
    tileLayerRef.current = tile;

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
      userAccuracyRef.current = null;
      tileLayerRef.current = null;
      map.remove();
      mapRef.current = null;
      resetLeafletContainer(container);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      const draggable = draggablePinIds?.has(pin.id) ?? false;
      const marker = L.marker([pin.latitude, pin.longitude], {
        icon: makeHousePinIcon(pin.pin_type, pin.label),
        draggable,
        autoPan: draggable,
      });

      marker.on("click", () => {
        onPinSelectRef.current(pin.id);
      });

      if (draggable) {
        marker.on("dragend", (event) => {
          const m = event.target as L.Marker;
          const { lat, lng } = m.getLatLng();
          onPinDragEndRef.current?.(pin.id, lat, lng);
        });
      }

      marker.addTo(pinsLayer);
    });
  }, [pins, draggablePinIds]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!userPos) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      userAccuracyRef.current?.remove();
      userAccuracyRef.current = null;
      return;
    }

    if (!userMarkerRef.current) {
      userMarkerRef.current = L.marker(userPos, {
        icon: userLocationIcon,
        interactive: false,
        keyboard: false,
        zIndexOffset: 1000,
      }).addTo(map);
    } else {
      userMarkerRef.current.setLatLng(userPos);
    }

    if (userAccuracy && userAccuracy > 0) {
      if (!userAccuracyRef.current) {
        userAccuracyRef.current = L.circle(userPos, {
          radius: userAccuracy,
          color: "#3b82f6",
          weight: 1,
          opacity: 0.4,
          fillColor: "#3b82f6",
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(map);
      } else {
        userAccuracyRef.current.setLatLng(userPos);
        userAccuracyRef.current.setRadius(userAccuracy);
      }
    } else if (userAccuracyRef.current) {
      userAccuracyRef.current.remove();
      userAccuracyRef.current = null;
    }
  }, [userPos, userAccuracy]);

  const toggleLayer = () => {
    const map = mapRef.current;
    const current = tileLayerRef.current;
    if (!map || !current) return;
    map.removeLayer(current);
    const nextMode = layerModeRef.current === "satellite" ? "street" : "satellite";
    layerModeRef.current = nextMode;
    const next =
      nextMode === "satellite"
        ? L.tileLayer(SAT_TILES, { attribution: SAT_ATTR, maxZoom: 19 })
        : L.tileLayer(STREET_TILES, { attribution: STREET_ATTR, maxZoom: 19 });
    next.addTo(map);
    tileLayerRef.current = next;
  };

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      <div className="absolute right-3 top-3 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={toggleLayer}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-lg transition-colors hover:bg-accent"
          aria-label="Toggle map layer"
        >
          <Layers className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (onLocateMe) {
              onLocateMe();
            } else if (userPos) {
              mapRef.current?.flyTo(userPos, 18);
            }
          }}
          disabled={locating}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-lg transition-colors hover:bg-accent disabled:opacity-60"
          aria-label="Recenter on my location"
        >
          {locating ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : userPos ? (
            <LocateFixed className="h-5 w-5 text-primary" />
          ) : (
            <Locate className="h-5 w-5" />
          )}
        </button>
      </div>
    </div>
  );
}
