import type { DayCell, ExpandResult, Firing, Schedule, WallTime } from './types.js';
import { wallToHhMm, wallToIsoDate, weekdayOf } from './types.js';
import {
  buildOffsetTable,
  gapEndUtcMs,
  naiveUtcMsToWall,
  offsetAt,
  utcMsToWall,
  wallToNaiveUtcMs,
  wallToUtcMs,
  type OffsetTable,
} from './tz.js';
import { matchesDay } from './cron.js';
import { expandRRule } from './rrule.js';

/** Enumerate a schedule's firings and aggregate them for the heatmap. */

export const FIRING_CAP = 600_000; // above a year of every-minute firings
export const TIMES_PER_DAY_CAP = 24;
export const NEXT_LIST_CAP = 25;

const MS_PER_DAY = 24 * 3600 * 1000;

export interface ExpandOptions {
  scheduleZone: string;
  displayZone: string;
  /** Any positive day count works; the UI offers 30, 90, and 365. */
  horizonDays: number;
  /** Enumeration starts at this instant (defaults to now). */
  startMs?: number;
  /**
   * What happens to a firing whose wall time a spring-forward change skips:
   * 'skip' (the default) drops it, as system cron does; 'advance' moves it to
   * the end of the gap, as GitHub Actions does for a schedule with a
   * `timezone` ("a 2:30 AM schedule advances to 3:00 AM"). An advanced
   * firing that lands on another firing's instant counts once.
   */
  dstGap?: 'skip' | 'advance';
}

interface Enumerated {
  utcMs: number[];
  scheduleWalls: WallTime[];
  skippedInDstGap: number;
  movedInDstGap: number;
  truncated: boolean;
}

/**
 * Collects firings. A firing in a DST gap is skipped or, with 'advance',
 * moved to the gap's end; firings that land on the same gap-end instant
 * (a moved one and the one scheduled there) count once.
 */
class Collector {
  readonly utcMs: number[] = [];
  readonly scheduleWalls: WallTime[] = [];
  skipped = 0;
  moved = 0;
  truncated = false;
  /** Spring-forward instants (advance mode only), and those already used. */
  private readonly gapEnds = new Set<number>();
  private readonly usedGapEnds = new Set<number>();

  constructor(
    private readonly table: OffsetTable,
    private readonly startMs: number,
    private readonly endMs: number,
    private readonly dstGap: 'skip' | 'advance',
  ) {
    if (dstGap === 'advance') {
      for (let i = 1; i < table.startMs.length; i++) {
        if (table.offsetMin[i] > table.offsetMin[i - 1]) this.gapEnds.add(table.startMs[i]);
      }
    }
  }

  /** Returns false once the firing cap is reached. */
  add(scheduled: WallTime): boolean {
    let wall = scheduled;
    let ms = wallToUtcMs(this.table, wall);
    if (ms === null) {
      const end = this.dstGap === 'advance' ? gapEndUtcMs(this.table, wall) : null;
      if (end === null) {
        this.skipped++; // the DST spring-forward gap: system cron skips these too
        return true;
      }
      ms = end;
      wall = utcMsToWall(this.table, end); // the wall time it really runs at
      if (ms >= this.startMs && ms < this.endMs) this.moved++;
    }
    if (ms < this.startMs || ms >= this.endMs) return true;
    if (this.gapEnds.has(ms)) {
      if (this.usedGapEnds.has(ms)) return true; // merged into the run at the gap's end
      this.usedGapEnds.add(ms);
    }
    if (this.utcMs.length >= FIRING_CAP) {
      this.truncated = true;
      return false;
    }
    this.utcMs.push(ms);
    this.scheduleWalls.push(wall);
    return true;
  }

  result(): Enumerated {
    return {
      utcMs: this.utcMs,
      scheduleWalls: this.scheduleWalls,
      skippedInDstGap: this.skipped,
      movedInDstGap: this.moved,
      truncated: this.truncated,
    };
  }
}

function enumerateCron(
  schedule: Schedule & { kind: 'cron' },
  table: OffsetTable,
  startMs: number,
  horizonDays: number,
  dstGap: 'skip' | 'advance',
): Enumerated {
  const endMs = startMs + horizonDays * MS_PER_DAY;
  const out = new Collector(table, startMs, endMs, dstGap);
  const startWall = utcMsToWall(table, startMs);
  const firstDayMs = wallToNaiveUtcMs({ ...startWall, hour: 0, minute: 0 });
  // Iterate wall-clock days in the schedule zone; extra trailing days cover
  // the case where the zone runs behind the horizon-end instant.
  outer: for (let dayIndex = 0; dayIndex <= horizonDays + 1; dayIndex++) {
    const dayWall = naiveUtcMsToWall(firstDayMs + dayIndex * MS_PER_DAY);
    if (!matchesDay(schedule, dayWall.year, dayWall.month, dayWall.day)) continue;
    for (const hour of schedule.hour.values) {
      for (const minute of schedule.minute.values) {
        if (!out.add({ ...dayWall, hour, minute })) break outer;
      }
    }
  }
  return out.result();
}

function enumerateRRule(
  schedule: Schedule & { kind: 'rrule' },
  table: OffsetTable,
  startMs: number,
  horizonDays: number,
  dstGap: 'skip' | 'advance',
): Enumerated {
  const startWall = utcMsToWall(table, startMs);
  const walls = expandRRule(schedule, startWall, horizonDays + 2);
  const out = new Collector(table, startMs, startMs + horizonDays * MS_PER_DAY, dstGap);
  for (const wall of walls) {
    if (!out.add(wall)) break;
  }
  return out.result();
}

/** Expand a schedule over the horizon and aggregate per display-zone day. */
export function expandSchedule(schedule: Schedule, opts: ExpandOptions): ExpandResult {
  const startMs = Math.floor((opts.startMs ?? Date.now()) / 60000) * 60000;
  const endMs = startMs + opts.horizonDays * MS_PER_DAY;
  const pad = 2 * MS_PER_DAY;
  const scheduleTable = buildOffsetTable(opts.scheduleZone, startMs - pad, endMs + pad);
  const displayTable =
    opts.displayZone === opts.scheduleZone
      ? scheduleTable
      : buildOffsetTable(opts.displayZone, startMs - pad, endMs + pad);

  const enumerated =
    schedule.kind === 'cron'
      ? enumerateCron(schedule, scheduleTable, startMs, opts.horizonDays, opts.dstGap ?? 'skip')
      : enumerateRRule(schedule, scheduleTable, startMs, opts.horizonDays, opts.dstGap ?? 'skip');

  // Pre-fill a cell for every display-zone calendar day in the horizon so
  // the heatmap shows zero-firing days too.
  const cells = new Map<string, DayCell>();
  const order: string[] = [];
  const firstDisplayWall = utcMsToWall(displayTable, startMs);
  const firstDisplayDayMs = wallToNaiveUtcMs({ ...firstDisplayWall, hour: 0, minute: 0 });
  const lastDisplayWall = utcMsToWall(displayTable, endMs - 60000);
  const lastDisplayDayMs = wallToNaiveUtcMs({ ...lastDisplayWall, hour: 0, minute: 0 });
  for (let ms = firstDisplayDayMs; ms <= lastDisplayDayMs; ms += MS_PER_DAY) {
    const w = naiveUtcMsToWall(ms);
    const date = wallToIsoDate(w);
    cells.set(date, {
      date,
      weekday: weekdayOf(w.year, w.month, w.day),
      count: 0,
      times: [],
      more: 0,
    });
    order.push(date);
  }

  let total = 0;
  const next: Firing[] = [];
  for (let i = 0; i < enumerated.utcMs.length; i++) {
    const ms = enumerated.utcMs[i];
    const displayWall = naiveUtcMsToWall(ms + offsetAt(displayTable, ms) * 60000);
    const date = wallToIsoDate(displayWall);
    const cell = cells.get(date);
    if (cell) {
      cell.count++;
      if (cell.times.length < TIMES_PER_DAY_CAP) cell.times.push(wallToHhMm(displayWall));
      else cell.more++;
    }
    total++;
    if (next.length < NEXT_LIST_CAP) {
      next.push({ utcMs: ms, scheduleWall: enumerated.scheduleWalls[i], displayWall });
    }
  }

  const days = order.map((date) => cells.get(date) as DayCell);
  let daysWithFirings = 0;
  let maxPerDay = 0;
  for (const day of days) {
    if (day.count > 0) daysWithFirings++;
    if (day.count > maxPerDay) maxPerDay = day.count;
  }
  return {
    days,
    totalFirings: total,
    daysWithFirings,
    maxPerDay,
    next,
    truncated: enumerated.truncated,
    skippedInDstGap: enumerated.skippedInDstGap,
    movedInDstGap: enumerated.movedInDstGap,
  };
}
