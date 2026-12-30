import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { APIProvider, Map as GMap, useMap, useMapsLibrary, type MapMouseEvent } from "@vis.gl/react-google-maps";
import { loadGoogleMapsKey } from "@/lib/maps-key";
import { Button } from "@/components/ui/button";
import { Check, Loader2, Plus, Sparkles, Trash2, Undo2, X } from "lucide-react";

/**
 * Satellite measuring tool for quotes, like Google Earth's ruler:
 * - "area": tap around a roof outline (footprint from above) → square feet. Several shapes add up.
 * - "length": tap along each gutter run → linear feet. Several runs add up.
 * Corners can be dragged after placing them.
 */
export type MeasureMode = "area" | "length";
type LatLng = { lat: number; lng: number };

const SQFT_PER_M2 = 10.7639;
const FT_PER_M = 3.28084;
const COLORS = ["#facc15", "#22d3ee", "#f472b6", "#a3e635", "#fb923c"];

// While the measuring map is up (and briefly after it closes), sheets underneath must not treat taps or
// focus on it as "outside" and close themselves.
let guardUntil = 0;
const MAX_GUTTER_RUNS = 3;
export const measureGuardActive = () => Date.now() < guardUntil;

export function MeasureSheet(props: {
  open: boolean;
  mode: MeasureMode;
  center: { lat: number; lng: number } | null;
  title: string;
  onClose: () => void;
  onUse: (value: number) => void;
}) {
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    if (props.open && !key) void loadGoogleMapsKey().then(setKey).catch(() => setKey(""));
  }, [props.open, key]);
  useEffect(() => {
    if (props.open) guardUntil = Number.POSITIVE_INFINITY;
    else if (guardUntil === Number.POSITIVE_INFINITY) guardUntil = Date.now() + 800;
  }, [props.open]);
  if (!props.open || typeof document === "undefined") return null;
  // Rendered on top of the quote sheet; pointer-events re-enabled because the sheet blocks the rest of the page.
  return createPortal(
    <div className="fixed inset-0 z-[1200] bg-black" style={{ pointerEvents: "auto" }}>
      {key ? (
        <APIProvider apiKey={key} libraries={["places", "marker"]}>
          <Measurer {...props} />
        </APIProvider>
      ) : (
        <div className="h-full flex items-center justify-center text-white text-sm">{key === "" ? "Map unavailable" : "Loading satellite view…"}</div>
      )}
    </div>,
    document.body,
  );
}

type AutoRoof = { sqft: number; date: string; old: boolean; quality: string; box: { sw: LatLng; ne: LatLng } };

/** Google Solar API: footprint of the building nearest the pin. The Maps key is website-restricted, so this runs in the browser. */
async function autoRoof(lat: number, lng: number): Promise<AutoRoof> {
  const key = await loadGoogleMapsKey();
  const r = await fetch(
    `https://solar.googleapis.com/v1/buildingInsights:findClosest?location.latitude=${lat}&location.longitude=${lng}&requiredQuality=LOW&key=${key}`,
  );
  const j = await r.json();
  if (!r.ok || j.error) {
    throw new Error(j.error?.status === "NOT_FOUND" ? "Google has no roof data for this house." : "Couldn't get roof data right now.");
  }
  const m2 = j.solarPotential?.wholeRoofStats?.groundAreaMeters2 ?? j.solarPotential?.wholeRoofStats?.areaMeters2;
  if (!m2) throw new Error("Google has no roof data for this house.");
  const d = j.imageryDate ?? {};
  const taken = new Date(d.year ?? 2000, (d.month ?? 1) - 1, 1);
  return {
    sqft: Math.round(m2 * SQFT_PER_M2),
    date: taken.toLocaleDateString("en-US", { month: "short", year: "numeric" }),
    old: Date.now() - taken.getTime() > 5 * 365 * 86_400_000,
    quality: String(j.imageryQuality ?? "").toLowerCase(),
    box: {
      sw: { lat: j.boundingBox.sw.latitude, lng: j.boundingBox.sw.longitude },
      ne: { lat: j.boundingBox.ne.latitude, lng: j.boundingBox.ne.longitude },
    },
  };
}

function Measurer({ mode, center, title, onClose, onUse }: Parameters<typeof MeasureSheet>[0]) {
  // Each shape (area) or run (length) is a list of points; the last one is the one being drawn.
  const [shapes, setShapes] = useState<LatLng[][]>([[]]);
  const [total, setTotal] = useState(0);
  const geometry = useMapsLibrary("geometry");
  // Roof size from Google's Solar data (area mode only); manual tracing stays available.
  const [auto, setAuto] = useState<AutoRoof | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoError, setAutoError] = useState<string | null>(null);
  const runAuto = async () => {
    if (!center) return;
    setAutoBusy(true);
    setAutoError(null);
    try {
      setAuto(await autoRoof(center.lat, center.lng));
    } catch (e) {
      setAutoError(e instanceof Error ? e.message : "Couldn't get roof data.");
    } finally {
      setAutoBusy(false);
    }
  };

  const onClick = useCallback((e: MapMouseEvent) => {
    const ll = e.detail.latLng;
    if (!ll) return;
    setShapes((s) => {
      const copy = s.map((x) => [...x]);
      copy[copy.length - 1].push({ lat: ll.lat, lng: ll.lng });
      return copy;
    });
  }, []);

  // Live total.
  useEffect(() => {
    if (!geometry) return;
    let t = 0;
    for (const s of shapes) {
      const path = s.map((p) => new google.maps.LatLng(p.lat, p.lng));
      if (mode === "area" && path.length >= 3) t += geometry.spherical.computeArea(path) * SQFT_PER_M2;
      if (mode === "length" && path.length >= 2) t += geometry.spherical.computeLength(path) * FT_PER_M;
    }
    setTotal(Math.round(t));
  }, [shapes, geometry, mode]);

  const current = shapes[shapes.length - 1];
  // Gutters: at most 3 runs. A run can turn corners, so one run can go around several edges.
  const atRunLimit = mode === "length" && shapes.length >= MAX_GUTTER_RUNS;
  const canAddShape = mode === "area" ? current.length >= 3 : current.length >= 2 && !atRunLimit;
  const unit = mode === "area" ? "sq ft" : "ft";

  return (
    <div className="h-full w-full relative">
      <GMap
        defaultCenter={center ?? { lat: 49.05, lng: -122.3 }}
        defaultZoom={20}
        mapTypeId="satellite"
        tilt={0}
        gestureHandling="greedy"
        disableDefaultUI
        disableDoubleClickZoom
        clickableIcons={false}
        onClick={onClick}
        style={{ width: "100%", height: "100%" }}
      >
        <Shapes shapes={shapes} mode={mode} onEdit={setShapes} />
        {auto && <AutoBox box={auto.box} />}
      </GMap>

      {/* Header */}
      <div className="absolute top-0 inset-x-0 p-3 flex items-start gap-2 pointer-events-none">
        <Button size="icon" variant="secondary" className="h-10 w-10 shadow-lg pointer-events-auto" onClick={onClose} aria-label="Close">
          <X className="h-5 w-5" />
        </Button>
        <div className="flex-1 rounded-xl bg-black/70 text-white px-3 py-2 text-xs leading-snug">
          <div className="font-semibold text-sm">{title}</div>
          {mode === "area"
            ? "Tap each corner of the roof, seen from above. Drag a corner to adjust. Add another shape for a garage or addition."
            : `Tap along the gutters, corner to corner. One run can turn corners, so keep going around the house. Up to ${MAX_GUTTER_RUNS} runs.`}
        </div>
      </div>

      {/* Footer */}
      <div className="absolute bottom-0 inset-x-0 p-3 pb-[calc(env(safe-area-inset-bottom)+12px)] space-y-2">
        {mode === "area" && (
          <div className="rounded-2xl bg-card shadow-xl p-3">
            {!auto ? (
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">
                  {autoError ?? "Let Google measure the roof footprint for this house."}
                </div>
                <Button size="sm" variant="secondary" onClick={runAuto} disabled={autoBusy || !center} className="shrink-0">
                  {autoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1" />}
                  {autoBusy ? "" : autoError ? "Try again" : "Auto-measure"}
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">
                    Google roof data: {auto.sqft.toLocaleString()} sq ft
                  </div>
                  <div className={`text-[11px] ${auto.old ? "text-amber-700" : "text-muted-foreground"}`}>
                    Photo from {auto.date}
                    {auto.old ? " — check the house looks the same today" : ""}. Make sure the dashed box is this house.
                  </div>
                </div>
                <Button size="sm" onClick={() => onUse(auto.sqft)} className="shrink-0">
                  <Check className="h-4 w-4 mr-1" /> Use
                </Button>
              </div>
            )}
          </div>
        )}
        <div className="rounded-2xl bg-card shadow-xl p-3">
          <div className="flex items-end justify-between">
            <div>
              <div className="text-xs text-muted-foreground">
                {mode === "area" ? "Footprint" : "Gutter length"}
                {shapes.filter((s) => s.length).length > 1 ? ` · ${shapes.filter((s) => s.length).length} ${mode === "area" ? "shapes" : "runs"}` : ""}
              </div>
              <div className="text-3xl font-bold tabular-nums">
                {total.toLocaleString()} <span className="text-base font-medium text-muted-foreground">{unit}</span>
              </div>
            </div>
            <div className="flex gap-1">
              <Button
                size="icon"
                variant="outline"
                className="h-10 w-10"
                aria-label="Undo last point"
                disabled={shapes.length === 1 && current.length === 0}
                onClick={() =>
                  setShapes((s) => {
                    const copy = s.map((x) => [...x]);
                    if (copy[copy.length - 1].length) copy[copy.length - 1].pop();
                    else if (copy.length > 1) copy.pop();
                    return copy;
                  })
                }
              >
                <Undo2 className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="outline" className="h-10 w-10" aria-label="Clear" onClick={() => setShapes([[]])}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="flex gap-2 mt-3">
            <Button variant="outline" className="flex-1 h-11" disabled={!canAddShape} onClick={() => setShapes((s) => [...s, []])}>
              <Plus className="h-4 w-4 mr-1" /> {mode === "area" ? "Add shape" : atRunLimit ? `${MAX_GUTTER_RUNS} runs max` : `New run (${shapes.length}/${MAX_GUTTER_RUNS})`}
            </Button>
            <Button className="flex-1 h-11" disabled={total <= 0} onClick={() => onUse(total)}>
              <Check className="h-4 w-4 mr-1" /> Use {total.toLocaleString()} {unit}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Draws the shapes/runs on the map with draggable corners, and reports edits back. */
function Shapes({ shapes, mode, onEdit }: { shapes: LatLng[][]; mode: MeasureMode; onEdit: (s: LatLng[][]) => void }) {
  const map = useMap();
  const maps = useMapsLibrary("maps");
  const drawn = useRef<(google.maps.Polygon | google.maps.Polyline | google.maps.Marker)[]>([]);
  const editRef = useRef(onEdit);
  editRef.current = onEdit;
  const shapesRef = useRef(shapes);
  shapesRef.current = shapes;

  useEffect(() => {
    if (!map || !maps) return;
    drawn.current.forEach((d) => d.setMap(null));
    drawn.current = [];
    shapes.forEach((s, i) => {
      if (!s.length) return; // nothing tapped yet for this shape
      const color = COLORS[i % COLORS.length];
      // Always build from an MVCArray so there's a path to listen to, even with one point.
      const path = new google.maps.MVCArray(s.map((p) => new google.maps.LatLng(p.lat, p.lng)));
      const common = { map, editable: true, clickable: true, strokeColor: color, strokeWeight: 3, strokeOpacity: 1 };
      const obj =
        mode === "area"
          ? new maps.Polygon({ ...common, paths: path, fillColor: color, fillOpacity: 0.25 })
          : new maps.Polyline({ ...common, path });
      const mvc = path;
      const sync = () => {
        const pts = mvc.getArray().map((ll) => ({ lat: ll.lat(), lng: ll.lng() }));
        const next = shapesRef.current.map((x) => [...x]);
        next[i] = pts;
        editRef.current(next);
      };
      // Dragging a corner (or the midpoint handle) updates the measurement.
      mvc.addListener("set_at", sync);
      mvc.addListener("insert_at", sync);
      // Taps on the shape itself still add a point to the shape being drawn.
      obj.addListener("click", (e: google.maps.PolyMouseEvent) => {
        if (e.vertex != null || e.edge != null || !e.latLng) return;
        const next = shapesRef.current.map((x) => [...x]);
        next[next.length - 1].push({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        editRef.current(next);
      });
      drawn.current.push(obj);
      // A single first point isn't visible as a line, so mark it with a dot.
      if (s.length === 1) {
        drawn.current.push(
          new google.maps.Marker({
            map,
            position: s[0],
            clickable: false,
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 5, fillColor: color, fillOpacity: 1, strokeColor: "#000", strokeWeight: 1 },
          }),
        );
      }
    });
    return () => drawn.current.forEach((d) => d.setMap(null));
    // Redraw when the number of points changes (adds/undo), not on every drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, maps, mode, shapes.map((s) => s.length).join()]);

  return null;
}

/** Dashed outline of the building Google measured, so the rep can confirm it's the right house. */
function AutoBox({ box }: { box: { sw: LatLng; ne: LatLng } }) {
  const map = useMap();
  const maps = useMapsLibrary("maps");
  useEffect(() => {
    if (!map || !maps) return;
    const rect = new maps.Rectangle({
      map,
      bounds: { south: box.sw.lat, west: box.sw.lng, north: box.ne.lat, east: box.ne.lng },
      strokeColor: "#ffffff",
      strokeWeight: 2,
      strokeOpacity: 0.95,
      fillColor: "#ffffff",
      fillOpacity: 0.08,
      clickable: false,
      zIndex: 0,
    });
    // Dashed look: overlay a dashed polyline on the same edges.
    const dash = new maps.Polyline({
      map,
      path: [
        { lat: box.sw.lat, lng: box.sw.lng },
        { lat: box.sw.lat, lng: box.ne.lng },
        { lat: box.ne.lat, lng: box.ne.lng },
        { lat: box.ne.lat, lng: box.sw.lng },
        { lat: box.sw.lat, lng: box.sw.lng },
      ],
      strokeOpacity: 0,
      icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, strokeColor: "#000", scale: 2 }, offset: "0", repeat: "10px" }],
      clickable: false,
    });
    return () => {
      rect.setMap(null);
      dash.setMap(null);
    };
  }, [map, maps, box]);
  return null;
}
