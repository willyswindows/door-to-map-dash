/**
 * Scheduling engine: finds the next open arrival times for a quote, from the Jobber schedule and the crew list.
 *
 * Rules (from the owner):
 * - Capacity: $1,000 per person per day ($2,000 for a crew of two).
 * - Same-day jobs for a crew must be within 25 km of each other.
 * - Job length is estimated from its price at that daily rate.
 * Pure functions only (no I/O) so they can be tested against real schedules.
 */

export const TZ = "America/Vancouver";
export const DOLLARS_PER_PERSON_DAY = 1000;
export const MAX_KM = 25;
/** Travel/setup time kept free between jobs. */
export const BUFFER_MIN = 15;
/** Arrival times are offered on the half hour. */
export const STEP_MIN = 30;
/** Jobber "Sales" user: on every D2D visit, never a crew member. */
export const SALES_USER_ID = "Z2lkOi8vSm9iYmVyL1VzZXIvMzcxNTQ2Mw==";

export interface CrewMember {
  jobberUserId: string;
  name: string;
}
export interface Crew {
  id: string;
  name: string;
  members: CrewMember[];
  work_days: number[];
  day_start: string; // "08:00" or "08:00:00"
  day_end: string;
}
export interface Visit {
  id: string;
  start: Date;
  end: Date | null;
  allDay: boolean;
  userIds: string[];
  lat: number | null;
  lng: number | null;
  city: string | null;
  value: number;
}
export interface Slot {
  date: string; // YYYY-MM-DD (local)
  start: string; // ISO
  end: string; // ISO
  crewId: string;
  crewName: string;
  /** Jobs that crew already has that day (all within 25 km). */
  nearbyJobs: number;
  nearbyCity: string | null;
}
export interface Block {
  start: string;
  end: string;
  city: string | null;
  estimated: boolean; // all-day visit placed by the app, not a set time
}

// ---------- time helpers (Pacific time, DST-safe) ----------

const dtf = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

function parts(d: Date) {
  const p = Object.fromEntries(dtf.formatToParts(d).map((x) => [x.type, x.value]));
  return p as Record<string, string>;
}

/** Local calendar date (YYYY-MM-DD) of an instant. */
export function localDate(d: Date): string {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}`;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
export function weekdayOf(date: string): number {
  return WEEKDAYS[parts(zoned(date, "12:00")).weekday];
}

/** The instant of a local date + time ("08:30") in Pacific time. */
export function zoned(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Offset of Pacific time at that moment.
  const p = parts(new Date(guess));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess - (asUtc - guess));
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

const MIN = 60_000;

// ---------- distance ----------

export function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- capacity ----------

function dayMinutes(crew: Crew): number {
  const [sh, sm] = crew.day_start.split(":").map(Number);
  const [eh, em] = crew.day_end.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

/** Estimated on-site minutes for a job of this value, for this crew (rounded up to 30 min, at least 1 hour). */
export function jobMinutes(value: number, crew: Crew): number {
  const people = Math.max(1, crew.members.length);
  const raw = (value / (people * DOLLARS_PER_PERSON_DAY)) * dayMinutes(crew);
  return Math.max(60, Math.ceil(raw / STEP_MIN) * STEP_MIN);
}

function crewWorks(crew: Crew, date: string) {
  return crew.members.length > 0 && crew.work_days.includes(weekdayOf(date));
}

// ---------- assigning Jobber visits to crews ----------

/**
 * Which crew(s) each visit belongs to. A visit assigned to techs goes to every crew that has one of them
 * (e.g. Jordan+Nick together blocks both solo crews). A visit with no crew tech is "floating": it's placed
 * on the crew already working closest to it (else the least busy crew), since someone will have to do it.
 */
export function assignToCrews(visits: Visit[], crews: Crew[]): Map<string, Visit[]> {
  const byCrew = new Map<string, Visit[]>(crews.map((c) => [c.id, []]));
  const floating: Visit[] = [];
  for (const v of visits) {
    const techs = v.userIds.filter((u) => u !== SALES_USER_ID);
    const matches = crews.filter((c) => c.members.some((m) => techs.includes(m.jobberUserId)));
    // A shared job's dollars are split between the crews doing it.
    if (matches.length) matches.forEach((c) => byCrew.get(c.id)!.push({ ...v, value: v.value / matches.length }));
    else floating.push(v);
  }
  for (const v of floating) {
    if (!crews.length) break;
    let best = crews[0];
    let bestScore = Infinity;
    for (const c of crews) {
      const list = byCrew.get(c.id)!;
      const near =
        v.lat != null && v.lng != null
          ? Math.min(...list.filter((x) => x.lat != null).map((x) => km(v.lat!, v.lng!, x.lat!, x.lng!)), Infinity)
          : Infinity;
      const load = list.reduce((s, x) => s + x.value, 0) / (c.members.length * DOLLARS_PER_PERSON_DAY);
      // Prefer a crew already nearby; otherwise the least loaded.
      const score = near <= MAX_KM ? near : 1000 + load;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    byCrew.get(best.id)!.push(v);
  }
  return byCrew;
}

/** A crew's busy time that day: timed visits as booked; all-day visits packed into the first gaps that fit. */
export function busyBlocks(crew: Crew, date: string, visits: Visit[]): Block[] {
  const dayStart = zoned(date, crew.day_start).getTime();
  const dayEnd = zoned(date, crew.day_end).getTime();
  const blocks: { s: number; e: number; city: string | null; estimated: boolean }[] = [];
  for (const v of visits) {
    if (!v.allDay && v.end) blocks.push({ s: v.start.getTime(), e: v.end.getTime(), city: v.city, estimated: false });
  }
  blocks.sort((a, b) => a.s - b.s);
  for (const v of visits.filter((x) => x.allDay || !x.end)) {
    const need = jobMinutes(v.value, crew) * MIN;
    const at = firstFit(blocks, dayStart, dayEnd, need) ?? dayStart;
    blocks.push({ s: at, e: at + need, city: v.city, estimated: true });
    blocks.sort((a, b) => a.s - b.s);
  }
  return blocks.map((b) => ({ start: new Date(b.s).toISOString(), end: new Date(b.e).toISOString(), city: b.city, estimated: b.estimated }));
}

/** Earliest start (on the half hour) where `need` ms fits between busy blocks, keeping a buffer around them. */
function firstFit(blocks: { s: number; e: number }[], dayStart: number, dayEnd: number, need: number): number | null {
  const step = STEP_MIN * MIN;
  const buf = BUFFER_MIN * MIN;
  let cursor = dayStart;
  const sorted = [...blocks].sort((a, b) => a.s - b.s);
  for (const b of [...sorted, { s: dayEnd + buf, e: dayEnd + buf }]) {
    const start = dayStart + Math.ceil((cursor - dayStart) / step) * step;
    if (start + need + buf <= b.s && start + need <= dayEnd) return start;
    cursor = Math.max(cursor, b.e + buf);
  }
  return null;
}

// ---------- the slot finder ----------

export interface FindSlotsInput {
  crews: Crew[];
  visits: Visit[];
  lat: number;
  lng: number;
  value: number;
  /** First day to consider (local date). */
  fromDate: string;
  days?: number;
  count?: number;
}

/**
 * Next open arrival times, one per day: a crew that works that day, has room in dollars and in time,
 * and whose other jobs that day are all within 25 km of this customer. Days where the crew is already
 * working nearby are preferred over an empty crew on the same day.
 */
export function findSlots(input: FindSlotsInput): Slot[] {
  const { crews, visits, lat, lng, value, fromDate } = input;
  const days = input.days ?? 56;
  const count = input.count ?? 3;
  const out: Slot[] = [];

  const byDate = new Map<string, Visit[]>();
  for (const v of visits) {
    const d = localDate(v.start);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(v);
  }

  for (let i = 0; i < days && out.length < count; i++) {
    const date = addDays(fromDate, i);
    const working = crews.filter((c) => crewWorks(c, date));
    if (!working.length) continue;
    const assigned = assignToCrews(byDate.get(date) ?? [], working);

    let best: (Slot & { t: number }) | null = null;
    for (const crew of working) {
      const list = assigned.get(crew.id) ?? [];
      const located = list.filter((v) => v.lat != null && v.lng != null);
      if (located.some((v) => km(lat, lng, v.lat!, v.lng!) > MAX_KM)) continue;
      const booked = list.reduce((s, v) => s + v.value, 0);
      if (booked + value > crew.members.length * DOLLARS_PER_PERSON_DAY) continue;

      const need = jobMinutes(value, crew) * MIN;
      const blocks = busyBlocks(crew, date, list).map((b) => ({ s: Date.parse(b.start), e: Date.parse(b.end) }));
      const at = firstFit(blocks, zoned(date, crew.day_start).getTime(), zoned(date, crew.day_end).getTime(), need);
      if (at == null) continue;

      const cities = located.map((v) => v.city).filter(Boolean) as string[];
      const slot = {
        date,
        start: new Date(at).toISOString(),
        end: new Date(at + need).toISOString(),
        crewId: crew.id,
        crewName: crew.name,
        nearbyJobs: list.length,
        nearbyCity: cities[0] ?? null,
        t: at,
      };
      // Prefer clustering with jobs already booked nearby, then the earliest time.
      const better = !best || (slot.nearbyJobs > 0 && best.nearbyJobs === 0) || ((slot.nearbyJobs > 0) === (best.nearbyJobs > 0) && slot.t < best.t);
      if (better) best = slot;
    }
    if (best) {
      const { t: _t, ...slot } = best;
      out.push(slot);
    }
  }
  return out;
}

/** Schedule for display: per day, per crew, busy blocks with city only (no names or prices). */
export function scheduleView(crews: Crew[], visits: Visit[], fromDate: string, days: number) {
  const out: { date: string; crews: { crewId: string; crewName: string; blocks: Block[] }[] }[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(fromDate, i);
    const dayVisits = visits.filter((v) => localDate(v.start) === date);
    const working = crews.filter((c) => crewWorks(c, date));
    if (!working.length && !dayVisits.length) continue;
    const assigned = assignToCrews(dayVisits, working);
    out.push({
      date,
      crews: working.map((c) => ({ crewId: c.id, crewName: c.name, blocks: busyBlocks(c, date, assigned.get(c.id) ?? []) })),
    });
  }
  return out;
}

/** Pacific-time label like "Tue Apr 14, 10:00 am". */
export function slotLabel(startIso: string): string {
  return new Date(startIso)
    .toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    .replace(" AM", " am")
    .replace(" PM", " pm");
}

