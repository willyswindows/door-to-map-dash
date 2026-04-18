import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from "react-leaflet";
import L, { type LatLngExpression } from "leaflet";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { PIN_TYPES, getPinConfig, type PinType } from "@/lib/pin-types";
import { PinSheet, type PinDraft, type PinRecord } from "@/components/PinSheet";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Filter, Locate, LogOut } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

// Fix default leaflet icon (otherwise broken in bundlers); we use custom anyway
L.Icon.Default.mergeOptions({
  iconUrl: "data:image/png;base64,iVBORw0KGgo=",
  iconRetinaUrl: "data:image/png;base64,iVBORw0KGgo=",
  shadowUrl: "data:image/png;base64,iVBORw0KGgo=",
});

function makePinIcon(type: PinType) {
  const cfg = getPinConfig(type);
  return L.divIcon({
    className: "",
    iconSize: [32, 42],
    iconAnchor: [16, 38],
    html: `<div class="pin-marker" style="background:${cfg.color};color:#fff;"><span>${cfg.emoji}</span></div>`,
  });
}

function MyLocationMarker({ pos }: { pos: LatLngExpression }) {
  const icon = useMemo(
    () =>
      L.divIcon({
        className: "",
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        html: `<div style="width:18px;height:18px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 2px rgba(59,130,246,0.4),0 2px 6px rgba(0,0,0,0.3);"></div>`,
      }),
    [],
  );
  return <Marker position={pos} icon={icon} interactive={false} />;
}

function MapClickHandler({ onClick }: { onClick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click: (e) => {
      onClick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function RecenterButton({ pos }: { pos: LatLngExpression | null }) {
  const map = useMap();
  return (
    <button
      type="button"
      onClick={() => {
        if (pos) map.flyTo(pos, 17);
      }}
      className="absolute right-3 top-3 z-[400] h-11 w-11 rounded-full bg-card text-foreground shadow-lg border border-border flex items-center justify-center hover:bg-accent transition-colors"
      aria-label="Recenter on my location"
    >
      <Locate className="h-5 w-5" />
    </button>
  );
}

export interface PinWithProfile extends PinRecord {
  profiles?: { full_name: string | null; email: string } | null;
}

export function MapView() {
  const { user, signOut } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [userPos, setUserPos] = useState<LatLngExpression | null>(null);
  useEffect(() => {
    setMounted(true);
  }, []);
  const [pins, setPins] = useState<PinWithProfile[]>([]);
  const [draft, setDraft] = useState<PinDraft | null>(null);
  const [selected, setSelected] = useState<PinWithProfile | null>(null);
  const [filterTypes, setFilterTypes] = useState<Set<PinType>>(new Set(PIN_TYPES.map((p) => p.value)));
  const [showOnlyMine, setShowOnlyMine] = useState(false);
  const initialCenter = useRef<LatLngExpression>([39.8283, -98.5795]); // US center default

  // Geolocate user
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p: LatLngExpression = [pos.coords.latitude, pos.coords.longitude];
        setUserPos(p);
      },
      () => {
        toast.message("Location unavailable", { description: "Showing default map view." });
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }, []);

  // Load pins + subscribe to realtime
  useEffect(() => {
    let active = true;

    const load = async () => {
      const [pinsRes, profilesRes] = await Promise.all([
        supabase.from("pins").select("*").order("created_at", { ascending: false }),
        supabase.from("profiles").select("id, full_name, email"),
      ]);
      if (!active) return;
      if (pinsRes.error) {
        toast.error("Failed to load pins");
        return;
      }
      const profileMap = new Map(
        (profilesRes.data ?? []).map((p) => [p.id, { full_name: p.full_name, email: p.email }]),
      );
      const enriched: PinWithProfile[] = (pinsRes.data ?? []).map((p) => ({
        ...p,
        profiles: profileMap.get(p.user_id) ?? null,
      }));
      setPins(enriched);
    };
    load();

    const channel = supabase
      .channel("pins-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "pins" }, () => {
        load();
      })
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  const visiblePins = useMemo(
    () =>
      pins.filter((p) => {
        if (!filterTypes.has(p.pin_type)) return false;
        if (showOnlyMine && p.user_id !== user?.id) return false;
        return true;
      }),
    [pins, filterTypes, showOnlyMine, user?.id],
  );

  const handleMapClick = (lat: number, lng: number) => {
    setSelected(null);
    setDraft({ latitude: lat, longitude: lng });
  };

  const toggleFilter = (t: PinType) => {
    setFilterTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  };

  const center = userPos ?? initialCenter.current;

  return (
    <div className="h-screen w-full relative">
      {/* Top bar */}
      <div className="absolute top-3 left-3 z-[400] flex gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="secondary" size="sm" className="h-11 shadow-lg gap-2">
              <Filter className="h-4 w-4" />
              Filter
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-3">
            <div className="space-y-3">
              <div>
                <button
                  type="button"
                  onClick={() => setShowOnlyMine((v) => !v)}
                  className={cn(
                    "w-full text-left text-sm font-medium px-3 py-2 rounded-md border transition-colors",
                    showOnlyMine
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card border-border hover:bg-accent",
                  )}
                >
                  {showOnlyMine ? "Showing only my pins" : "Showing all team pins"}
                </button>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground px-1 mb-1">Pin types</p>
                {PIN_TYPES.map((t) => {
                  const active = filterTypes.has(t.value);
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => toggleFilter(t.value)}
                      className={cn(
                        "w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors",
                        active ? "bg-accent" : "opacity-50 hover:opacity-100",
                      )}
                    >
                      <span
                        className="h-5 w-5 rounded-full flex items-center justify-center text-xs"
                        style={{ background: t.color, color: "#fff" }}
                      >
                        {t.emoji}
                      </span>
                      <span className="flex-1 text-left">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="absolute top-3 right-16 z-[400]">
        <Button
          variant="secondary"
          size="icon"
          className="h-11 w-11 shadow-lg"
          onClick={() => signOut()}
          aria-label="Sign out"
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>

      {mounted && (
        <MapContainer
          center={center}
          zoom={userPos ? 16 : 4}
          className="h-full w-full"
          zoomControl={false}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{y}/{x}.png"
          />
          <MapClickHandler onClick={handleMapClick} />
          {userPos && <MyLocationMarker pos={userPos} />}
          {userPos && <RecenterButton pos={userPos} />}

          {visiblePins.map((pin) => (
            <Marker
              key={pin.id}
              position={[pin.latitude, pin.longitude]}
              icon={makePinIcon(pin.pin_type)}
              eventHandlers={{
                click: () => {
                  setDraft(null);
                  setSelected(pin);
                },
              }}
            />
          ))}
        </MapContainer>
      )}

      {/* Hint */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[400] pointer-events-none">
        <div className="bg-card/90 backdrop-blur px-3 py-1.5 rounded-full text-xs font-medium text-muted-foreground shadow-md border border-border">
          Tap the map to drop a pin
        </div>
      </div>

      <PinSheet
        draft={draft}
        existing={selected}
        onClose={() => {
          setDraft(null);
          setSelected(null);
        }}
        onSaved={() => {
          // realtime will refresh
        }}
      />
    </div>
  );
}
