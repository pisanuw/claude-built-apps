import { SAMPLES } from '../../src/samples/index.ts';

/** The recorded examples a visitor opens (AC-27), in the order the page offers them. */
export const SAMPLE_NAMES: readonly string[] = SAMPLES.map((s) => s.name);

/** The fixtures with a recorded capture and a golden transcript: AC-29 to AC-32's, the samples, basic (AC-13's file), and milestone 4's. */
export const RECORDED = [
  'roles',
  'table-3x2',
  'lang-span',
  'multi-page',
  'good-table',
  'rtl-reversed',
  'no-alt',
  'basic',
  // Milestone 4: the known-good files and one file per fault class (AC-39 to AC-48).
  'good-rtl',
  'good-lists',
  'good-figures',
  'good-multilang',
  'order-swap',
  'untagged-text',
  'two-figures-no-alt',
  'lang-missing',
  'table-shape',
  'repeated-title',
  // Milestone 4's review fixes: a hidden running header that repeats the heading (AC-40, D-99).
  'header-bdc',
  'header-bmc',
  // Milestone 4's round-2 fixes: headings with no valid aria-level (R4.2-1, D-112).
  'heading-h',
  'heading-deep',
  // Milestone 5: the controls that generate quirks.json (AC-55; basic and roles, above, are the other two).
  'control-rowspan',
  'control-actualtext',
  'control-order',
] as const;

/** AC-32's five fixtures, each captured twice with a mount restart between. */
export const TWICE = ['roles', 'table-3x2', 'lang-span', 'multi-page', 'good-table'] as const;
