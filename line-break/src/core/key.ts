/**
 * A level's key (AC-21): the level id, a dot, and 8 hexadecimal characters of a SHA-256 of the level's scoring data,
 * its edition and its own model's version. The histogram, progress and the database all hold answers under the key,
 * so a change to what an answer means (a word, a width, a number, the edition or that model's version) starts the level
 * afresh, and a change to the title, the source or another model's version does not.
 */
import { sha256Hex } from './sha256';

/** One version per model. Raising one changes the key of every level of that model, and of no other. */
export const MODEL_VERSIONS = { mono: 1, badness: 1, penalties: 1 } as const;
export type ModelName = keyof typeof MODEL_VERSIONS;

export interface ScoringData {
  readonly model: ModelName;
  readonly width: number;
  readonly words: readonly string[];
  /**
   * The model's other numbers, when it has any (World 2: each word's width, the glue's width, stretch and shrink, and
   * the tolerance). Left out for World 1, so its keys stay as they were.
   */
  readonly numbers?: readonly unknown[];
}

/** The text that is hashed: an array, so the order of fields cannot vary. */
export function scoringText(data: ScoringData, edition: number, versions: Record<ModelName, number> = MODEL_VERSIONS): string {
  const base: unknown[] = ['line-break-level', data.model, versions[data.model], edition, data.width, data.words];
  return JSON.stringify(data.numbers ? [...base, data.numbers] : base);
}

export function levelKey(id: string, data: ScoringData, edition: number, versions: Record<ModelName, number> = MODEL_VERSIONS): string {
  return `${id}.${sha256Hex(scoringText(data, edition, versions)).slice(0, 8)}`;
}

/** The form of section 5: `w1-01.0a1b2c3d` (worlds 1 to 3, levels 01 to 99) or `w4-set.0a1b2c3d`. */
export const LEVEL_KEY_PATTERN = /^(?:w[123]-(?:0[1-9]|[1-9][0-9])|w4-set)\.[0-9a-f]{8}$/;

/** The level id of a key (the part before the dot). */
export const idOfKey = (key: string): string => key.slice(0, key.indexOf('.'));
