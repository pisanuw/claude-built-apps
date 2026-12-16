/**
 * preparePool (SPEC AC-7): in the organiser's page, draw `count` seeds from crypto.getRandomValues (1 to
 * 2,147,483,647, distinct, at most 200 a call), a random 16-byte salt for each and the stage hashes of section 4 from
 * the engine's generate(seed), and insert them into `pool` through the Data API in batches of `limits.poolBatch` (50;
 * AC-7 allows up to 100; D-10). The page never shows a seed, a salt or a hash. Rows are numbered from `firstIdx`,
 * which is the pool's current total, read again before every call: every batch is one insert, so the rows already
 * there are 0 to total - 1 (D-10, review R1.1-2).
 *
 * `stillCurrent` is asked before each batch: a sign-out or a change of person stops the work, and no later batch is
 * sent under the next person's token (S2-5).
 */
import limits from './limits.json' with { type: 'json' };
import { answerHash, newSalt } from './answers';
import { puzzleByKey } from '../engine';

export interface PoolRow {
  season_puzzle_id: string;
  idx: number;
  seed: number;
  salt: string;
  hash1: string;
  hash2: string | null;
}

export interface PrepareTarget {
  id: string;
  puzzle_key: string | null;
  stages: number;
}

export interface PrepareDeps {
  insert(rows: PoolRow[]): Promise<void>;
  random?: (a: Uint32Array) => Uint32Array;
  stillCurrent?: () => boolean;
}

export type PrepareResult = { ok: true; inserted: number } | { ok: false; inserted: number; reason: 'stopped' | 'failed'; error?: unknown };

export function drawSeeds(count: number, random: (a: Uint32Array) => Uint32Array = (a) => crypto.getRandomValues(a)): number[] {
  const seen = new Set<number>();
  while (seen.size < count) {
    for (const v of random(new Uint32Array(count - seen.size))) {
      const seed = v & 0x7fffffff;
      if (seed >= 1 && seen.size < count) seen.add(seed);
    }
  }
  return [...seen];
}

/** The highest index the table accepts, plus one (0001's `pool_idx_check`: 0 to 9999). */
export const POOL_IDX_END = 10000;

/**
 * Makes up to `count` rows numbered from `firstIdx`. `stored` is how many rows the puzzle holds now (by default
 * `firstIdx`, for a caller that numbers from the count): the 500 a puzzle may have is counted on it, not on the index,
 * since a reset between batches leaves gaps in the numbering (review R3.1-7).
 */
export async function preparePool(target: PrepareTarget, count: number, firstIdx: number, deps: PrepareDeps, stored: number = firstIdx): Promise<PrepareResult> {
  const puzzle = puzzleByKey(target.puzzle_key);
  if (!puzzle) throw new Error(`preparePool: no library puzzle ${String(target.puzzle_key)}`);
  const n = Math.max(0, Math.min(count, limits.poolPerCallMax, limits.poolPerPuzzleMax - stored, POOL_IDX_END - firstIdx));
  const random = deps.random ?? ((a: Uint32Array) => crypto.getRandomValues(a));
  const current = deps.stillCurrent ?? (() => true);
  const seeds = drawSeeds(n, random);
  const bytes = (a: Uint8Array) => {
    const words = random(new Uint32Array(a.length));
    for (let i = 0; i < a.length; i++) a[i] = words[i] & 0xff;
    return a;
  };
  let inserted = 0;
  for (let start = 0; start < seeds.length; start += limits.poolBatch) {
    if (!current()) return { ok: false, inserted, reason: 'stopped' };
    const batch: PoolRow[] = [];
    for (const [i, seed] of seeds.slice(start, start + limits.poolBatch).entries()) {
      const g = puzzle.generate(seed);
      const salt = newSalt(bytes);
      batch.push({
        season_puzzle_id: target.id,
        idx: firstIdx + start + i,
        seed,
        salt,
        hash1: await answerHash(salt, 1, g.answers[0]),
        hash2: target.stages >= 2 ? await answerHash(salt, 2, g.answers[1]) : null,
      });
    }
    if (!current()) return { ok: false, inserted, reason: 'stopped' };
    try {
      await deps.insert(batch);
    } catch (error) {
      return { ok: false, inserted, reason: 'failed', error };
    }
    inserted += batch.length;
  }
  return { ok: true, inserted };
}
