/**
 * World 3's levels, as scripts/compile-levels.mjs wrote them (AC-55): each paragraph's parts (a word split at its
 * hyphenation points, found with TeX's US English patterns), glue and hyphenation penalties, with integer widths in
 * IBM Plex Serif's font units, and the level's numbers for the five penalty terms. Edit the sources in
 * scripts/levels/world3.json and run the compiler; never this data.
 */
import compiled from './compiled/world3.json' with { type: 'json' };
import type { Glue } from '../core/badness';
import type { PenaltyLevel, PenaltyTerms } from '../core/penalties';
import type { LevelSource } from './types';

interface Item {
  readonly type: string;
  readonly width: number;
  readonly text?: string;
  readonly flagged?: boolean;
}

export interface CompiledLevel3 {
  readonly id: string;
  readonly title: string;
  readonly edition: number;
  readonly width: number;
  readonly tolerance: number;
  readonly terms: PenaltyTerms;
  readonly text: string;
  readonly source: LevelSource;
  readonly items: readonly Item[];
}

export interface CompiledWorld3 {
  readonly font: { readonly file: string; readonly sha256: string; readonly family: string; readonly unitsPerEm: number };
  readonly patterns: { readonly file: string; readonly sha256: string };
  readonly glue: Glue;
  readonly hyphen: { readonly text: string; readonly width: number };
  readonly levels: readonly CompiledLevel3[];
}

export const WORLD3_DATA = compiled as CompiledWorld3;

/**
 * The scoring data of one compiled level: its boxes become parts and widths, and each item between two boxes tells
 * what the break position there is: glue, a space; a flagged penalty, a hyphenation point.
 */
export function penaltyLevelOf(level: CompiledLevel3, world: CompiledWorld3 = WORLD3_DATA): PenaltyLevel {
  const words: string[] = [];
  const widths: number[] = [];
  const hyphenAt: boolean[] = [false];
  let between: Item | null = null;
  for (const item of level.items) {
    if (item.type === 'box') {
      if (words.length) hyphenAt.push(between?.type === 'penalty' && between.flagged === true);
      words.push(item.text ?? '');
      widths.push(item.width);
    } else between = item;
  }
  hyphenAt.push(false);
  return {
    model: 'penalties',
    width: level.width,
    words,
    widths,
    hyphenAt,
    hyphenWidth: world.hyphen.width,
    glue: world.glue,
    tolerance: level.tolerance,
    terms: level.terms,
    unitsPerEm: world.font.unitsPerEm,
  };
}

/** The break positions that are hyphenation points, ascending (part of the level's key). */
export const hyphenPositions = (level: PenaltyLevel): number[] => level.hyphenAt.flatMap((h, k) => (h ? [k] : []));
