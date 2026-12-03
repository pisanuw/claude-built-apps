/**
 * Limits outside `rulesSha256` (AC-89, CR-1): they decide how much fuel a call spends, never what a replay holds,
 * since a replay holds commands and is never re-run through a bot. `src/core/limits.json`:
 * - `runOnUnits`: a call that ran this many units past its tick's fuel forfeits at once (R1.F1-1, D-50);
 * - `nativeFuel`: what a native built-in is charged, in steps of an empty loop (about 31 ns each here, 5,000 to a
 *   unit of fuel), for the work the interpreter's interrupt counter does not see (D-49): characters produced or
 *   read, character comparisons of a search, characters of JSON, and items listed.
 */
import limitsJson from './limits.json' with { type: 'json' };

export interface Limits {
  version: number;
  runOnUnits: number;
  nativeFuel: { charsPerStep: number; comparisonsPerStep: number; jsonCharsPerStep: number; stepsPerItem: number; bytesPerStep: number };
}

export const LIMITS: Limits = limitsJson as Limits;
