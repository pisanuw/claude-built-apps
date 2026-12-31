// The note under the kernels explains the code that was loaded (a preset or an
// exam question). It stays only while that code is still there.

export interface NoteSource {
  /** What was loaded, e.g. the preset's name or "question 3". */
  name: string;
  a: string;
  /** The second kernel, or null when there was none. */
  b: string | null;
  text: string;
}

const norm = (s: string) => s.replace(/[ \t]+$/gm, '').trim();

/**
 * The note to show for the kernels on screen: the full note while both
 * match what was loaded; a marked note while one of them still does; none
 * once both are replaced. `b` is null when the second kernel is off.
 */
export function kernelNote(src: NoteSource | null, a: string, b: string | null): string {
  if (!src) return '';
  const sameA = norm(a) === norm(src.a);
  const sameB = src.b === null ? b === null || norm(b) === '' : b !== null && norm(b) === norm(src.b);
  if (sameA && sameB) return src.text;
  // One kernel is still the loaded one (a missing second kernel does not count).
  if (sameA || (sameB && src.b !== null)) return `Edited since you loaded ${src.name}, so this note may no longer fit: ${src.text}`;
  return '';
}
