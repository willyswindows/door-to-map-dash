/** Route planning: numbered routes per city, assigned to reps for date ranges. */

export type LatLng = [number, number];

export interface RouteCity {
  id: string;
  name: string;
  sort: number;
}
export interface RouteRow {
  id: string;
  city_id: string;
  number: number;
  nickname: string | null;
  polygon: LatLng[];
  color: string;
  notes: string | null;
  /** Estimated houses in the route (from OpenStreetMap buildings). */
  door_estimate: number | null;
}
export interface RouteAssignment {
  id: string;
  route_id: string;
  user_id: string;
  starts_on: string;
  ends_on: string;
}
export interface RouteStats {
  doors: number;
  doors90: number;
  lastKnocked: string | null;
  /** Doors knocked during the current (or most recent) assignment. */
  doorsThisAssignment: number;
}

const TZ = "America/Vancouver";
export const todayLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

export function shiftDate(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Mon–Fri of this week (next week once it's the weekend). */
export function defaultWeek(): { starts_on: string; ends_on: string } {
  const today = todayLocal();
  const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
  const monday = wd === 0 ? shiftDate(today, 1) : wd === 6 ? shiftDate(today, 2) : shiftDate(today, 1 - wd);
  return { starts_on: monday, ends_on: shiftDate(monday, 4) };
}

export const routeLabel = (cityName: string | undefined, r: Pick<RouteRow, "number" | "nickname">) =>
  `${cityName ?? "Route"} ${r.number}${r.nickname ? ` · ${r.nickname}` : ""}`;

export const niceDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
export const niceRange = (a: string, b: string) => (a === b ? niceDate(a) : `${niceDate(a)}–${niceDate(b)}`);

export const isCurrent = (a: RouteAssignment, day = todayLocal()) => a.starts_on <= day && day <= a.ends_on;
export const isUpcoming = (a: RouteAssignment, day = todayLocal()) => a.starts_on > day;

/** Ray-casting point-in-polygon on [lat, lng] pairs. */
export function insidePolygon(lat: number, lng: number, poly: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonBounds(poly: LatLng[]) {
  const lats = poly.map((p) => p[0]);
  const lngs = poly.map((p) => p[1]);
  return { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lngs), east: Math.max(...lngs) };
}

/** Centre and a zoom level that fits the route on a phone screen. */
export function polygonView(poly: LatLng[]): { center: LatLng; zoom: number } {
  const b = polygonBounds(poly);
  const span = Math.max(b.north - b.south, (b.east - b.west) * 0.66, 0.002);
  const zoom = Math.max(12, Math.min(18, Math.floor(Math.log2(360 / span)) - 1));
  return { center: [(b.north + b.south) / 2, (b.east + b.west) / 2], zoom };
}

/** "≈ 412 houses" (or nothing while it's being counted). */
export const housesLabel = (n: number | null | undefined, word = "houses") => (n == null ? null : `≈ ${n.toLocaleString()} ${word}`);

export const ROUTE_COLORS = ["#2563eb", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#db2777", "#65a30d", "#ca8a04"];
