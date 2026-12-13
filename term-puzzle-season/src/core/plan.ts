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
