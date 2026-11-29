import { SAMPLES } from '../../src/samples/index.ts';

/** The recorded examples a visitor opens (AC-27), in the order the page offers them. */
export const SAMPLE_NAMES: readonly string[] = SAMPLES.map((s) => s.name);

/** The fixtures with a recorded capture and a golden transcript: AC-29 to AC-32's, the samples, and basic (AC-13's file). */
export const RECORDED = ['roles', 'table-3x2', 'lang-span', 'multi-page', 'good-table', 'rtl-reversed', 'no-alt', 'basic'] as const;

/** AC-32's five fixtures, each captured twice with a mount restart between. */
export const TWICE = ['roles', 'table-3x2', 'lang-span', 'multi-page', 'good-table'] as const;
