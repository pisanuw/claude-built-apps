/**
 * How the setup page turns the puzzles an organiser picked into writes on `season_puzzles` (SPEC AC-21, AC-22; D-29).
 *
 * `planSeason` keeps a library row whose puzzle is still picked, gives a row whose puzzle was dropped to a newly picked
 * puzzle (its unclaimed inputs are removed by `reset_pool` first, AC-22), removes the rows left over and adds rows for
 * the puzzles left over; every picked puzzle's position is its place in the list, from 1.
 *
 * `planMoves` orders the position changes so that no update meets the unique `(season_id, position)` key: each request
 * of the Data API is its own statement, so a row can move only to a free position, and a cycle (a swap) goes through a
 * free position first.
 */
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
  const spare = rows.filter((r) => !kept.includes(r));
  const keptKeys = new Set(kept.map((r) => r.puzzle_key));
  const fresh = keys.filter((k) => !keptKeys.has(k));
  const plan: SeasonPlan = { keep: kept.map((r) => ({ id: r.id, key: r.puzzle_key as string, position: at(r.puzzle_key as string) })), replace: [], remove: [], add: [] };
  fresh.forEach((key, i) => {
    const row = spare[i];
    if (row) plan.replace.push({ id: row.id, from: row.puzzle_key, key, position: at(key) });
    else plan.add.push({ key, position: at(key) });
  });
  plan.remove = spare.slice(fresh.length).map((r) => r.id);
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
 * Times for a save that changed only the puzzles picked (TR-tps-10; review R3.1-5, D-72): a kept puzzle that has
 * opened keeps its stored times, and every other puzzle of the list (kept and not opened, replaced or added) gets, in
 * position order, the next slot of the schedule that opens after now and after the latest kept puzzle that has opened.
 * So unticking an earlier puzzle never opens a later one at once, and a puzzle added to a season under way never gets
 * a slot that has passed. `slots` is the schedule from the first opening, long enough to place every puzzle (the
 * caller asks for the most a season can have). Returns each placed position's slot, or null when the schedule has too
 * few slots left (nothing is written then).
 */
export function placeAfterOpened<S extends { open_at: string }>(
  plan: SeasonPlan,
  stored: readonly { id: string; open_at: string }[],
  slots: readonly S[],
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
  const free = slots.filter((s) => Date.parse(s.open_at) > after);
  if (free.length < rest.length) return null;
  return new Map(rest.map((p, i) => [p, free[i]]));
}
