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
/** A person's time off (or everyone's, when jobberUserId is null), inclusive local dates. */
export interface TimeOff {
  jobberUserId: string | null;
  start_date: string;
  end_date: string;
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
  /** Distance from the customer to the crew's closest job that day (km), when they have one. */
  nearestKm: number | null;
}

/** A booked crew-day that still has room: what reps should try to fill. */
export interface OpenSlot {
  date: string;
  crewId: string;
  crewName: string;
  city: string | null;
  lat: number | null;
  lng: number | null;
  jobs: number;
  /** Dollars still bookable that day for the crew. */
  roomDollars: number;
  /** Longest free stretch that day. */
  gapStart: string;
  gapEnd: string;
  /** Distance from the rep (km), when the rep's location is known. */
  km: number | null;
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

// ---------- days off ----------

function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const day = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function easter(year: number): string {
  // Anonymous Gregorian algorithm.
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const holidayCache = new Map<number, Map<string, string>>();
/** BC statutory holidays (plus the Monday after one that lands on a Sunday). */
export function bcStatHolidays(year: number): Map<string, string> {
  if (holidayCache.has(year)) return holidayCache.get(year)!;
  const h = new Map<string, string>();
  const fixed: [string, string][] = [
    [`${year}-01-01`, "New Year's Day"],
    [`${year}-07-01`, "Canada Day"],
    [`${year}-09-30`, "Truth and Reconciliation Day"],
    [`${year}-11-11`, "Remembrance Day"],
    [`${year}-12-25`, "Christmas Day"],
  ];
  for (const [d, n] of fixed) {
    h.set(d, n);
    if (weekdayOf(d) === 0) h.set(addDays(d, 1), `${n} (observed)`);
  }
  h.set(nthWeekday(year, 2, 1, 3), "Family Day");
  h.set(addDays(easter(year), -2), "Good Friday");
  // Victoria Day: the Monday before May 25.
  let v = `${year}-05-24`;
  while (weekdayOf(v) !== 1) v = addDays(v, -1);
  h.set(v, "Victoria Day");
  h.set(nthWeekday(year, 8, 1, 1), "BC Day");
  h.set(nthWeekday(year, 9, 1, 1), "Labour Day");
  h.set(nthWeekday(year, 10, 1, 2), "Thanksgiving");
  holidayCache.set(year, h);
  return h;
}

export function holidayName(date: string): string | null {
  return bcStatHolidays(Number(date.slice(0, 4))).get(date) ?? null;
}

const offOn = (timeOff: TimeOff[], date: string) => timeOff.filter((t) => t.start_date <= date && date <= t.end_date);

/**
 * Crews as they actually work on a date: none on stat holidays or company days off; people on time off are
 * removed (a 2-person crew with one person off works as a solo crew); crews with nobody left are dropped.
 */
export function crewsOn(crews: Crew[], date: string, timeOff: TimeOff[] = []): Crew[] {
  if (holidayName(date)) return [];
  const off = offOn(timeOff, date);
  if (off.some((t) => t.jobberUserId === null)) return [];
  const wd = weekdayOf(date);
  return crews
    .filter((c) => c.work_days.includes(wd))
    .map((c) => ({ ...c, members: c.members.filter((m) => !off.some((t) => t.jobberUserId === m.jobberUserId)) }))
    .filter((c) => c.members.length > 0);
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
    // A job bigger than the day just fills the rest of it.
    blocks.push({ s: at, e: Math.min(at + need, Math.max(dayEnd, at + 60 * MIN)), city: v.city, estimated: true });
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
  timeOff?: TimeOff[];
  days?: number;
  count?: number;
  /** Look this many days ahead for days a crew is already working nearby (default 21). */
  clusterDays?: number;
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

  const clusterDays = input.clusterDays ?? 21;
  const perDay: (Slot & { t: number })[] = [];
  let openDaysFound = 0;
  for (let i = 0; i < days; i++) {
    // Enough: every clustered day in the window is known and we have open days to fall back on.
    if (i >= clusterDays && openDaysFound + perDay.filter((x) => x.nearbyJobs > 0).length >= count) break;
    const date = addDays(fromDate, i);
    const working = crewsOn(crews, date, input.timeOff);
    if (!working.length) continue;
    const assigned = assignToCrews(byDate.get(date) ?? [], working);

    let best: (Slot & { t: number }) | null = null;
    for (const crew of working) {
      const list = assigned.get(crew.id) ?? [];
      const located = list.filter((v) => v.lat != null && v.lng != null);
      const dists = located.map((v) => km(lat, lng, v.lat!, v.lng!));
      if (dists.some((d) => d > MAX_KM)) continue;
      const booked = list.reduce((s, v) => s + v.value, 0);
      if (booked + value > crew.members.length * DOLLARS_PER_PERSON_DAY) continue;

      const need = jobMinutes(value, crew) * MIN;
      const blocks = busyBlocks(crew, date, list).map((b) => ({ s: Date.parse(b.start), e: Date.parse(b.end) }));
      const at = firstFit(blocks, zoned(date, crew.day_start).getTime(), zoned(date, crew.day_end).getTime(), need);
      if (at == null) continue;

      const nearestIdx = dists.length ? dists.indexOf(Math.min(...dists)) : -1;
      const slot = {
        date,
        start: new Date(at).toISOString(),
        end: new Date(at + need).toISOString(),
        crewId: crew.id,
        crewName: crew.name,
        nearbyJobs: list.length,
        nearbyCity: nearestIdx >= 0 ? located[nearestIdx].city : null,
        nearestKm: nearestIdx >= 0 ? Math.round(dists[nearestIdx] * 10) / 10 : null,
        t: at,
      };
      // Within a day: prefer the crew already working closest, then the earliest time.
      const better =
        !best ||
        (slot.nearbyJobs > 0 && best.nearbyJobs === 0) ||
        (slot.nearbyJobs > 0 && best.nearbyJobs > 0 && slot.nearestKm! < best.nearestKm!) ||
        ((slot.nearbyJobs > 0) === (best.nearbyJobs > 0) && slot.nearestKm === best.nearestKm && slot.t < best.t);
      if (better) best = slot;
    }
    if (best) {
      perDay.push(best);
      if (best.nearbyJobs === 0) openDaysFound++;
    }
  }
  // Days a crew is already working near this customer come first (soonest first), then the earliest open days.
  const clustered = perDay.filter((x) => x.nearbyJobs > 0 && x.date <= addDays(fromDate, clusterDays - 1));
  const open = perDay.filter((x) => !clustered.includes(x));
  for (const x of [...clustered, ...open].slice(0, count)) {
    const { t: _t, ...slot } = x;
    out.push(slot);
  }
  return out;
}

/**
 * Booked crew-days that still have room, for reps to fill: the crew is working in an area that day, has
 * dollars left and at least an hour free. Nearest to the rep first (when known), then soonest.
 */
export function openSlots(input: {
  crews: Crew[];
  visits: Visit[];
  timeOff?: TimeOff[];
  fromDate: string;
  days?: number;
  lat?: number | null;
  lng?: number | null;
  minDollars?: number;
}): OpenSlot[] {
  const { crews, visits, fromDate } = input;
  const days = input.days ?? 14;
  const minDollars = input.minDollars ?? 175;
  const out: OpenSlot[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(fromDate, i);
    const working = crewsOn(crews, date, input.timeOff);
    if (!working.length) continue;
    const assigned = assignToCrews(visits.filter((v) => localDate(v.start) === date), working);
    for (const crew of working) {
      const list = assigned.get(crew.id) ?? [];
      const located = list.filter((v) => v.lat != null && v.lng != null);
      if (!located.length) continue;
      const room = crew.members.length * DOLLARS_PER_PERSON_DAY - list.reduce((s, v) => s + v.value, 0);
      if (room < minDollars) continue;
      // Longest free stretch in the crew's day.
      const dayStart = zoned(date, crew.day_start).getTime();
      const dayEnd = zoned(date, crew.day_end).getTime();
      const blocks = busyBlocks(crew, date, list)
        .map((b) => ({ s: Date.parse(b.start), e: Date.parse(b.end) }))
        .sort((a, b) => a.s - b.s);
      let cursor = dayStart;
      let gap = { s: 0, e: 0 };
      for (const b of [...blocks, { s: dayEnd + BUFFER_MIN * MIN, e: dayEnd }]) {
        const s0 = cursor === dayStart ? cursor : cursor;
        const e0 = Math.min(b.s - BUFFER_MIN * MIN, dayEnd);
        if (e0 - s0 > gap.e - gap.s) gap = { s: s0, e: e0 };
        cursor = Math.max(cursor, b.e + BUFFER_MIN * MIN);
      }
      const step = STEP_MIN * MIN;
      gap.s = dayStart + Math.ceil((gap.s - dayStart) / step) * step;
      if (gap.e - gap.s < 60 * MIN) continue;
      // Area = centre of that day's jobs; city = the most common one.
      const cLat = located.reduce((s, v) => s + v.lat!, 0) / located.length;
      const cLng = located.reduce((s, v) => s + v.lng!, 0) / located.length;
      const counts = new Map<string, number>();
      located.forEach((v) => v.city && counts.set(v.city, (counts.get(v.city) ?? 0) + 1));
      const city = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      out.push({
        date,
        crewId: crew.id,
        crewName: crew.name,
        city,
        lat: cLat,
        lng: cLng,
        jobs: list.length,
        roomDollars: Math.round(room),
        gapStart: new Date(gap.s).toISOString(),
        gapEnd: new Date(gap.e).toISOString(),
        km: input.lat != null && input.lng != null ? Math.round(km(input.lat, input.lng, cLat, cLng) * 10) / 10 : null,
      });
    }
  }
  return out.sort((a, b) => {
    // Within reach of the rep (25 km) first, nearest first; then everything else by date.
    const ra = a.km != null && a.km <= MAX_KM, rb = b.km != null && b.km <= MAX_KM;
    if (ra !== rb) return ra ? -1 : 1;
    if (ra && rb && a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (ra && rb) return a.km! - b.km!;
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
}

/** Schedule for display: per day, per crew, busy blocks with city only (no names or prices). */
export function scheduleView(crews: Crew[], visits: Visit[], fromDate: string, days: number, timeOff: TimeOff[] = []) {
  const out: {
    date: string;
    holiday: string | null;
    off: string[];
    crews: { crewId: string; crewName: string; people: string; blocks: Block[] }[];
  }[] = [];
  const names = new Map(crews.flatMap((c) => c.members.map((m) => [m.jobberUserId, m.name.split(" ")[0]] as const)));
  for (let i = 0; i < days; i++) {
    const date = addDays(fromDate, i);
    const dayVisits = visits.filter((v) => localDate(v.start) === date);
    const working = crewsOn(crews, date, timeOff);
    const off = offOn(timeOff, date).map((t) => (t.jobberUserId ? names.get(t.jobberUserId) ?? "Someone" : "Everyone"));
    const holiday = holidayName(date);
    if (!working.length && !dayVisits.length && !holiday && !off.length) continue;
    const assigned = assignToCrews(dayVisits, working);
    out.push({
      date,
      holiday,
      off: [...new Set(off)],
      crews: working.map((c) => ({
        crewId: c.id,
        crewName: c.name,
        people: c.members.map((m) => m.name.split(" ")[0]).join(" + "),
        blocks: busyBlocks(c, date, assigned.get(c.id) ?? []),
      })),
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


/** Re-checks one picked time against the latest schedule (distance, dollars, overlaps, holidays, time off). */
export function slotStillFits(input: {
  crews: Crew[];
  visits: Visit[];
  timeOff?: TimeOff[];
  crewId: string;
  start: string;
  end: string;
  lat: number;
  lng: number;
  value: number;
}): { ok: true } | { ok: false; reason: string } {
  const date = localDate(new Date(input.start));
  const holiday = holidayName(date);
  if (holiday) return { ok: false, reason: `${holiday} is a stat holiday.` };
  const working = crewsOn(input.crews, date, input.timeOff);
  const crew = working.find((c) => c.id === input.crewId);
  if (!crew) return { ok: false, reason: "That crew isn't working that day anymore." };
  const list = assignToCrews(input.visits.filter((v) => localDate(v.start) === date), working).get(crew.id) ?? [];
  if (list.some((v) => v.lat != null && v.lng != null && km(input.lat, input.lng, v.lat, v.lng) > MAX_KM))
    return { ok: false, reason: "The crew is now booked in another area that day." };
  if (list.reduce((s, v) => s + v.value, 0) + input.value > crew.members.length * DOLLARS_PER_PERSON_DAY)
    return { ok: false, reason: "The crew's day is now full." };
  const s0 = Date.parse(input.start) - BUFFER_MIN * MIN;
  const e0 = Date.parse(input.end) + BUFFER_MIN * MIN;
  if (Date.parse(input.end) > zoned(date, crew.day_end).getTime()) return { ok: false, reason: "That time now runs past the end of the crew's day." };
  const clash = busyBlocks(crew, date, list).some((b) => Date.parse(b.start) < e0 && Date.parse(b.end) > s0);
  return clash ? { ok: false, reason: "That time was just taken." } : { ok: true };
}
