import { useEffect, useMemo, useRef, useState } from "react";
import { APIProvider } from "@vis.gl/react-google-maps";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPaged } from "@/lib/fetch-all-pins";
import { useAuth } from "@/contexts/AuthContext";
import { PIN_TYPES, type PinType } from "@/lib/pin-types";
import { PinSheet, type PinDraft, type PinRecord } from "@/components/PinSheet";
import { PinsMap } from "@/components/PinsMap";
import { AddressSearch } from "@/components/AddressSearch";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ShiftTargetsSheet } from "@/components/OpenSlots";
import { canMarkPins } from "@/lib/shift-guard";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useRoutes } from "@/hooks/use-routes";
import { RoutesLayer } from "@/components/RoutesLayer";
import { CustomersLayer } from "@/components/CustomersLayer";
import { CustomerSheet } from "@/components/CustomerSheet";
import type { JobberMatch } from "@/components/AddressHistory";
import { RouteSaveSheet } from "@/components/RouteSaveSheet";
import { ComebacksSheet, useComebacks } from "@/components/ComebacksSheet";
import { housesLabel, isCurrent, polygonView, routeLabel, type RouteStats } from "@/lib/routes";
import { routeStatsFn } from "@/lib/routes.functions";
import { Tour, type TourStep } from "@/components/Tour";
import { ClockButton } from "@/components/ClockButton";
import { useTour } from "@/hooks/use-tour";
import { Filter, LogOut, X, Loader2, Pencil, Check, Undo2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

import { loadGoogleMapsKey } from "@/lib/maps-key";
import { useZones } from "@/hooks/use-zones";
import { ZonesLayer } from "@/components/ZonesLayer";
import { ZoneDrawer } from "@/components/ZoneDrawer";
import { ZoneFormSheet } from "@/components/ZoneFormSheet";
import { ZoneDetailsSheet } from "@/components/ZoneDetailsSheet";
import { ZONE_COLORS, isZoneActiveToday, type LatLng, type ZoneWithAssignees } from "@/lib/zones";

export interface PinWithProfile extends PinRecord {
  profiles?: { full_name: string | null; email: string } | null;
}

export function MapView() {
  const { user, isAdmin, primaryRole, signOut } = useAuth();
  const isFlyerUser = primaryRole === "flyer";
  const allowedPinTypes = useMemo<PinType[]>(
    () =>
      (isFlyerUser
        ? PIN_TYPES.filter((t) => t.value === "flyer")
        : PIN_TYPES.filter((t) => t.value !== "flyer")
      ).map((t) => t.value),
    [isFlyerUser],
  );
  const visiblePinTypeConfigs = useMemo(
    () => PIN_TYPES.filter((t) => allowedPinTypes.includes(t.value)),
    [allowedPinTypes],
  );
  const [mounted, setMounted] = useState(false);
  const [userPos, setUserPos] = useState<[number, number] | null>(null);
  const [userAccuracy, setUserAccuracy] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const watchIdRef = useRef<number | null>(null);
  const hasCenteredRef = useRef(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const [pins, setPins] = useState<PinWithProfile[]>([]);
  const [draft, setDraft] = useState<PinDraft | null>(null);
  const [selected, setSelected] = useState<PinWithProfile | null>(null);
  const [filterTypes, setFilterTypes] = useState<Set<PinType>>(new Set(allowedPinTypes));

  const [showOnlyMine, setShowOnlyMine] = useState(false);
  // How far back the map shows pins (by last activity). Older pins stay saved for retargeting.
  const [rangeDays, setRangeDays] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem("pinRangeDays"));
      return [-1, 90, 180, 365, 0].includes(v) && localStorage.getItem("pinRangeDays") !== null ? v : 90;
    } catch {
      return 90;
    }
  });
  const chooseRange = (d: number) => {
    setRangeDays(d);
    try {
      localStorage.setItem("pinRangeDays", String(d));
    } catch {
      // Storage unavailable: the choice lasts until the page reloads.
    }
  };
  const [armedType, setArmedType] = useState<PinType | null>(null);
  const initialCenter = useRef<[number, number]>([39.8283, -98.5795]);
  const [mapCenter, setMapCenter] = useState<[number, number] | null>(null);
  const [mapZoom, setMapZoom] = useState<number | null>(null);
  const [googleMapsKey, setGoogleMapsKey] = useState<string | null>(null);
  const [googleMapsError, setGoogleMapsError] = useState<string | null>(null);

  const tour = useTour(isAdmin ? "main-v3-admin" : "main-v3");

  // ---- Zones state ----
  const { zones } = useZones();
  const [drawing, setDrawing] = useState(false);
  const [drawPoints, setDrawPoints] = useState<LatLng[]>([]);
  const [drawColor, setDrawColor] = useState<string>(ZONE_COLORS[0].value);
  const [zoneFormOpen, setZoneFormOpen] = useState(false);
  const [pendingPolygon, setPendingPolygon] = useState<LatLng[] | null>(null);
  const [editingZone, setEditingZone] = useState<ZoneWithAssignees | null>(null);
  const [selectedZone, setSelectedZone] = useState<ZoneWithAssignees | null>(null);

  const activeTodayZones = useMemo(() => zones.filter(isZoneActiveToday), [zones]);

  // ---- Routes ----
  const { cities, routes, assignments } = useRoutes();
  const navigate = useNavigate();
  const search = useRouterState({ select: (st) => st.location.search as Record<string, unknown> });
  const cityName = useMemo(() => {
    const m = new Map(cities.map((c) => [c.id, c.name]));
    return (id: string) => m.get(id);
  }, [cities]);
  // Drawing a route (from the Routes page): which city, and which route if redrawing.
  const [routeDraw, setRouteDraw] = useState<{ cityId: string; redrawId?: string } | null>(null);
  const [routePolygon, setRoutePolygon] = useState<LatLng[] | null>(null);
  const [viewRouteId, setViewRouteId] = useState<string | null>(null);
  // Opening a route shows every pin ever logged there (not just the date filter), for retargeting.
  const [routeHistory, setRouteHistory] = useState(false);
  const effectiveRange = routeHistory ? 0 : rangeDays;
  const [showCustomers, setShowCustomers] = useState<boolean>(() => {
    try {
      return localStorage.getItem("showCustomers") !== "0";
    } catch {
      return true;
    }
  });
  const toggleCustomers = () =>
    setShowCustomers((v) => {
      try {
        localStorage.setItem("showCustomers", v ? "0" : "1");
      } catch {
        // storage blocked
      }
      return !v;
    });
  const [customer, setCustomer] = useState<JobberMatch | null>(null);
  const myRoutesToday = useMemo(
    () =>
      assignments
        .filter((a) => a.user_id === user?.id && isCurrent(a))
        .map((a) => routes.find((r) => r.id === a.route_id))
        .filter(Boolean) as typeof routes,
    [assignments, routes, user?.id],
  );
  const highlightRoutes = useMemo(
    () => new Set([...myRoutesToday.map((r) => r.id), ...(viewRouteId ? [viewRouteId] : [])]),
    [myRoutesToday, viewRouteId],
  );
  const focusRoute = (id: string) => {
    const r = routes.find((x) => x.id === id);
    if (!r) return;
    const v = polygonView(r.polygon);
    setMapCenter(v.center);
    setMapZoom(v.zoom);
    setViewRouteId(id);
    setRouteHistory(true);
  };
  useEffect(() => {
    const drawCity = typeof search?.drawRoute === "string" ? search.drawRoute : null;
    const redraw = typeof search?.redraw === "string" ? search.redraw : undefined;
    const viewId = typeof search?.route === "string" ? search.route : null;
    if (drawCity && isAdmin && !routeDraw) {
      setRouteDraw({ cityId: drawCity, redrawId: redraw });
      setDrawing(true);
      setDrawPoints([]);
      setArmedType(null);
      if (redraw) focusRoute(redraw);
      toast.message(`Draw ${cityName(drawCity) ?? "the route"}: tap the map to add corners`, {
        description: "Follow the streets you want in this route, then tap Finish.",
      });
    }
    if (viewId && routes.length) focusRoute(viewId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search?.drawRoute, search?.redraw, search?.route, routes.length, isAdmin]);

  // ?pin=<id> (from the Activity log): jump to that pin and open it, even if it's older than the map's date range.
  const openedPinRef = useRef<string | null>(null);
  useEffect(() => {
    const pinId = typeof search?.pin === "string" ? search.pin : null;
    if (!pinId || openedPinRef.current === pinId) return;
    openedPinRef.current = pinId;
    void (async () => {
      const { data } = await supabase.from("pins").select("*").eq("id", pinId).maybeSingle();
      if (!data) {
        toast.error("That pin was deleted.");
        return;
      }
      const { data: prof } = await supabase.from("profiles").select("full_name, email").eq("id", data.user_id).maybeSingle();
      const pin = { ...(data as PinRecord), profiles: prof ?? null } as PinWithProfile;
      hasCenteredRef.current = true; // don't let the GPS fix pull the map away
      setPins((prev) => (prev.some((p) => p.id === pin.id) ? prev : [pin, ...prev]));
      setMapCenter([pin.latitude, pin.longitude]);
      setMapZoom(19);
      setSelected(pin);
    })();
  }, [search?.pin]);

  // Doors knocked on the rep's route(s) during this assignment, for "≈ N left" in the banner.
  const [myRouteStats, setMyRouteStats] = useState<Record<string, RouteStats>>({});
  const myRouteKey = myRoutesToday.map((r) => r.id).join();
  useEffect(() => {
    if (!myRouteKey) return;
    let alive = true;
    const refresh = async () => {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) return;
      const res = await routeStatsFn({ data: { accessToken: token } }).catch(() => null);
      if (alive && res?.ok) setMyRouteStats(res.stats ?? {});
    };
    void refresh();
    const id = setInterval(refresh, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [myRouteKey, pins.length]);

  // ---- Comebacks (today's "come back later" doors) ----
  const comebacks = useComebacks(user?.id);
  const [comebacksOpen, setComebacksOpen] = useState(false);

  // Allow other parts of the app (e.g. Profile) to replay the tutorial.
  useEffect(() => {
    const handler = () => {
      tour.reset();
      tour.start();
    };
    window.addEventListener("replay-tour", handler);
    return () => window.removeEventListener("replay-tour", handler);
  }, [tour]);

  const tourSteps: TourStep[] = [
    {
      title: "Welcome to Field Sales 👋",
      body: "Quick tour of the map so you can start dropping pins like a pro. Takes 30 seconds.",
      placement: "center",
    },
    {
      selector: '[data-tour="clock-button"]',
      title: "Clock in for your shift",
      body: "Tap here to start your shift. We'll log your hours and your live location so your manager knows you're in the field.",
      placement: "bottom",
    },
    {
      selector: '[data-tour="quick-drop"]',
      title: "Quick-drop a pin",
      body: "Tap a pin type here, then tap the map to drop it instantly. Tap the same type again to deselect.",
      placement: "top",
    },
    {
      selector: '[data-tour="filter"]',
      title: "Filter your view",
      body: "Show or hide pin types, and toggle between just your pins or the whole team.",
      placement: "bottom",
    },
    {
      selector: '[data-tour="address-search"]',
      title: "Jump to any address",
      body: "Search any address to fly the map there — handy for prospecting a specific street.",
      placement: "bottom",
    },
    ...(isAdmin
      ? [
          {
            selector: '[data-tour="draw-zone"]',
            title: "Draw a zone",
            body: "Tap here to draw a territory on the map. Add corners by tapping, then assign reps and a date range — perfect for 'Dave on the red zone tomorrow.'",
            placement: "bottom" as const,
          },
          {
            selector: '[data-tour="nav-zones"]',
            title: "Manage zones",
            body: "View, edit, and schedule all your zones from here.",
            placement: "top" as const,
          },
        ]
      : []),
    {
      selector: '[data-tour="nav-activity"]',
      title: "Activity feed",
      body: "See your recent pins and stats. Track your knocks, quotes, and sales over time.",
      placement: "top",
    },
    {
      selector: '[data-tour="nav-profile"]',
      title: "Your profile",
      body: "Edit your name, manage integrations, and replay this tutorial anytime.",
      placement: "top",
    },
  ];

  // Continuous location tracking (Google-Maps-style live dot)
  useEffect(() => {
    if (!navigator.geolocation) {
      toast.message("Location unavailable", { description: "Showing default map view." });
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const p: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        setUserPos(p);
        setUserAccuracy(pos.coords.accuracy ?? null);
        setLocating(false);
        if (!hasCenteredRef.current) {
          hasCenteredRef.current = true;
          setMapCenter(p);
          setMapZoom(18);
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) {
          toast.error("Location permission denied", {
            description: "Enable location access to see your position.",
          });
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 1000 },
    );
    watchIdRef.current = id;
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    loadGoogleMapsKey()
      .then((key) => {
        setGoogleMapsKey(key);
        setGoogleMapsError(null);
      })
      .catch((error: Error) => {
        setGoogleMapsError(error.message);
      });
  }, []);

  const recenterOnMe = () => {
    if (userPos) {
      setMapCenter(userPos);
      setMapZoom(18);
      return;
    }
    // No fix yet — show spinner; watchPosition will deliver shortly.
    setLocating(true);
  };

  // Viewport-based pin loading: only fetch pins inside the current map bounds.
  const [bounds, setBounds] = useState<{ north: number; south: number; east: number; west: number } | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (!bounds) return;
    const seq = ++loadSeqRef.current;
    let active = true;
    (async () => {
      try {
        const cutoff =
          effectiveRange === -1
            ? startOfTodayIso()
            : effectiveRange > 0
              ? new Date(Date.now() - effectiveRange * 86_400_000).toISOString()
              : null;
        const rows = await fetchAllPaged<any>(() => {
          let q = supabase
            .from("pins")
            .select("id, user_id, latitude, longitude, pin_type, created_at")
            .is("archived_at", null);
          if (cutoff) q = q.gte("updated_at", cutoff);
          return q
            .in("pin_type", allowedPinTypes)
            .gte("latitude", bounds.south)
            .lte("latitude", bounds.north)
            .gte("longitude", bounds.west)
            .lte("longitude", bounds.east)
            .order("created_at", { ascending: false })
            .limit(5000);
        });
        if (!active || seq !== loadSeqRef.current) return;
        setPins(rows as PinWithProfile[]);
      } catch {
        toast.error("Failed to load pins");
      }
    })();
    return () => {
      active = false;
    };
  }, [bounds, allowedPinTypes, effectiveRange]);


  // Subscribe to realtime — bump bounds to trigger refetch on any change
  useEffect(() => {
    const channel = supabase
      .channel("pins-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "pins" }, () => {
        // Trigger refetch by re-using current bounds
        setBounds((b) => (b ? { ...b } : b));
      })
      .subscribe();
    return () => {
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

  const mapPins = useMemo(
    () =>
      visiblePins.map(({ id, latitude, longitude, pin_type }) => ({
        id,
        latitude,
        longitude,
        pin_type,
      })),
    [visiblePins],
  );

  // Dragging is only offered at street level, for pins on screen (capped), so zoomed-out views stay clustered and fast.
  const draggablePinIds = useMemo(() => {
    if (!bounds || bounds.north - bounds.south > 0.006) return new Set<string>();
    const mine = visiblePins.filter(
      (p) =>
        (p.user_id === user?.id || isAdmin) &&
        p.latitude >= bounds.south &&
        p.latitude <= bounds.north &&
        p.longitude >= bounds.west &&
        p.longitude <= bounds.east,
    );
    return new Set(mine.slice(0, 150).map((p) => p.id));
  }, [visiblePins, user?.id, isAdmin, bounds]);

  const handleMapClick = async (lat: number, lng: number) => {
    // While drawing a zone, taps add corners instead of dropping pins.
    if (drawing) {
      setDrawPoints((prev) => [...prev, [lat, lng]]);
      return;
    }
    setSelected(null);
    if (user && !(await canMarkPins(user.id, isAdmin))) return;
    if (armedType && user) {
      // Fast quick-drop: insert immediately, no sheet
      const type = armedType;
      const { data, error } = await supabase
        .from("pins")
        .insert({ latitude: lat, longitude: lng, pin_type: type, user_id: user.id })
        .select()
        .single();
      if (error || !data) {
        toast.error("Couldn't drop pin");
        return;
      }
      // Optimistic add so the pin appears instantly even without realtime
      setPins((prev) =>
        prev.some((p) => p.id === data.id)
          ? prev
          : [{ ...(data as PinRecord), profiles: null } as PinWithProfile, ...prev],
      );
      toast.success(`${PIN_TYPES.find((p) => p.value === type)?.label} dropped`, {
        action: {
          label: "Edit",
          onClick: () => {
            if (data) setSelected({ ...data, profiles: null } as PinWithProfile);
          },
        },
      });
      return;
    }
    setDraft({ latitude: lat, longitude: lng });
  };

  const handlePinDragEnd = async (pinId: string, lat: number, lng: number) => {
    if (user && !(await canMarkPins(user.id, isAdmin))) return;
    setPins((prev) =>
      prev.map((p) => (p.id === pinId ? { ...p, latitude: lat, longitude: lng } : p)),
    );
    const { error } = await supabase
      .from("pins")
      .update({ latitude: lat, longitude: lng })
      .eq("id", pinId);
    if (error) {
      toast.error("Couldn't move pin");
    } else {
      toast.success("Pin moved");
    }
  };

  const toggleFilter = (t: PinType) => {
    setFilterTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  };

  const center = mapCenter ?? userPos ?? initialCenter.current;
  const zoom = mapZoom ?? (userPos ? 18 : 4);

  return (
    <div className="h-screen w-full relative">
      {googleMapsKey ? (
        <APIProvider apiKey={googleMapsKey} libraries={["places", "marker"]}>
          {/* Top bar */}
          <div className="absolute top-3 left-3 z-[1000] flex gap-2 items-start">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="secondary" size="sm" className="h-11 shadow-lg gap-2" data-tour="filter">
                  <Filter className="h-4 w-4" />
                  Filter
                  {rangeDays !== 90 && (
                    <span className="text-[10px] rounded bg-primary text-primary-foreground px-1.5 py-0.5">
                      {RANGES.find((r) => r.days === rangeDays)?.short}
                    </span>
                  )}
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
                    <button
                      type="button"
                      onClick={toggleCustomers}
                      className={cn(
                        "w-full text-left text-sm font-medium px-3 py-2 rounded-md border transition-colors mt-1.5",
                        showCustomers ? "bg-emerald-600 text-white border-emerald-600" : "bg-card border-border hover:bg-accent",
                      )}
                    >
                      {showCustomers ? "✓ Showing Jobber customers" : "Jobber customers hidden"}
                    </button>
                    {showCustomers && (
                      <p className="text-[11px] text-muted-foreground px-1 mt-1">
                        Zoom in to see them. <span className="text-violet-700 font-semibold">P</span> plan member ·{" "}
                        <span className="text-emerald-700 font-semibold">✓</span> done work ·{" "}
                        <span className="text-sky-700 font-semibold">•</span> booked · <span className="font-semibold">J</span> client, no work yet
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground px-1 mb-1.5">Show pins from</p>
                    <div className="grid grid-cols-5 gap-1">
                      {RANGES.map((r) => (
                        <button
                          key={r.days}
                          type="button"
                          onClick={() => chooseRange(r.days)}
                          className={cn(
                            "text-xs py-1.5 rounded-md border transition-colors",
                            rangeDays === r.days ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-accent",
                          )}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-muted-foreground px-1 mt-1">
                      Older pins are saved. Pick a longer range to see past neighbourhoods.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground px-1 mb-1">Pin types</p>
                    {visiblePinTypeConfigs.map((t) => {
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

            <div data-tour="address-search" className="w-72 max-w-[calc(100vw-9rem)]">
              <AddressSearch
                className="w-full"
                onSelect={(lat, lng) => {
                  setMapCenter([lat, lng]);
                  setMapZoom(18);
                }}
              />
            </div>

            {isAdmin && (
              <Button
                variant="secondary"
                size="icon"
                className="h-11 w-11 shadow-lg shrink-0"
                onClick={() => {
                  setDrawing(true);
                  setDrawPoints([]);
                  setArmedType(null);
                  toast.message("Tap the map to add corners", {
                    description: "Add at least 3 points, then tap Finish.",
                  });
                }}
                aria-label="Draw zone"
                title="Draw a zone"
                data-tour="draw-zone"
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}

            <Button
              variant="secondary"
              size="icon"
              className="h-11 w-11 shadow-lg shrink-0"
              onClick={() => signOut()}
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>

          <ShiftTargetsSheet />
          {comebacks.length > 0 && !drawing && (
            <button
              type="button"
              onClick={() => setComebacksOpen(true)}
              className="fixed left-3 bottom-[168px] z-[400] flex items-center gap-1.5 rounded-full px-3 h-10 shadow-lg text-sm font-semibold text-white"
              style={{ background: "var(--pin-comeback)" }}
            >
              <RotateCcw className="h-4 w-4" /> Comebacks ({comebacks.length})
            </button>
          )}
          <ComebacksSheet
            open={comebacksOpen}
            onClose={() => setComebacksOpen(false)}
            pins={comebacks}
            here={userPos ?? null}
            onPick={(p) => {
              setComebacksOpen(false);
              setMapCenter([p.latitude, p.longitude]);
              setMapZoom(19);
              const pin = visiblePins.find((x) => x.id === p.id);
              if (pin) setSelected(pin);
            }}
          />
          <RouteSaveSheet
            polygon={routePolygon}
            city={cities.find((c) => c.id === routeDraw?.cityId) ?? null}
            routes={routes}
            onDone={() => {
              setRoutePolygon(null);
              setRouteDraw(null);
              setDrawPoints([]);
              void navigate({ to: "/routes" as never });
            }}
            onCancel={() => {
              setRoutePolygon(null);
              setDrawing(true);
            }}
          />
          {/* Clock in/out — top-right, prominent */}
          <div className="absolute top-3 right-3 z-[1000]" data-tour="clock-button">
            <ClockButton />
          </div>

          {mounted ? (
            <PinsMap
              center={center}
              zoom={zoom}
              userPos={userPos}
              pins={mapPins}
              draggablePinIds={draggablePinIds}
              onMapClick={handleMapClick}
              onPinSelect={async (pinId) => {
                const pin = visiblePins.find((item) => item.id === pinId);
                if (!pin) return;
                setDraft(null);
                // Show what we have immediately; enrich with profile + full row in background.
                setSelected(pin);
                const [{ data: full }, { data: prof }] = await Promise.all([
                  supabase.from("pins").select("*").eq("id", pinId).maybeSingle(),
                  supabase
                    .from("profiles")
                    .select("full_name, email")
                    .eq("id", pin.user_id)
                    .maybeSingle(),
                ]);
                setSelected((cur) =>
                  cur && cur.id === pinId
                    ? ({ ...(full ?? cur), profiles: prof ?? null } as PinWithProfile)
                    : cur,
                );
              }}
              onPinDragEnd={handlePinDragEnd}
              onLocateMe={recenterOnMe}
              locating={locating}
              userAccuracy={userAccuracy}
              onBoundsChanged={setBounds}
            >
              <ZonesLayer
                zones={zones}
                onZoneClick={(id) => {
                  const z = zones.find((zone) => zone.id === id);
                  if (z) {
                    setDraft(null);
                    setSelected(null);
                    setSelectedZone(z);
                  }
                }}
              />
              <RoutesLayer routes={routes} cityName={cityName} highlight={highlightRoutes} />
              <CustomersLayer
                bounds={bounds}
                enabled={showCustomers && !drawing}
                onSelect={(c) => {
                  setSelected(null);
                  setDraft(null);
                  setCustomer(c);
                }}
              />
              <ZoneDrawer active={drawing} points={drawPoints} color={drawColor} />
            </PinsMap>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-muted text-sm text-muted-foreground">
              Loading map…
            </div>
          )}
        </APIProvider>
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-muted text-sm text-muted-foreground">
          {googleMapsError ?? "Loading map…"}
        </div>
      )}

      {/* Quick-drop palette — tap to arm, tap map to drop instantly */}
      <div className="fixed left-1/2 -translate-x-1/2 z-[400] max-w-[calc(100vw-1.5rem)] bottom-[calc(68px+env(safe-area-inset-bottom)+0.75rem)]" data-tour="quick-drop">
        <div className="bg-card/95 backdrop-blur px-2 py-2 rounded-2xl shadow-lg border border-border flex gap-1 overflow-x-auto">
          {visiblePinTypeConfigs.map((t) => {
            const count = pins.filter((p) => p.pin_type === t.value).length;
            const active = armedType === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => setArmedType((cur) => (cur === t.value ? null : t.value))}
                className={cn(
                  "flex flex-col items-center gap-0.5 px-2 py-1.5 min-w-[58px] rounded-xl transition-all",
                  active
                    ? "scale-105 ring-2 ring-offset-1 ring-offset-card"
                    : "hover:bg-accent",
                )}
                style={active ? ({ "--tw-ring-color": t.color } as React.CSSProperties) : undefined}
                title={`Tap, then tap the map to drop a ${t.label}`}
              >
                <span
                  className={cn(
                    "h-8 w-8 rounded-lg flex items-center justify-center text-base shadow-sm transition-transform",
                    active && "scale-110",
                  )}
                  style={{ background: t.color, color: "#fff" }}
                >
                  {t.emoji}
                </span>
                <span className="text-[10px] font-semibold text-foreground leading-none mt-1 whitespace-nowrap">
                  {t.label}
                </span>
                <span className="text-[9px] font-medium text-muted-foreground tabular-nums leading-none mt-0.5">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Armed banner */}
      {armedType && (
        <div className="fixed bottom-[calc(68px+env(safe-area-inset-bottom)+5.5rem)] left-1/2 -translate-x-1/2 z-[400] pointer-events-auto">
          <div
            className="flex items-center gap-2 pl-3 pr-1 py-1 rounded-full shadow-lg text-sm font-semibold text-white animate-in fade-in slide-in-from-bottom-2"
            style={{ background: PIN_TYPES.find((p) => p.value === armedType)?.color }}
          >
            <span>Tap map to drop {PIN_TYPES.find((p) => p.value === armedType)?.label}</span>
            <button
              type="button"
              onClick={() => setArmedType(null)}
              className="h-7 w-7 rounded-full bg-black/20 flex items-center justify-center hover:bg-black/30"
              aria-label="Cancel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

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

      {/* Drawing toolbar — admin only, while drawing a zone */}
      {drawing && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[500] flex items-center gap-2 bg-card/95 backdrop-blur border border-border shadow-lg rounded-full px-2 py-1.5">
          <span className="text-xs font-medium px-2">
            {drawPoints.length === 0
              ? "Tap map to start"
              : `${drawPoints.length} corner${drawPoints.length === 1 ? "" : "s"}`}
          </span>
          <div className="flex gap-1">
            {ZONE_COLORS.slice(0, 4).map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setDrawColor(c.value)}
                className={cn(
                  "h-6 w-6 rounded-full border-2 transition-all",
                  drawColor === c.value ? "border-foreground scale-110" : "border-transparent",
                )}
                style={{ background: c.value }}
                aria-label={c.name}
              />
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={drawPoints.length === 0}
            onClick={() => setDrawPoints((p) => p.slice(0, -1))}
            aria-label="Undo last corner"
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            onClick={() => {
              setDrawing(false);
              setDrawPoints([]);
              if (routeDraw) {
                setRouteDraw(null);
                void navigate({ to: "/routes" as never });
              }
            }}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            className="h-8 gap-1"
            disabled={drawPoints.length < 3}
            onClick={async () => {
              if (routeDraw) {
                setDrawing(false);
                if (routeDraw.redrawId) {
                  const { error } = await supabase
                    .from("routes")
                    .update({ polygon: drawPoints as unknown as never, door_estimate: null, updated_at: new Date().toISOString() })
                    .eq("id", routeDraw.redrawId);
                  if (error) toast.error(error.message);
                  else toast.success("Route redrawn");
                  setRouteDraw(null);
                  setDrawPoints([]);
                  void navigate({ to: "/routes" as never });
                } else {
                  setRoutePolygon(drawPoints);
                }
                return;
              }
              setPendingPolygon(drawPoints);
              setDrawing(false);
              setZoneFormOpen(true);
            }}
          >
            <Check className="h-4 w-4" />
            Finish
          </Button>
        </div>
      )}

      {routeHistory && !drawing && (
        <div className="fixed top-[100px] left-1/2 -translate-x-1/2 z-[400]">
          <button
            type="button"
            onClick={() => setRouteHistory(false)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full shadow-lg text-xs font-medium bg-card border border-border"
          >
            🕘 Showing all-time pins · <span className="text-primary font-semibold">Back to {RANGES.find((r) => r.days === rangeDays)?.short ?? "normal"}</span>
          </button>
        </div>
      )}
      <CustomerSheet customer={customer} onClose={() => setCustomer(null)} />

      {/* Today's zone banner — non-admins only, when assigned to an active zone */}
      {!drawing && myRoutesToday.length > 0 && (
        <div className="fixed top-[60px] left-1/2 -translate-x-1/2 z-[400] max-w-[calc(100vw-1.5rem)] flex flex-wrap gap-1 justify-center">
          {myRoutesToday.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => focusRoute(r.id)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full shadow-lg text-xs font-semibold text-white animate-zone-pulse"
              style={{ background: r.color }}
            >
              📍 Your route today: {routeLabel(cityName(r.city_id), r)}
              {r.door_estimate != null && (
                <span className="opacity-90 font-normal">
                  · {housesLabel(r.door_estimate, "doors")}
                  {myRouteStats[r.id] ? ` · ${myRouteStats[r.id].doorsThisAssignment} knocked · ≈ ${Math.max(0, r.door_estimate - myRouteStats[r.id].doorsThisAssignment)} left` : ""}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {!isAdmin && !drawing && myRoutesToday.length === 0 && activeTodayZones.length > 0 && (
        <div className="fixed top-[60px] left-1/2 -translate-x-1/2 z-[400] max-w-[calc(100vw-1.5rem)]">
          <button
            type="button"
            onClick={() => setSelectedZone(activeTodayZones[0])}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full shadow-lg text-xs font-semibold text-white animate-zone-pulse"
            style={{ background: activeTodayZones[0].color }}
          >
            <span>📍 You're on the {activeTodayZones[0].name} zone today</span>
          </button>
        </div>
      )}

      <ZoneFormSheet
        open={zoneFormOpen}
        onClose={() => {
          setZoneFormOpen(false);
          setPendingPolygon(null);
          setEditingZone(null);
        }}
        newPolygon={pendingPolygon}
        existing={editingZone}
      />

      <ZoneDetailsSheet
        zone={selectedZone}
        open={!!selectedZone}
        onClose={() => setSelectedZone(null)}
        canEdit={isAdmin}
        onEdit={(z) => {
          setSelectedZone(null);
          setEditingZone(z);
          setPendingPolygon(null);
          setZoneFormOpen(true);
        }}
      />

      <Tour
        steps={tourSteps}
        open={tour.open}
        onClose={tour.close}
        onFinish={tour.finish}
      />
    </div>
  );
}

const RANGES = [
  { days: -1, label: "Today", short: "Today" },
  { days: 90, label: "3 mo", short: "3 mo" },
  { days: 180, label: "6 mo", short: "6 mo" },
  { days: 365, label: "1 yr", short: "1 yr" },
  { days: 0, label: "All", short: "All time" },
];

/** Midnight today in Pacific time, as an ISO instant (for the "Today" pin filter). */
function startOfTodayIso() {
  const tz = "America/Vancouver";
  const d = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const probe = new Date(`${d}T12:00:00Z`);
  const offsetH = 12 - Number(probe.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).slice(0, 2));
  return new Date(Date.parse(`${d}T00:00:00Z`) + offsetH * 3_600_000).toISOString();
}
