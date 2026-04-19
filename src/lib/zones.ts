export type LatLng = [number, number];

export const ZONE_COLORS = [
  { name: "Red", value: "#ef4444" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Green", value: "#22c55e" },
  { name: "Orange", value: "#f97316" },
  { name: "Purple", value: "#a855f7" },
  { name: "Yellow", value: "#eab308" },
] as const;

export const ZONE_ACTIVITIES = [
  { value: "knocking", label: "Knocking", emoji: "🚪" },
  { value: "flyers", label: "Flyers", emoji: "📄" },
  { value: "quotes", label: "Quotes", emoji: "💬" },
  { value: "follow_ups", label: "Follow-ups", emoji: "🔁" },
  { value: "other", label: "Other", emoji: "📍" },
] as const;

export type ZoneActivity = (typeof ZONE_ACTIVITIES)[number]["value"];

export interface Zone {
  id: string;
  created_by: string;
  name: string;
  color: string;
  activity: string;
  polygon: LatLng[];
  starts_on: string; // YYYY-MM-DD
  ends_on: string;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface ZoneAssignee {
  id: string;
  zone_id: string;
  user_id: string;
}

export interface ZoneWithAssignees extends Zone {
  assignees: { user_id: string; full_name: string | null; email: string }[];
}

/** Today's date as YYYY-MM-DD in local time */
export function todayLocalISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isZoneActiveToday(z: Pick<Zone, "starts_on" | "ends_on">): boolean {
  const t = todayLocalISO();
  return z.starts_on <= t && t <= z.ends_on;
}

export function isZoneUpcoming(z: Pick<Zone, "starts_on">): boolean {
  return z.starts_on > todayLocalISO();
}

export function isZonePast(z: Pick<Zone, "ends_on">): boolean {
  return z.ends_on < todayLocalISO();
}

/** Format a date range for display ("Today", "Tomorrow", "Mon Apr 21", or "Apr 21 → Apr 24") */
export function formatZoneRange(starts: string, ends: string): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };
  if (starts === ends) {
    const t = todayLocalISO();
    if (starts === t) return "Today";
    // tomorrow check
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const ty = tomorrow.getFullYear();
    const tm = String(tomorrow.getMonth() + 1).padStart(2, "0");
    const td = String(tomorrow.getDate()).padStart(2, "0");
    if (starts === `${ty}-${tm}-${td}`) return "Tomorrow";
    return fmt(starts);
  }
  return `${fmt(starts)} → ${fmt(ends)}`;
}

export function getZoneActivity(value: string) {
  return ZONE_ACTIVITIES.find((a) => a.value === value) ?? ZONE_ACTIVITIES[ZONE_ACTIVITIES.length - 1];
}

export function polygonCenter(points: LatLng[]): LatLng | null {
  if (points.length === 0) return null;
  let lat = 0;
  let lng = 0;
  for (const [a, b] of points) {
    lat += a;
    lng += b;
  }
  return [lat / points.length, lng / points.length];
}
