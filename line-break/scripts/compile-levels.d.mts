/** Types of scripts/compile-levels.mjs, for the tests that call it (test/world2.test.ts, test/world3.test.ts, test/world4.test.ts). */
export const SOURCES: string;
export const OUTPUT: string;
export const SOURCES3: string;
export const OUTPUT3: string;
export const SOURCES4: string;
export const OUTPUT4: string;
export const TERM_NAMES: string[];
export const LAST_PUBLISHED: number;
export const LAST_DIED: number;
export class CompileError extends Error {}
export interface SourceLevel {
  id?: unknown;
  title?: unknown;
  edition?: unknown;
  width?: unknown;
  tolerance?: unknown;
  text?: unknown;
  source?: unknown;
  terms?: unknown;
}
export interface Sources {
  font: { file: string; sha256: string };
  levels: SourceLevel[];
}
export function dateProblem(source: unknown): string | null;
export function compile(sources: Sources, fontBytes: Uint8Array): {
  font: { file: string; sha256: string; family: string; unitsPerEm: number };
  glue: { width: number; stretch: number; shrink: number };
  levels: { id: string; width: number; tolerance: number; text: string; items: { type: string; width: number; text?: string }[] }[];
};
export function serialise(data: unknown): string;
export function compileRepository(root?: string): string;
export interface Sources3 extends Sources {
  patterns: { file: string; sha256: string };
}
export interface CompiledItem {
  type: string;
  width: number;
  text?: string;
  stretch?: number;
  shrink?: number;
  penalty?: number;
  flagged?: boolean;
}
export function compileWorld3(sources: Sources3, fontBytes: Uint8Array, patternBytes: Uint8Array, world?: number): {
  font: { file: string; sha256: string; family: string; unitsPerEm: number };
  patterns: { file: string; sha256: string };
  glue: { width: number; stretch: number; shrink: number };
  hyphen: { text: string; width: number };
  levels: { id: string; width: number; tolerance: number; text: string; terms: Record<string, number>; items: CompiledItem[] }[];
};
export function compileRepository3(root?: string): string;
export function compileRepository4(root?: string): string;
