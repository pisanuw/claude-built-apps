/**
 * World 4's ten paragraphs (AC-63), compiled as World 3 by scripts/compile-levels.mjs from scripts/levels/world4.json:
 * w4-01 to w4-06 use only the terms of a line on its own (the hyphen, the short last line), w4-07 to w4-10 also the
 * terms between neighbouring lines. They are not levels to set by hand and not in `LEVELS`: the rule sets them, and
 * the page loads this module only on `#/rules` (with the function, which scores a submission).
 *
 * The set key (AC-67) is AC-21's kind of key for the ten together: `w4-set.` and 8 hexadecimal characters of a SHA-256
 * of every paragraph's scoring data, the set's edition, the penalties model's version and the rule language's version,
 * so a change to any paragraph, the scoring or the language's step counting starts World 4's histogram afresh.
 */
import compiled from './compiled/world4.json' with { type: 'json' };
import { MODEL_VERSIONS } from '../core/key';
import { sha256Hex } from '../core/sha256';
import { greedy, optimum, score, TERM_ORDER, type PenaltyLevel } from '../core/penalties';
import { RULE_LANGUAGE_VERSION } from '../rules/limits';
import { hyphenPositions, penaltyLevelOf, type CompiledWorld3 } from './world3';
import type { LevelSource } from './types';

export const WORLD4_DATA = compiled as unknown as CompiledWorld3;

export interface RuleParagraphLevel {
  readonly id: string;
  /** 1 to 10. */
  readonly number: number;
  readonly title: string;
  readonly text: string;
  readonly source: LevelSource;
  readonly scoring: PenaltyLevel;
  /** The optimum's total and an answer that scores it, and section 3's greedy total. */
  readonly optimum: number;
  readonly optimalAnswer: readonly number[];
  readonly greedy: number;
}

/** Raising it starts World 4's histogram afresh without changing a paragraph (as a level's edition, AC-21). */
export const SET_EDITION = 1;

export const RULE_PARAGRAPHS: readonly RuleParagraphLevel[] = WORLD4_DATA.levels.map((d, i) => {
  const scoring = penaltyLevelOf(d, WORLD4_DATA);
  const best = optimum(scoring);
  const g = greedy(scoring);
  const gs = g ? score(scoring, g) : null;
  if (!best || !gs || !gs.ok) throw new Error(`${d.id} has no allowed setting or no allowed greedy setting`);
  return { id: d.id, number: i + 1, title: d.title, text: d.text, source: d.source, scoring, optimum: best.total, optimalAnswer: best.answer, greedy: gs.total };
});

/** The text that is hashed for the set key. */
export function setScoringText(paragraphs: readonly PenaltyLevel[], edition = SET_EDITION, penaltiesVersion: number = MODEL_VERSIONS.penalties, languageVersion = RULE_LANGUAGE_VERSION): string {
  return JSON.stringify([
    'line-break-set',
    'penalties',
    penaltiesVersion,
    'rules',
    languageVersion,
    edition,
    paragraphs.map((s) => [s.width, s.words, s.widths, hyphenPositions(s), s.hyphenWidth, [s.glue.width, s.glue.stretch, s.glue.shrink], s.tolerance, TERM_ORDER.map((t) => s.terms[t])]),
  ]);
}

export const setKeyOf = (paragraphs: readonly PenaltyLevel[], edition = SET_EDITION, penaltiesVersion: number = MODEL_VERSIONS.penalties, languageVersion = RULE_LANGUAGE_VERSION): string =>
  `w4-set.${sha256Hex(setScoringText(paragraphs, edition, penaltiesVersion, languageVersion)).slice(0, 8)}`;

export const SET_KEY = setKeyOf(RULE_PARAGRAPHS.map((p) => p.scoring));

/** The ten optima and greedy totals summed: the histogram's o and g (AC-67, binned as AC-16). */
export const SET_OPTIMUM = RULE_PARAGRAPHS.reduce((s, p) => s + p.optimum, 0);
export const SET_GREEDY = RULE_PARAGRAPHS.reduce((s, p) => s + p.greedy, 0);
