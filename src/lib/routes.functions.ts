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
