/**
 * buildSchedule (SPEC AC-20, section 4 "Schedule"): puzzle k opens on day k (daily) or week k (weekly) at the local
 * wall time of the first opening in the group's zone, converted to UTC; it closes `windowHours` later as an absolute
 * duration. A local time that does not exist (clocks go forward) moves forward by the length of the gap, as
 * Temporal's `disambiguation: 'compatible'` does; a local time that happens twice (clocks go back) takes the earlier
 * instant. The function takes no clock. Zone offsets come from Intl, which every browser ships (no Temporal yet).
 */
import limits from './limits.json' with { type: 'json' };

export type Cadence = 'daily' | 'weekly';

export interface ScheduleInput {
  tz: string;
  /** The first opening as a local date and time in `tz`, `YYYY-MM-DDTHH:MM` (the value of a datetime-local field). */
  firstOpen: string;
  cadence: Cadence;
  count: number;
  /** Default 24 for daily, 168 for weekly. */
  windowHours?: number;
}

export interface Slot {
  open_at: string;
  close_at: string;
}

export type ScheduleError = 'bad_zone' | 'bad_first_open' | 'bad_cadence' | 'bad_count' | 'bad_window';
export type ScheduleResult = { ok: true; slots: Slot[] } | { ok: false; error: ScheduleError };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface Wall {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formatters.set(tz, f);
  }
  return f;
}

/** Whether Intl knows the zone (an unknown one throws a RangeError there). */
export function validZone(tz: string): boolean {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > limits.zoneMax) return false;
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

/** The local wall time of an instant in `tz`. */
export function wallAt(tz: string, ms: number): Wall & { second: number } {
  const parts = Object.fromEntries(formatter(tz).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour) % 24, minute: Number(parts.minute), second: Number(parts.second) };
}

/** The zone's offset from UTC at an instant, in milliseconds (UTC-8 is -28,800,000). */
export function offsetAt(tz: string, ms: number): number {
  const w = wallAt(tz, ms);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * The UTC instant of a local wall time in `tz`, with Temporal's 'compatible' rule: of two instants the earlier, and in
 * a gap the offset in force before it, which lands the length of the gap later on the wall clock.
 */
export function wallToUtc(tz: string, w: Wall): number {
  const guess = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  const before = offsetAt(tz, guess - DAY);
  const after = offsetAt(tz, guess + DAY);
  const matches = (o: number) => {
    const t = guess - o;
    const x = wallAt(tz, t);
    return x.year === w.year && x.month === w.month && x.day === w.day && x.hour === w.hour && x.minute === w.minute;
  };
  const found = [...new Set([before, after])].filter(matches).map((o) => guess - o);
  if (found.length > 0) return Math.min(...found);
  return guess - before;
}

/** Parses `YYYY-MM-DDTHH:MM` (seconds allowed and ignored) into a wall time, or null. */
export function parseWall(text: string): Wall | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(typeof text === 'string' ? text : '');
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  return { year, month, day, hour, minute };
}

/** The wall time as `YYYY-MM-DDTHH:MM`, for a datetime-local field. */
export function wallText(w: Wall): string {
  const p = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${p(w.year, 4)}-${p(w.month)}-${p(w.day)}T${p(w.hour)}:${p(w.minute)}`;
}

/** An instant as the local `YYYY-MM-DDTHH:MM` of `tz`. */
export function localText(tz: string, iso: string | number): string {
  return wallText(wallAt(tz, typeof iso === 'number' ? iso : Date.parse(iso)));
}

/** A local `YYYY-MM-DDTHH:MM` of `tz` as an ISO instant, or null when the text is not a date and time. */
export function localToIso(tz: string, text: string): string | null {
  const w = parseWall(text);
  return w && validZone(tz) ? new Date(wallToUtc(tz, w)).toISOString() : null;
}

/** "UTC-8", "UTC+5:30" or "UTC+0": the zone's offset at an instant. */
export function offsetLabel(tz: string, ms: number): string {
  const o = Math.round(offsetAt(tz, ms) / 60_000);
  const sign = o < 0 ? '-' : '+';
  const h = Math.floor(Math.abs(o) / 60);
  const m = Math.abs(o) % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

export function buildSchedule(input: ScheduleInput): ScheduleResult {
  const { tz, firstOpen, cadence, count } = input;
  if (!validZone(tz)) return { ok: false, error: 'bad_zone' };
  if (cadence !== 'daily' && cadence !== 'weekly') return { ok: false, error: 'bad_cadence' };
  if (!Number.isInteger(count) || count < 1 || count > limits.puzzlesPerSeasonMax) return { ok: false, error: 'bad_count' };
  const windowHours = input.windowHours ?? (cadence === 'daily' ? 24 : 168);
  if (!Number.isInteger(windowHours) || windowHours < limits.windowHoursMin || windowHours > limits.windowHoursMax) return { ok: false, error: 'bad_window' };
  const first = parseWall(firstOpen);
  if (!first) return { ok: false, error: 'bad_first_open' };
  const step = cadence === 'daily' ? 1 : 7;
  const slots: Slot[] = [];
  for (let k = 0; k < count; k++) {
    // The civil date k days or weeks on, at the same wall time (Date.UTC rolls the month and the year).
    const d = new Date(Date.UTC(first.year, first.month - 1, first.day + k * step));
    const open = wallToUtc(tz, { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: first.hour, minute: first.minute });
    slots.push({ open_at: new Date(open).toISOString(), close_at: new Date(open + windowHours * HOUR).toISOString() });
  }
  return { ok: true, slots };
}
