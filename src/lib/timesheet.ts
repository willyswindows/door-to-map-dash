import { format, startOfDay, differenceInMinutes } from "date-fns";

export interface ShiftRow {
  id: string;
  user_id: string;
  clock_in_time: string;
  clock_out_time: string | null;
  total_minutes: number | null;
}

export interface DayBucket {
  dateIso: string; // yyyy-MM-dd
  dateLabel: string; // e.g. "Mon, Apr 21"
  totalMinutes: number;
  shifts: ShiftRow[];
}

/** Group shifts by local day, with running totals. Active shifts count up to "now". */
export function bucketShiftsByDay(shifts: ShiftRow[], now = Date.now()): DayBucket[] {
  const map = new Map<string, DayBucket>();
  for (const s of shifts) {
    const start = new Date(s.clock_in_time);
    const dayKey = format(startOfDay(start), "yyyy-MM-dd");
    const minutes =
      s.total_minutes ??
      (s.clock_out_time
        ? differenceInMinutes(new Date(s.clock_out_time), start)
        : Math.max(0, differenceInMinutes(new Date(now), start)));
    const existing = map.get(dayKey);
    if (existing) {
      existing.totalMinutes += minutes;
      existing.shifts.push(s);
    } else {
      map.set(dayKey, {
        dateIso: dayKey,
        dateLabel: format(start, "EEE, MMM d"),
        totalMinutes: minutes,
        shifts: [s],
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => (a.dateIso < b.dateIso ? 1 : -1));
}

export function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatHoursDecimal(minutes: number): string {
  return (minutes / 60).toFixed(2);
}

/** Build a CSV string for a list of shifts. */
export function shiftsToCsv(
  repName: string,
  shifts: ShiftRow[],
  now = Date.now(),
): string {
  const rows = [
    ["Rep", "Date", "Clock in", "Clock out", "Hours"].join(","),
  ];
  for (const s of shifts) {
    const start = new Date(s.clock_in_time);
    const end = s.clock_out_time ? new Date(s.clock_out_time) : null;
    const minutes =
      s.total_minutes ??
      (end
        ? differenceInMinutes(end, start)
        : Math.max(0, differenceInMinutes(new Date(now), start)));
    rows.push(
      [
        csvEscape(repName),
        format(start, "yyyy-MM-dd"),
        format(start, "h:mm a"),
        end ? format(end, "h:mm a") : "(active)",
        (minutes / 60).toFixed(2),
      ].join(","),
    );
  }
  return rows.join("\n");
}

function csvEscape(s: string): string {
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
