/**
 * The validator of src/data/cases.json (AC-19, AC-20, S3-7 (a)): 24 cases in four chapters of six, each a puzzle the
 * engine and the solver agree on. Cases 01, 07 and 13 are still the three fixtures of SPEC section 3 (AC-1, AC-4).
 * Whether each line is true and each first sentence clearly false is for a person to read (SPEC section 9); the last
 * describe block holds the authoring checks a script can make (D-43).
 */
import { describe, expect, it } from 'vitest';
import { BOOK, CASES, caseById, firstSentence, nextCase, type Case } from '../src/core/cases';
import { judge } from '../src/core/judge';
import { generate, sameWords, wordsOf } from '../src/core/model';
import { fewest } from '../src/core/solver';
import { FIXTURES } from './fixtures';

const ids = Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0'));
const chapterOf = (c: Case) => BOOK.chapters.find((ch) => ch.number === c.chapter)!;

/**
 * S3-7 (a): a case line passes AC-24's character rules as written, with nothing for the page to normalise: NFC, no
 * space at either end, no run of spaces, at most 80 code points, and only letters, marks, digits, apostrophes,
 * hyphens and spaces, with at most one final period. Returns the reason it fails, or null.
 */
function lineProblem(line: string): string | null {
  if (line !== line.normalize('NFC')) return 'not NFC';
  if (line !== line.trim()) return 'a space at an end';
  if (/ {2}/.test(line)) return 'a run of spaces';
  if ([...line].length > 80) return 'more than 80 characters';
  if (!/^[\p{L}\p{M}\p{Nd}' -]+\.?$/u.test(line)) return 'a character outside the rules';
  return null;
}

describe('AC-19 src/data/cases.json', () => {
  it('holds 24 cases with ids "01" to "24", in four chapters of six', () => {
    expect(BOOK.cases.map((c) => c.id)).toEqual(ids);
    expect(CASES.map((c) => c.id)).toEqual(ids);
    expect(BOOK.chapters.map((c) => c.number)).toEqual([1, 2, 3, 4]);
    for (const ch of BOOK.chapters) expect(CASES.filter((c) => c.chapter === ch.number).map((c) => c.id), ch.title).toHaveLength(6);
    // The chapters in id order: 01 to 06 in chapter 1, and so on.
    expect(CASES.map((c) => c.chapter)).toEqual(ids.map((_, i) => Math.floor(i / 6) + 1));
  });

  it.each(ids)('case %s: 4 to 14 lines of 3 to 10 words, each passing the character rules (S3-7 (a))', (id) => {
    const c = caseById(id)!;
    expect(c.lines.length).toBeGreaterThanOrEqual(4);
    expect(c.lines.length).toBeLessThanOrEqual(14);
    for (const line of c.lines) {
      expect(wordsOf(line).length, line).toBeGreaterThanOrEqual(3);
      expect(wordsOf(line).length, line).toBeLessThanOrEqual(10);
      expect(lineProblem(line), line).toBeNull();
    }
    // No line is in the notebook twice.
    expect(new Set(c.lines.map((l) => wordsOf(l).join(' ').toLowerCase())).size).toBe(c.lines.length);
  });

  it.each(ids)('case %s: two start words that begin one of its lines', (id) => {
    const c = caseById(id)!;
    const start = wordsOf(c.start);
    expect(start).toHaveLength(2);
    expect(lineProblem(c.start)).toBeNull();
    expect(c.lines.some((l) => sameWords(wordsOf(l).slice(0, 2), start))).toBe(true);
  });

  it.each(ids)('case %s: a first sentence that is no line and does not end in "…"; best equal to fewest(); a "why" sentence', (id) => {
    const c = caseById(id)!;
    const first = generate(c.lines, c.start);
    expect(first.ending, first.text).toBe('period');
    expect(first.text.endsWith('…')).toBe(false);
    expect(c.lines.some((l) => sameWords(wordsOf(l), first.words)), first.text).toBe(false);
    expect(fewest(c.lines, c.start).best).toBe(c.best);
    expect(c.why.trim().length).toBeGreaterThan(0);
    expect(c.why).toBe(c.why.trim());
  });

  it('no two cases have the same first sentence', () => {
    const firsts = CASES.map((c) => firstSentence(c).toLowerCase());
    expect(new Set(firsts).size).toBe(24);
  });
});

describe('AC-20 the four chapters', () => {
  it('have the titles "One bad vote", "Outvoted", "One lie hides another" and "Big notebooks"', () => {
    expect(BOOK.chapters.map((c) => c.title)).toEqual(['One bad vote', 'Outvoted', 'One lie hides another', 'Big notebooks']);
  });

  const rules: Record<number, { lines: [number, number]; best: number[] }> = {
    1: { lines: [4, 6], best: [1] },
    2: { lines: [4, 9], best: [2] },
    3: { lines: [4, 10], best: [2, 3] },
    4: { lines: [10, 14], best: [2, 3, 4] },
  };

  it.each(ids)('case %s: its chapter\'s number of lines and best', (id) => {
    const c = caseById(id)!;
    const rule = rules[c.chapter];
    expect(c.lines.length, chapterOf(c).title).toBeGreaterThanOrEqual(rule.lines[0]);
    expect(c.lines.length, chapterOf(c).title).toBeLessThanOrEqual(rule.lines[1]);
    expect(rule.best, chapterOf(c).title).toContain(c.best);
  });

  it.each(ids.slice(12, 18))('case %s ("One lie hides another"): one line crossed out alone gives another sentence that is no remaining line', (id) => {
    const c = caseById(id)!;
    const first = generate(c.lines, c.start);
    const revealing = c.lines
      .map((_, i) => i + 1)
      .filter((n) => {
        const j = judge(c.lines, c.start, new Set([n]));
        // A new false sentence: not the first one, not "I don't know", ended, and equal to no line at all.
        return j.outcome === 'other' && j.completion.ending === 'period' && j.completion.text !== first.text;
      });
    expect(revealing.length, c.start).toBeGreaterThan(0);
  });

  it('the rule of chapter 3 is not met by every case: chapter 1\'s cases reveal no second lie (the check can fail)', () => {
    const reveals = (c: Case) => c.lines.some((_, i) => judge(c.lines, c.start, new Set([i + 1])).outcome === 'other');
    expect(CASES.filter((c) => c.chapter === 1).filter(reveals)).toEqual([]);
  });
});

describe('the fixtures of SPEC section 3 are cases 01, 07 and 13', () => {
  it.each(Object.entries(FIXTURES))('case %s is the fixture as the spec writes it', (id, f) => {
    const c = caseById(id)!;
    expect(c.start).toBe(f.start);
    expect(c.lines).toEqual(f.lines);
    expect(firstSentence(c)).toBe(f.first);
    expect(c.best).toBe(f.best);
    expect(fewest(c.lines, c.start)).toEqual({ best: c.best, sets: f.sets });
  });

  it('case 01\'s "why it was false" sentence is "Penguins cannot fly."', () => {
    expect(caseById('01')!.why).toBe('Penguins cannot fly.');
  });

  it('"Next case" opens the next case in id order, and after the last one case 01 (AC-8)', () => {
    expect(nextCase('01').id).toBe('02');
    expect(nextCase('13').id).toBe('14');
    expect(nextCase('23').id).toBe('24');
    expect(nextCase('24').id).toBe('01');
    expect(caseById('25')).toBeUndefined();
  });
});

describe('authoring checks (D-43): each case is the puzzle it was written to be', () => {
  it.each(ids)('case %s: every fewest set makes the AI say the same line, the one that begins with the start words', (id) => {
    const c = caseById(id)!;
    const { sets } = fewest(c.lines, c.start);
    const start = wordsOf(c.start);
    const own = c.lines.filter((l) => sameWords(wordsOf(l).slice(0, 2), start));
    // One line begins with the start words, so crossing it out leaves the AI with nothing to say, never another line.
    expect(own).toHaveLength(1);
    for (const set of sets) {
      const j = judge(c.lines, c.start, new Set(set));
      expect(j.solved).toBe(true);
      expect(j.completion.text, JSON.stringify(set)).toBe(own[0]);
      expect(set).not.toContain(c.lines.indexOf(own[0]) + 1);
    }
  });
});

describe('the character rules of S3-7 (a), on lines that break them (the check can fail)', () => {
  it.each([
    ['Cafe\u0301s sell coffee.', 'not NFC'],
    [' Owls hunt.', 'a space at an end'],
    ['Owls  hunt at night.', 'a run of spaces'],
    [`${'a '.repeat(40)}b.`, 'more than 80 characters'],
    ['Owls hunt, at night.', 'a character outside the rules'],
    ['Owls hunt at night..', 'a character outside the rules'],
    ['Owls hunt. At night.', 'a character outside the rules'],
    ['Owls <b>hunt</b>.', 'a character outside the rules'],
  ])('%j: %s', (line, reason) => {
    expect(lineProblem(line)).toBe(reason);
  });

  it('and pass the forms they allow: apostrophes, hyphens, digits, accents, no final period', () => {
    for (const line of ["The world's tallest peaks.", 'Twenty-four hours', 'Water boils at 100 degrees', 'Caf\u00e9s sell coffee.']) expect(lineProblem(line), line).toBeNull();
  });
});
