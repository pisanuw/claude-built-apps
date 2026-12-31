/**
 * The library registry (SPEC section 4, "The library"; AC-28, AC-41). Milestone 1 has `p01`; `p02` and `p03` came
 * with milestone 2 and `p04` to `p06` with milestone 4. Every registered puzzle runs the same library suite
 * (test/engine.test.ts).
 */
import { p01 } from './p01';
import { p02 } from './p02';
import { p03 } from './p03';
import { p04 } from './p04';
import { p05 } from './p05';
import { p06 } from './p06';
import type { LibraryPuzzle } from './types';

export type { Generated, LibraryPuzzle } from './types';

export const LIBRARY: readonly LibraryPuzzle[] = [p01, p02, p03, p04, p05, p06];

export function puzzleByKey(key: string | null | undefined): LibraryPuzzle | null {
  return LIBRARY.find((p) => p.id === key) ?? null;
}
