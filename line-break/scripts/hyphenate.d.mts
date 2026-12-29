/** Types of scripts/hyphenate.mjs, for the tests that call it (test/world3.test.ts). */
export const LEFT_MIN: number;
export const RIGHT_MIN: number;
export interface Patterns {
  patterns: Map<string, number[]>;
  exceptions: Map<string, number[]>;
  longest: number;
}
export function parsePatterns(text: string): Patterns;
export function pointsOf(dict: Patterns, letters: string): number[];
export function hyphenate(dict: Patterns, word: string): string[];
