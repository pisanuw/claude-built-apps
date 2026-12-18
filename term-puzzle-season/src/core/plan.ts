/**
 * How the setup page turns the puzzles an organiser picked into writes on `season_puzzles` (SPEC AC-21, AC-22; D-29).
 *
 * `planSeason` keeps a library row whose puzzle is still picked, gives a row whose puzzle was dropped to a newly picked
 * puzzle (its unclaimed inputs are removed by `reset_pool` first, AC-22), removes the rows left over and adds rows for
 * the puzzles left over; every picked puzzle's position is its place in the list, from 1. An organiser's own puzzle
 * (milestone 5) is in the list as `u-<its id>` (`tokenOf`): it is kept or removed, and its row is never given to a
 * library puzzle, because its inputs are text the library cannot use (D-93).
 *
 * `planMoves` orders the position changes so that no update meets the unique `(season_id, position)` key: each request
 * of the Data API is its own statement, so a row can move only to a free position, and a cycle (a swap) goes through a
 * free position first.
 */
import limits from './limits.json' with { type: 'json' };
import { buildSchedule, parseWall, wallText, type ScheduleInput, type Slot } from './schedule';

const DAY = 86_400_000;

/** The prefix of an organiser's own puzzle in the order: `u-` and the season puzzle's id (D-93). */
export const UPLOAD_PREFIX = 'u-';

/** A season puzzle's place in the order: its library key, or `u-<id>` for an organiser's own puzzle. */
export function tokenOf(row: { id: string; kind: string; puzzle_key: string | null }): string {
  return row.kind === 'upload' || row.puzzle_key === null ? `${UPLOAD_PREFIX}${row.id}` : row.puzzle_key;
}

export const isUploadToken = (key: string) => key.startsWith(UPLOAD_PREFIX);

export interface ExistingRow {
  id: string;
  position: number;
  puzzle_key: string | null;
}

export interface SeasonPlan {
  keep: { id: string; key: string; position: number }[];
  replace: { id: string; from: string | null; key: string; position: number }[];
  remove: string[];
  add: { key: string; position: number }[];
}

export function planSeason(existing: readonly ExistingRow[], keys: readonly string[]): SeasonPlan {
  const rows = [...existing].sort((a, b) => a.position - b.position);
  const at = (key: string) => keys.indexOf(key) + 1;
  const kept = rows.filter((r) => r.puzzle_key !== null && keys.includes(r.puzzle_key));
  // Only a library row is given to a newly picked library puzzle; an own puzzle left out of the list is removed.
  const spare = rows.filter((r) => !kept.includes(r) && r.puzzle_key !== null && !isUploadToken(r.puzzle_key));
  const dropped = rows.filter((r) => !kept.includes(r) && !spare.includes(r)).map((r) => r.id);
  const keptKeys = new Set(kept.map((r) => r.puzzle_key));
  // An own puzzle's token names a row that exists; one that does not is no puzzle to add.
  const fresh = keys.filter((k) => !keptKeys.has(k) && !isUploadToken(k));
  const plan: SeasonPlan = { keep: kept.map((r) => ({ id: r.id, key: r.puzzle_key as string, position: at(r.puzzle_key as string) })), replace: [], remove: [], add: [] };
  fresh.forEach((key, i) => {
    const row = spare[i];
    if (row) plan.replace.push({ id: row.id, from: row.puzzle_key, key, position: at(key) });
    else plan.add.push({ key, position: at(key) });
  });
  plan.remove = [...spare.slice(fresh.length).map((r) => r.id), ...dropped];
  return plan;
}

/** The position updates, in an order that never puts two rows at one position, through a free one for a cycle. */
export function planMoves(current: ReadonlyMap<string, number>, target: ReadonlyMap<string, number>, max = 30): [string, number][] {
  const where = new Map(current);
  const taken = new Map<number, string>();
  for (const [id, pos] of where) taken.set(pos, id);
  const pending = [...target].filter(([id, pos]) => where.get(id) !== pos).map(([id]) => id);
  const targets = new Set(target.values());
  const moves: [string, number][] = [];
  const move = (id: string, pos: number) => {
    taken.delete(where.get(id) as number);
    where.set(id, pos);
    taken.set(pos, id);
    moves.push([id, pos]);
  };
  while (pending.length > 0) {
    const i = pending.findIndex((id) => !taken.has(target.get(id) as number));
    if (i >= 0) {
      const [id] = pending.splice(i, 1);
      move(id, target.get(id) as number);
      continue;
    }
    // A cycle: park its first row at a position no row holds and no row is headed for.
    let free = 0;
    for (let p = max; p >= 1 && free === 0; p--) if (!taken.has(p) && !targets.has(p)) free = p;
    if (free === 0) throw new Error('planMoves: no free position for a cycle');
    move(pending[0], free);
  }
  return moves;
}

/**
 * Times for a save that changed only the puzzles picked (TR-tps-10; reviews R3.1-5 and R3.2-2, D-72 as amended): a kept
 * puzzle that has opened keeps its stored times, and every other puzzle of the list (kept and not opened, replaced or
 * added), in position order, gets the next slot of the schedule that opens after now and after the latest kept puzzle
 * that has opened. So unticking an earlier puzzle never opens a later one at once, and a puzzle added to a season under
 * way never gets a slot that has passed. `slotsAfter(after, count)` gives the schedule's next `count` slots that open
 * after `after` (`forwardSlots`), so a season begun long ago still has room. Returns each placed position's slot, or
 * null when fewer slots came back than puzzles to place (nothing is written then).
 */
export function placeAfterOpened<S extends { open_at: string }>(
  plan: SeasonPlan,
  stored: readonly { id: string; open_at: string }[],
  slotsAfter: (after: number, count: number) => readonly S[],
  now: number,
): Map<number, S> | null {
  const openedAt = (id: string) => {
    const t = Date.parse(stored.find((r) => r.id === id)?.open_at ?? '');
    return Number.isFinite(t) && t <= now ? t : null;
  };
  let after = now;
  const placed = new Set<number>();
  for (const r of plan.keep) {
    const t = openedAt(r.id);
    if (t !== null) {
      after = Math.max(after, t);
      placed.add(r.position);
    }
  }
  const rest = [...plan.keep.map((r) => r.position), ...plan.replace.map((r) => r.position), ...plan.add.map((r) => r.position)]
    .filter((p) => !placed.has(p))
    .sort((a, b) => a - b);
  const free = slotsAfter(after, rest.length).filter((s) => Date.parse(s.open_at) > after);
  if (free.length < rest.length) return null;
  return new Map(rest.map((p, i) => [p, free[i]]));
}

/**
 * The next `count` slots of a schedule that open after `after` (review R3.2-2): the schedule of `buildSchedule` from the
 * first opening, continued for as long as it takes, at the same wall time in the zone. It starts a step or so before
 * `after` (whole days or weeks counted from the first opening), so a season begun years ago costs no more than one begun
 * yesterday. An input `buildSchedule` refuses gives no slot.
 */
export function forwardSlots(input: Omit<ScheduleInput, 'count'>, after: number, count: number): Slot[] {
  const first = parseWall(input.firstOpen);
  const one = buildSchedule({ ...input, count: 1 });
  if (!first || !one.ok || count <= 0) return [];
  const stepDays = input.cadence === 'weekly' ? 7 : 1;
  const max = limits.puzzlesPerSeasonMax;
  let k = Math.max(0, Math.floor((after - Date.parse(one.slots[0].open_at)) / (stepDays * DAY)) - 1);
  const out: Slot[] = [];
  // Each round adds up to 30 slots; the start is at most two steps before `after`, so two rounds always suffice.
  for (let round = 0; round < 3 && out.length < count; round++, k += max) {
    const d = new Date(Date.UTC(first.year, first.month - 1, first.day + k * stepDays));
    const start = wallText({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: first.hour, minute: first.minute });
    const s = buildSchedule({ ...input, firstOpen: start, count: max });
    if (!s.ok) break;
    for (const slot of s.slots) if (out.length < count && Date.parse(slot.open_at) > after) out.push(slot);
  }
  return out;
}

/**
 * The order a save of only the picks writes (review R3.3-1): every kept puzzle that has opened first, in the order it
 * opened (then by its stored position), and the rest in the order the organiser set. `placeAfterOpened` gives the rest
 * slots after the latest opened puzzle, so position order is opening order again, and the board, which counts streaks
 * in position order (SPEC section 4), counts them in the order the days came. Hand-edited times (AC-21) can still differ.
 */
export function openedFirst(keys: readonly string[], stored: readonly { puzzle_key: string | null; position: number; open_at: string }[], now: number): string[] {
  const opened = new Map<string, { at: number; position: number }>();
  for (const r of stored) {
    const at = Date.parse(r.open_at);
    if (r.puzzle_key !== null && keys.includes(r.puzzle_key) && Number.isFinite(at) && at <= now) opened.set(r.puzzle_key, { at, position: r.position });
  }
  const first = [...opened.entries()].sort((x, y) => x[1].at - y[1].at || x[1].position - y[1].position).map(([k]) => k);
  return [...first, ...keys.filter((k) => !opened.has(k))];
}

/**
 * The times of an organiser's own puzzle added to a season (D-96): the next slot of the season's stored schedule that
 * opens after now and after every puzzle the season holds, so it goes at the end in time as it goes at the end in
 * position, and never at a time that has passed. Null when the schedule gives none.
 */
export function slotAfterAll(input: Omit<ScheduleInput, 'count'>, stored: readonly { open_at: string }[], now: number): Slot | null {
  let after = now;
  for (const r of stored) {
    const t = Date.parse(r.open_at);
    if (Number.isFinite(t)) after = Math.max(after, t);
  }
  return forwardSlots(input, after, 1)[0] ?? null;
}
