/** Types of scripts/compile-levels.mjs, for the tests that call it (test/world2.test.ts). */
export const SOURCES: string;
export const OUTPUT: string;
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
