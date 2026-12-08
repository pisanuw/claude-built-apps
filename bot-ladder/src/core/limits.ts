/**
 * Limits outside `rulesSha256` (AC-89, CR-1): they decide how much fuel a call spends, never what a replay holds,
 * since a replay holds commands and is never re-run through a bot. `src/core/limits.json`:
 * - `runOnUnits`: a call that ran this many units past its tick's fuel forfeits at once (R1.F1-1, D-50);
 * - `ladder`: the hub's round cap (AC-50: a round of more matches plays a subset of the pairs) and the cross-ladder
 *   budget (AC-86: ladder matches in a UTC day across all ladders), set in milestone 4 from AC-59's sample (AC-1);
 * - `nativeFuel`: what a native built-in is charged, in steps of an empty loop (about 12 ns each in Node at full
 *   CPU, 5,000 to a unit of fuel), for the work the interpreter's interrupt counter does not see (D-49, D-53):
 *   characters produced or read, character comparisons of a search, characters of JSON, items listed, bytes
 *   allocated or copied, and elements of a typed array converted to another element type (D-61). Each was measured against the native time in one process (D-55).
 */
import limitsJson from './limits.json' with { type: 'json' };

export interface Limits {
  version: number;
  runOnUnits: number;
  ladder: {
    roundMatchCap: number;
    dailyMatchBudget: number;
  };
  nativeFuel: {
    charsPerStep: number;
    comparisonsPerStep: number;
    jsonCharsPerStep: number;
    stepsPerItem: number;
    bytesPerStep: number;
    conversionsPerStep: number;
    /**
     * Characters charged for each match a native replace removes or shortens (R3b.1-2, D-77): the output does not
     * show that work, about 16 to 18 ns a match natively.
     */
    charsPerRemovedMatch: number;
    /**
     * Characters charged for each "$" of a template at each match a native regex replace can make (R3b.2-1, D-84):
     * the engine reads each reference at every match, about 6 to 13 ns natively, even one that adds nothing.
     */
    charsPerDollarRef: number;
    /**
     * Characters charged for the groups object the engine builds at each match of a pattern with a named group, in a
     * native global match or replace (R3b.3-2, D-89): about 0.6 us a match natively, and charsPerNamedGroup more for
     * each named group (about 0.1 us).
     */
    charsPerGroupsObject: number;
    charsPerNamedGroup: number;
    /**
     * R3b.F1-1 (D-93): the engine builds the whole exec result at every match a native match, split or replace makes,
     * though a global match keeps only the matched text: charsPerCapture for each capture group's entry, and with the
     * d flag (hasIndices) charsPerIndices for the indices array and charsPerIndexPair for each [start, end] pair in it
     * (one for the match and one for each group), plus a groups object for indices.groups when a group is named.
     */
    charsPerCapture: number;
    charsPerIndices: number;
    charsPerIndexPair: number;
    /** Steps for what a RegExp compile builds beyond its text, each kind at the worst measured (D-66). */
    /**
     * stringPropertyPlace: the steps a place of an exec of a property of strings with v (RM3a.R3-1, D-70): the engine
     * tries the set's strings at each place it tries.
     */
    compile: { property: number; propertyCaseless: number; stringProperty: number; range: number; wideRange: number; stringsCaseless: number; stringPropertyPlace: number };
    /** Steps a character for normalize, localeCompare and the case maps by the text's class, and their marks put in order (D-66). */
    text: {
      normalizeAscii: Record<'nfc' | 'nfd' | 'nfkc' | 'nfkd', number>;
      normalizeLow: Record<'nfc' | 'nfd' | 'nfkc' | 'nfkd', number>;
      normalizeOther: Record<'nfc' | 'nfd' | 'nfkc' | 'nfkd', number>;
      marksOrderedPerStep: number;
      compareAscii: number;
      compareLow: number;
      compareOther: number;
      compareMarksPerStep: number;
      caseMapLow: number;
      caseMapOther: number;
    };
  };
}

export const LIMITS: Limits = limitsJson as Limits;
