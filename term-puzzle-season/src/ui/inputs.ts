/**
 * Making the inputs a season's library puzzles still need (SPEC AC-22, S2-6): for each puzzle, up to the group's
 * `max_players` rows. Before each puzzle the row and its pool count are read again (review R1.2-2): a puzzle that is no
 * longer a library puzzle is skipped, and the generator is the one the row names now, not the one a page drew earlier.
 * The rows are numbered from the count just read (D-10).
 */
import { preparePool } from '../core/pool';
import type { Api } from '../lib/api';
import { isRefusal } from './parts';

export interface TopUpResult {
  /** Some puzzle still has fewer inputs than asked for (a failed insert, a refused count, a request that failed). */
  failed: boolean;
  /** The person changed: no batch was sent after it. */
  stopped: boolean;
}

export async function topUp(a: Api, ids: readonly string[], max: number, stillCurrent: () => boolean, random?: (x: Uint32Array) => Uint32Array): Promise<TopUpResult> {
  let failed = false;
  for (const id of ids) {
    if (!stillCurrent()) return { failed, stopped: true };
    try {
      const [row, s] = await Promise.all([a.puzzle(id), a.poolStatus(id)]);
      if (isRefusal(s)) {
        failed = true;
        continue;
      }
      if (!row || row.kind !== 'library') continue;
      if (s.total >= max) continue;
      const r = await preparePool(row, max - s.total, s.total, { insert: (rows) => a.insertPool(rows), random, stillCurrent });
      if (!r.ok && r.reason === 'stopped') return { failed, stopped: true };
      if (!r.ok) failed = true;
    } catch {
      failed = true;
    }
  }
  return { failed, stopped: false };
}
