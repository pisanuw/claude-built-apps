import { describe, expect, it } from 'vitest';
import { kernelNote, type NoteSource } from '../src/core/note';
import { PRESETS } from '../src/core/presets';

const rowCol = PRESETS[0];
if (!rowCol?.b) throw new Error('the first preset compares two kernels');
const src: NoteSource = { name: 'the “Row-major” example', a: rowCol.a, b: rowCol.b, text: rowCol.note };

describe('kernelNote', () => {
  it('shows the note while both kernels are the loaded ones', () => {
    expect(kernelNote(src, rowCol.a, rowCol.b as string)).toBe(rowCol.note);
    // Trailing spaces and blank lines at the end do not count as an edit.
    expect(kernelNote(src, `${rowCol.a}  \n\n`, (rowCol.b as string).replace(/\n/g, '   \n'))).toBe(rowCol.note);
  });

  it('marks the note once one kernel is edited', () => {
    const t = kernelNote(src, 'int A[4];\nint x = A[0];', rowCol.b as string);
    expect(t).toMatch(/^Edited since you loaded the “Row-major” example, so this note may no longer fit: /);
    expect(t).toContain(rowCol.note);
    expect(kernelNote(src, rowCol.a, null)).toMatch(/^Edited since/); // second kernel switched off
  });

  it('clears the note once both kernels are replaced', () => {
    expect(kernelNote(src, 'int A[4];\nint x = A[0];', 'int B[4];\nint y = B[1];')).toBe('');
    expect(kernelNote(src, 'int A[4];\nint x = A[0];', null)).toBe('');
  });

  it('treats a one-kernel source the same way', () => {
    const q: NoteSource = { name: 'question 2', a: 'int A[8];\nint x = A[3];', b: null, text: 'Question 2: a cache.' };
    expect(kernelNote(q, q.a, null)).toBe('Question 2: a cache.');
    expect(kernelNote(q, q.a, '   ')).toBe('Question 2: a cache.'); // an empty second kernel is no kernel
    expect(kernelNote(q, q.a, 'int B[2];\nint y = B[0];')).toMatch(/^Edited since you loaded question 2/);
    expect(kernelNote(q, 'int C[2];\nint z = C[1];', null)).toBe('');
    expect(kernelNote(null, q.a, null)).toBe('');
  });
});
