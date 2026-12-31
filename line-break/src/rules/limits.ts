/**
 * The rule language's limits (AC-61, AC-64, AC-66) and version (AC-67). The step limit is per paragraph; how it was
 * set is in build/DECISIONS.md (D-121's measurements), and test/rules-limits.test.ts checks it against the reference
 * rule's steps on every paragraph.
 */
import { LIMITS } from '../core/limits';

/** Raising it changes World 4's set key, so the histogram starts afresh for a language whose step counts differ. */
export const RULE_LANGUAGE_VERSION = 1;

/**
 * Steps one paragraph may take (AC-64): the steps run in 2 seconds in CI's Chromium, rounded down to 100,000, and never
 * above STEP_LIMIT_CEILING. CI measured 165.2 million steps a second for the slowest loop (calls of p.line) at 402a0499,
 * 330,300,000 in 2 seconds, so the ceiling holds (build/DECISIONS.md, D-121).
 */
export const STEP_LIMIT = 100_000_000;

/** AC-64: never above this, so that ten paragraphs stay within `record_answer`'s 1,000,000,000 steps. */
export const STEP_LIMIT_CEILING = 100_000_000;

/** Calls nested deeper than this stop the run (AC-61). */
export const MAX_CALL_DEPTH = 1000;

/** Elements in all the arrays of one paragraph's run (AC-61). */
export const MAX_ARRAY_ELEMENTS = 200_000;

/** Nesting deeper than this in the source is refused, so that a run cannot exhaust the browser's own stack. */
export const MAX_NESTING = 100;

/** The worker's backstop (AC-66): 5 times the 2 seconds the step limit stands for. */
export const BACKSTOP_MS = 10_000;

/**
 * How long the worker's script may take to load before the run is ended (R5.2-2, D-159): the first Run on a slow
 * mobile link fetches it, and "Stop" works meanwhile. The backstop starts when the worker says it is ready.
 */
export const LOAD_MS = 60_000;

/** A rule's length, as the `rules` table allows (0001: 20,000 characters). */
export const MAX_RULE_CHARACTERS = LIMITS.ruleCharacters;
