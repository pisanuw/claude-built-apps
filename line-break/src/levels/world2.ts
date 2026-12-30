/**
 * World 2's levels, as scripts/compile-levels.mjs wrote them (AC-39): each paragraph's boxes and glue with integer
 * widths in IBM Plex Serif's font units, measured from the font file the page draws with. Edit the sources in
 * scripts/levels/world2.json and run the compiler; never this data.
 */
import compiled from './compiled/world2.json' with { type: 'json' };
import type { BadnessLevel, Glue } from '../core/badness';
import type { LevelSource } from './types';

interface Item {
  readonly type: string;
  readonly width: number;
  readonly text?: string;
  readonly stretch?: number;
  readonly shrink?: number;
}

export interface CompiledLevel {
  readonly id: string;
  readonly title: string;
  readonly edition: number;
  readonly width: number;
  readonly tolerance: number;
  readonly text: string;
  readonly source: LevelSource;
  readonly items: readonly Item[];
}

export interface CompiledWorld {
  readonly font: { readonly file: string; readonly sha256: string; readonly family: string; readonly unitsPerEm: number };
  readonly glue: Glue;
  readonly levels: readonly CompiledLevel[];
}

export const WORLD2_DATA = compiled as CompiledWorld;

/** The scoring data of one compiled level: its boxes become words and widths; every glue item is the world's glue. */
export function badnessLevelOf(level: CompiledLevel, world: CompiledWorld = WORLD2_DATA): BadnessLevel {
  const boxes = level.items.filter((i) => i.type === 'box');
  return {
    model: 'badness',
    width: level.width,
    words: boxes.map((b) => b.text ?? ''),
    widths: boxes.map((b) => b.width),
    glue: world.glue,
    tolerance: level.tolerance,
    unitsPerEm: world.font.unitsPerEm,
  };
}
