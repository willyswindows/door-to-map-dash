import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Map,
  AdvancedMarker,
  useMap,
  useMapsLibrary,
  type MapMouseEvent,
} from "@vis.gl/react-google-maps";
import { Locate, LocateFixed, Layers, Loader2 } from "lucide-react";
import { getPinConfig, type PinType } from "@/lib/pin-types";
import { ClusteredPinsLayer } from "@/components/ClusteredPinsLayer";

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
  onBoundsChanged?: (b: { north: number; south: number; east: number; west: number }) => void;
  /** Extra map-aware children rendered inside <Map> (e.g. zones layer). */
  children?: React.ReactNode;
}

const MAP_ID = "DEMO_MAP_ID";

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
  onBoundsChanged,
  children,
}: PinsMapProps) {
  const [mapType, setMapType] = useState<"hybrid" | "roadmap">("hybrid");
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
        {onBoundsChanged ? <BoundsReporter onBoundsChanged={onBoundsChanged} /> : null}
        {(() => {
          const validPins = pins.filter(
            (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude),
          );
          const draggable = draggablePinIds
            ? validPins.filter((p) => draggablePinIds.has(p.id))
            : [];
          const clustered = draggablePinIds
            ? validPins.filter((p) => !draggablePinIds.has(p.id))
            : validPins;
          return (
            <>
              <ClusteredPinsLayer pins={clustered} onPinSelect={onPinSelect} />
              {markerLib
                ? draggable.map((pin) => (
                    <PinMarker
                      key={pin.id}
                      pin={pin}
                      draggable
                      onSelect={() => onPinSelect(pin.id)}
                      onDragEnd={onPinDragEnd}
                    />
                  ))
                : null}
            </>
          );
        })()}
        {children}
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
  const lastRef = useRef("");

  useEffect(() => {
    if (!map) return;
    const nextKey = `${center[0].toFixed(6)},${center[1].toFixed(6)}|${zoom}`;
    if (nextKey === lastRef.current) return;
    lastRef.current = nextKey;
    map.panTo({ lat: center[0], lng: center[1] });
    map.setZoom(zoom);
  }, [map, center, zoom]);

  return null;
}

function BoundsReporter({
  onBoundsChanged,
}: {
  onBoundsChanged: (b: { north: number; south: number; east: number; west: number }) => void;
}) {
  const map = useMap();
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!map) return;
    const emit = () => {
      const b = map.getBounds();
      if (!b) return;
      const ne = b.getNorthEast();
      const sw = b.getSouthWest();
      onBoundsChanged({ north: ne.lat(), east: ne.lng(), south: sw.lat(), west: sw.lng() });
    };
    const handler = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(emit, 350);
    };
    const listener = map.addListener("idle", handler);
    // Initial emit once bounds are ready
    handler();
    return () => {
      listener.remove();
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [map, onBoundsChanged]);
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
  const circleRef = useRef<any>(null);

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
    <AdvancedMarker position={{ lat: userPos[0], lng: userPos[1] }} clickable={false} zIndex={1000}>
      <div className="user-location-dot">
        <span className="user-location-pulse" />
        <span className="user-location-core" />
      </div>
    </AdvancedMarker>
  );
}
