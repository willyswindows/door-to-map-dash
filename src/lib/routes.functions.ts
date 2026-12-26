import { createServerFn } from "@tanstack/react-start";
import { adminDb, requireUser } from "./jobber.server";
import { insidePolygon, polygonBounds, todayLocal, type LatLng, type RouteStats } from "./routes";

/**
 * Per-route numbers for the planner: doors knocked inside the route (all time and last 90 days), when it was
 * last worked, and doors knocked during its current or most recent assignment.
 */
export const routeStatsFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const v = input as { accessToken?: unknown };
    if (typeof v?.accessToken !== "string") throw new Error("Bad request");
    return { accessToken: v.accessToken };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; stats?: Record<string, RouteStats>; error?: string }> => {
    try {
      await requireUser(data.accessToken);
    } catch {
      return { ok: false, error: "Signed out" };
    }
    const db = adminDb();
    const [{ data: routes }, { data: assigns }] = await Promise.all([
      db.from("routes").select("id, polygon"),
      db.from("route_assignments").select("route_id, starts_on, ends_on"),
    ]);
    if (!routes?.length) return { ok: true, stats: {} };

    // Only load pins inside the box that covers every route.
    const polys = routes.map((r) => ({ id: r.id, poly: r.polygon as unknown as LatLng[] }));
    const all = polys.flatMap((p) => p.poly);
    const box = polygonBounds(all);
    const pins: { latitude: number; longitude: number; updated_at: string }[] = [];
    for (let from = 0; from < 100_000; from += 1000) {
      const { data: page } = await db
        .from("pins")
        .select("latitude, longitude, updated_at")
        .neq("pin_type", "flyer")
        .gte("latitude", box.south)
        .lte("latitude", box.north)
        .gte("longitude", box.west)
        .lte("longitude", box.east)
        .range(from, from + 999);
      pins.push(...(page ?? []));
      if (!page || page.length < 1000) break;
    }

    const today = todayLocal();
    const cutoff90 = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const stats: Record<string, RouteStats> = {};
    for (const { id, poly } of polys) {
      const b = polygonBounds(poly);
      // Current assignment, else the most recent past one.
      const mine = (assigns ?? []).filter((a) => a.route_id === id && a.starts_on <= today).sort((x, y) => (x.starts_on < y.starts_on ? 1 : -1));
      const current = mine[0];
      const s: RouteStats = { doors: 0, doors90: 0, lastKnocked: null, doorsThisAssignment: 0 };
      for (const p of pins) {
        if (p.latitude < b.south || p.latitude > b.north || p.longitude < b.west || p.longitude > b.east) continue;
        if (!insidePolygon(p.latitude, p.longitude, poly)) continue;
        s.doors++;
        if (p.updated_at >= cutoff90) s.doors90++;
        if (!s.lastKnocked || p.updated_at > s.lastKnocked) s.lastKnocked = p.updated_at;
        if (current) {
          const d = new Date(p.updated_at).toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
          if (d >= current.starts_on && d <= current.ends_on) s.doorsThisAssignment++;
        }
      }
      stats[id] = s;
    }
    return { ok: true, stats };
  });

// ---------- House counts ----------

const SKIP = new Set([
  "garage", "garages", "shed", "carport", "roof", "hut", "cabin", "barn", "farm_auxiliary", "greenhouse", "stable",
  "commercial", "industrial", "retail", "warehouse", "office", "supermarket", "school", "kindergarten", "university",
  "church", "chapel", "mosque", "temple", "public", "civic", "government", "hospital", "fire_station", "train_station",
  "transportation", "parking", "service", "storage_tank", "silo", "construction", "ruins", "boathouse", "bunker",
  "sports_hall", "hotel", "college", "manufacture", "toilets", "kiosk", "gazebo", "pavilion",
]);

/** Area in m² of a lat/lng ring (equirectangular, fine at house scale). */
function ringArea(ring: { lat: number; lon: number }[]) {
  if (ring.length < 3) return 0;
  const lat0 = (ring[0].lat * Math.PI) / 180;
  const mx = 111_320 * Math.cos(lat0), my = 110_540;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j].lon * mx) * (ring[i].lat * my) - (ring[i].lon * mx) * (ring[j].lat * my);
  }
  return Math.abs(a / 2);
}

/**
 * Estimated houses inside a polygon, from OpenStreetMap buildings: houses/duplexes count 1 (2 for a duplex),
 * townhouse rows count by size, untagged buildings count if house-sized (55–600 m²); garages, sheds, shops,
 * farms and public buildings are skipped. Apartment blocks count once (one door to knock).
 */
export async function estimateHouses(poly: LatLng[]): Promise<number> {
  const polyStr = poly.map(([lat, lng]) => `${lat.toFixed(6)} ${lng.toFixed(6)}`).join(" ");
  const query = `[out:json][timeout:25];way["building"](poly:"${polyStr}");out tags geom;`;
  // Public OpenStreetMap servers: try each with a time limit so a busy server never hangs the app.
  let res: Response | null = null;
  let lastProblem = "";
  const hosts = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];
  // Two rounds through the servers, with a short pause, since busy servers often answer 429/504 briefly.
  for (const host of [...hosts, ...hosts]) {
    if (lastProblem) await new Promise((r) => setTimeout(r, 1200));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20_000);
    try {
      const r = await fetch(host, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "WillysFieldSales/1.0 (willyswindows.ca)" },
        body: "data=" + encodeURIComponent(query),
        signal: ctl.signal,
      });
      if (r.ok) {
        res = r;
        break;
      }
      lastProblem = `${new URL(host).host} answered ${r.status}`;
    } catch (e) {
      lastProblem = `${new URL(host).host} ${e instanceof Error && e.name === "AbortError" ? "timed out" : "unreachable"}`;
    } finally {
      clearTimeout(timer);
    }
  }
  if (!res) throw new Error(`Couldn't get building data (${lastProblem}). Tap Recount houses again in a minute.`);
  const json = (await res.json()) as { elements: { tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] };
  let houses = 0;
  for (const el of json.elements ?? []) {
    const t = (el.tags?.building ?? "yes").toLowerCase();
    if (SKIP.has(t)) continue;
    const area = ringArea(el.geometry ?? []);
    if (t === "house" || t === "detached" || t === "bungalow" || t === "residential" || t === "static_caravan") houses += area > 25 ? 1 : 0;
    else if (t === "semidetached_house" || t === "duplex") houses += 2;
    else if (t === "terrace" || t === "townhouse") houses += Math.max(2, Math.round(area / 110));
    else if (t === "apartments") houses += 1;
    else if (t === "yes") houses += area >= 55 && area <= 600 ? 1 : 0;
  }
  return houses;
}

/** (Re)counts houses for one route, or every route missing a count (admins only). */
export const countRouteHousesFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const v = input as { accessToken?: unknown; routeId?: unknown };
    if (typeof v?.accessToken !== "string") throw new Error("Bad request");
    return { accessToken: v.accessToken, routeId: typeof v.routeId === "string" ? v.routeId : null };
  })
  .handler(async ({ data }): Promise<{ ok: boolean; counts?: Record<string, number>; error?: string }> => {
    try {
      const { user } = await requireUser(data.accessToken);
      const { isAdmin } = await import("./jobber.server");
      if (!(await isAdmin(user.id))) return { ok: false, error: "Admins only." };
    } catch {
      return { ok: false, error: "Signed out" };
    }
    const db = adminDb();
    const q = db.from("routes").select("id, polygon");
    const { data: rows } = data.routeId ? await q.eq("id", data.routeId) : await q.is("door_estimate", null).limit(10);
    const counts: Record<string, number> = {};
    try {
      for (const r of rows ?? []) {
        const n = await estimateHouses(r.polygon as unknown as LatLng[]);
        counts[r.id] = n;
        await db.from("routes").update({ door_estimate: n, door_estimate_at: new Date().toISOString() }).eq("id", r.id);
      }
    } catch (e) {
      return { ok: false, counts, error: e instanceof Error ? e.message : String(e) };
    }
    return { ok: true, counts };
  });
