import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  APIProvider,
  Map,
  AdvancedMarker,
  useMap,
  useMapsLibrary,
  type MapMouseEvent,
} from "@vis.gl/react-google-maps";
import { Locate, LocateFixed, Layers, Loader2 } from "lucide-react";
import { getPinConfig, type PinType } from "@/lib/pin-types";
import { loadGoogleMapsKey } from "@/lib/maps-key";

type LatLng = [number, number];

type MapPin = {
  id: string;
  latitude: number;
  longitude: number;
  pin_type: PinType;
  label?: string | null;
};

interface PinsMapProps {
  center: LatLng;
  zoom: number;
  userPos: LatLng | null;
  userAccuracy?: number | null;
  pins: MapPin[];
  draggablePinIds?: Set<string>;
  onMapClick: (lat: number, lng: number) => void;
  onPinSelect: (pinId: string) => void;
  onPinDragEnd?: (pinId: string, lat: number, lng: number) => void;
  onLocateMe?: () => void;
  locating?: boolean;
}

// Demo Map ID — Google's officially supported public Map ID for AdvancedMarker.
// Replace with a custom Map ID from Google Cloud Console for production styling.
const MAP_ID = "DEMO_MAP_ID";

export function PinsMap(props: PinsMapProps) {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  useEffect(() => {
    loadGoogleMapsKey()
      .then((k) => setApiKey(k))
      .catch((err: Error) => setKeyError(err.message));
  }, []);

  if (keyError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-muted p-4 text-center text-sm text-muted-foreground">
        Map unavailable: {keyError}
      </div>
    );
  }

  if (!apiKey) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-muted">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={["places", "marker"]}>
      <PinsMapInner {...props} />
    </APIProvider>
  );
}

function PinsMapInner({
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
  const [mapType, setMapType] = useState<"hybrid" | "roadmap">("hybrid");
  // Wait for the marker library before rendering AdvancedMarker — without it,
  // AdvancedMarker crashes with "Cannot read properties of undefined (reading 'get')".
  const markerLib = useMapsLibrary("marker");

  const handleClick = useCallback(
    (event: MapMouseEvent) => {
      const ll = event.detail.latLng;
      if (!ll) return;
      onMapClick(ll.lat, ll.lng);
    },
    [onMapClick],
  );

  return (
    <div className="relative h-full w-full">
      <Map
        mapId={MAP_ID}
        defaultCenter={{ lat: center[0], lng: center[1] }}
        defaultZoom={zoom}
        mapTypeId={mapType}
        gestureHandling="greedy"
        disableDefaultUI
        clickableIcons={false}
        onClick={handleClick}
        className="h-full w-full"
      >
        <ProgrammaticCenter center={center} zoom={zoom} />
        <UserLocation userPos={userPos} accuracy={userAccuracy ?? null} />
        {markerLib &&
          pins
            .filter(
              (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude),
            )
            .map((pin) => (
              <PinMarker
                key={pin.id}
                pin={pin}
                draggable={draggablePinIds?.has(pin.id) ?? false}
                onSelect={() => onPinSelect(pin.id)}
                onDragEnd={onPinDragEnd}
              />
            ))}
      </Map>

      <div className="absolute right-3 top-3 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setMapType((m) => (m === "hybrid" ? "roadmap" : "hybrid"))}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-lg transition-colors hover:bg-accent"
          aria-label="Toggle map layer"
        >
          <Layers className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => onLocateMe?.()}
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

function ProgrammaticCenter({ center, zoom }: { center: LatLng; zoom: number }) {
  const map = useMap();
  const lastRef = useRef<string>("");

  useEffect(() => {
    if (!map) return;
    const key = `${center[0].toFixed(6)},${center[1].toFixed(6)}|${zoom}`;
    if (key === lastRef.current) return;
    lastRef.current = key;
    map.panTo({ lat: center[0], lng: center[1] });
    if (typeof zoom === "number") map.setZoom(zoom);
  }, [map, center, zoom]);

  return null;
}

function PinMarker({
  pin,
  draggable,
  onSelect,
  onDragEnd,
}: {
  pin: MapPin;
  draggable: boolean;
  onSelect: () => void;
  onDragEnd?: (id: string, lat: number, lng: number) => void;
}) {
  const cfg = useMemo(() => getPinConfig(pin.pin_type), [pin.pin_type]);

  return (
    <AdvancedMarker
      position={{ lat: pin.latitude, lng: pin.longitude }}
      draggable={draggable}
      onClick={onSelect}
      onDragEnd={(event) => {
        const ll = event.latLng;
        if (!ll || !onDragEnd) return;
        onDragEnd(pin.id, ll.lat(), ll.lng());
      }}
      title={pin.label ?? undefined}
    >
      <div className="house-pin-wrap">
        <div className="house-pin">
          <svg viewBox="0 0 32 38" xmlns="http://www.w3.org/2000/svg">
            <path
              d="M16 1 L2 12 L2 32 Q2 36 6 36 L26 36 Q30 36 30 32 L30 12 Z"
              fill={cfg.color}
              stroke="#ffffff"
              strokeWidth={2}
              strokeLinejoin="round"
            />
            <circle cx="16" cy="33" r="1.6" fill="#ffffff" opacity={0.85} />
          </svg>
          <span className="pin-emoji">{cfg.emoji}</span>
        </div>
        {pin.label ? <span className="pin-label">{pin.label}</span> : null}
      </div>
    </AdvancedMarker>
  );
}

function UserLocation({
  userPos,
  accuracy,
}: {
  userPos: LatLng | null;
  accuracy: number | null;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary("maps");
  const markerLib = useMapsLibrary("marker");
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map || !mapsLib) return;
    if (!userPos || !accuracy || accuracy <= 0) {
      circleRef.current?.setMap(null);
      circleRef.current = null;
      return;
    }
    if (!circleRef.current) {
      circleRef.current = new mapsLib.Circle({
        map,
        center: { lat: userPos[0], lng: userPos[1] },
        radius: accuracy,
        strokeColor: "#3b82f6",
        strokeOpacity: 0.4,
        strokeWeight: 1,
        fillColor: "#3b82f6",
        fillOpacity: 0.12,
        clickable: false,
      });
    } else {
      circleRef.current.setCenter({ lat: userPos[0], lng: userPos[1] });
      circleRef.current.setRadius(accuracy);
    }
  }, [map, mapsLib, userPos, accuracy]);

  useEffect(() => {
    return () => {
      circleRef.current?.setMap(null);
      circleRef.current = null;
    };
  }, []);

  if (!userPos || !markerLib) return null;

  return (
    <AdvancedMarker
      position={{ lat: userPos[0], lng: userPos[1] }}
      clickable={false}
      zIndex={1000}
    >
      <div className="user-location-dot">
        <span className="user-location-pulse" />
        <span className="user-location-core" />
      </div>
    </AdvancedMarker>
  );
}
