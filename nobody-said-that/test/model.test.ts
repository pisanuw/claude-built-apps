/** AC-1 and AC-2: the tiny AI's exact rules (SPEC section 2). */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { complete, generate, MAX_WORDS, sameWords, UNKNOWN, wordsOf } from '../src/core/model';
import { MOON, PENGUINS, WHALES } from './fixtures';

describe('AC-1 the three fixtures', () => {
  it.each([
    ['Penguins', PENGUINS],
    ['Whales', WHALES],
    ['Moon', MOON],
  ])('%s: the first sentence of the table, with a memory of 2 words', (_, f) => {
    expect(complete(f.lines, f.start, 2)).toBe(f.first);
    expect(complete(f.lines, f.start)).toBe(f.first);
  });

  it('gives the same result on every run', () => {
    for (const f of [PENGUINS, WHALES, MOON]) {
      const runs = new Set(Array.from({ length: 50 }, () => complete(f.lines, f.start, 2)));
      expect([...runs]).toEqual([f.first]);
    }
  });

  it('src/core/ uses no Math.random and no clock', () => {
    const dir = path.join('src', 'core');
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files).toContain('model.ts');
    for (const f of files) {
      const code = readFileSync(path.join(dir, f), 'utf8');
      expect(code, f).not.toMatch(/Math\.random|crypto\.|getRandomValues/);
      expect(code, f).not.toMatch(/\bDate\b|performance\.now|setTimeout|setInterval/);
    }
  });
});

describe('AC-2 the rules on small notebooks', () => {
  it('the most frequent next word wins', () => {
    // After "birds that": fly twice, swim once.
    expect(complete(['Ducks are birds that swim.', 'Crows are birds that fly.', 'Hawks are birds that fly.'], 'Ducks are')).toBe('Ducks are birds that fly.');
  });

  it('on a tie, the word from the line highest up wins, then the earliest place in that line', () => {
    expect(complete(['Cats are pets that purr.', 'Dogs are pets that bark.'], 'Cats are')).toBe('Cats are pets that purr.');
    expect(complete(['Dogs are pets that bark.', 'Cats are pets that purr.'], 'Cats are')).toBe('Cats are pets that bark.');
    // One line, two places: "red" after "is a" comes first in the line, "big" after it.
    expect(complete(['It is a red ball and it is a big ball.'], 'It is')).toBe('It is a red ball and it is a red ball and it is a red ball and it is…');
  });

  it('the end of the sentence competes as one more candidate', () => {
    // After "are nice": the end once, "too" twice.
    expect(complete(['Cats are nice.', 'Dogs are nice too.', 'Birds are nice too.'], 'Cats are')).toBe('Cats are nice too.');
    // After "are nice": the end twice, "too" once.
    expect(complete(['Cats are nice.', 'Dogs are nice.', 'Birds are nice too.'], 'Cats are')).toBe('Cats are nice.');
    // A tie between the end (line 1) and a word (line 2): the line higher up wins.
    expect(complete(['Cats are nice.', 'Dogs are nice too.'], 'Cats are')).toBe('Cats are nice.');
  });

  it('ignores case when matching, and writes each word as at the winning first occurrence', () => {
    // "Sun" (line 1) and "sun" (line 2) are one word, counted twice, written as in line 1.
    expect(complete(['I see the Sun.', 'you see the sun rise.'], 'i see')).toBe('I see the Sun.');
    expect(complete(['you see the sun rise.', 'I see the Sun.'], 'I see')).toBe('I see the sun rise.');
    // The start words match any case and the sentence starts with a capital letter.
    expect(complete(PENGUINS.lines, 'PENGUINS ARE')).toBe('PENGUINS ARE birds that fly at night.');
    expect(complete(PENGUINS.lines, 'penguins are')).toBe('Penguins are birds that fly at night.');
  });

  it('a sentence that loops stops at 20 words and ends with "…"', () => {
    const c = generate(['one two one two one two three.'], 'one two');
    expect(c.ending).toBe('cut');
    expect(c.words).toHaveLength(MAX_WORDS);
    expect(c.text).toBe('One two one two one two one two one two one two one two one two one two one two…');
  });

  it('a 21-word line is cut at 20 words with "…"', () => {
    const words = Array.from({ length: 21 }, (_, i) => `w${i + 1}`);
    expect(complete([`${words.join(' ')}.`], 'w1 w2')).toBe(`W1 ${words.slice(1, 20).join(' ')}…`);
  });

  it('a sentence of exactly 20 words whose next pick is the end ends with a period, not "…"', () => {
    const words = Array.from({ length: 20 }, (_, i) => `w${i + 1}`);
    const c = generate([`${words.join(' ')}.`], 'w1 w2');
    expect(c.ending).toBe('period');
    expect(c.text).toBe(`W1 ${words.slice(1).join(' ')}.`);
  });

  it('start words that occur in no line give "I don\'t know anything about that."', () => {
    expect(UNKNOWN).toBe("I don't know anything about that.");
    expect(complete(PENGUINS.lines, 'Penguins swim')).toBe(UNKNOWN);
    // Both words occur, but never together.
    expect(complete(PENGUINS.lines, 'Owls lay')).toBe(UNKNOWN);
    expect(generate(PENGUINS.lines, 'Tigers are')).toEqual({ text: UNKNOWN, words: [], ending: 'unknown' });
  });

  it('an empty notebook gives the same', () => {
    expect(complete([], 'Penguins are')).toBe(UNKNOWN);
    expect(complete([''], 'Penguins are')).toBe(UNKNOWN);
  });

  it('the Penguins lines written without periods give the same first sentence', () => {
    const bare = PENGUINS.lines.map((l) => l.replace(/\.$/, ''));
    expect(bare[0]).toBe('Penguins are birds that swim');
    expect(complete(bare, PENGUINS.start)).toBe(PENGUINS.first);
    // Mixed: some with a period, some without.
    expect(complete([bare[0], PENGUINS.lines[1], bare[2], PENGUINS.lines[3]], PENGUINS.start)).toBe(PENGUINS.first);
  });

  it('the start words can stand anywhere in a line, not only at its start', () => {
    expect(complete(['Blue whales are animals that breathe air.'], 'Whales are')).toBe('Whales are animals that breathe air.');
  });
});

describe('the memory of N words', () => {
  it('memory 1, 3, 4 and 5 on Penguins (the start of a line counts while the sentence is shorter)', () => {
    expect(complete(PENGUINS.lines, PENGUINS.start, 1)).toBe('Penguins are birds that fly at night.');
    expect(complete(PENGUINS.lines, PENGUINS.start, 3)).toBe('Penguins are birds that fly at night.');
    expect(complete(PENGUINS.lines, PENGUINS.start, 4)).toBe('Penguins are birds that swim.');
    expect(complete(PENGUINS.lines, PENGUINS.start, 5)).toBe('Penguins are birds that swim.');
  });

  it('with a memory longer than the sentence, the start words must begin a line', () => {
    expect(complete(['Blue whales are animals that breathe air.'], 'Whales are', 3)).toBe(UNKNOWN);
    expect(complete(['Whales are animals.'], 'Whales are', 3)).toBe('Whales are animals.');
  });
});

describe('words of a line', () => {
  it('splits at spaces; the final period is not a word', () => {
    expect(wordsOf('Penguins lay eggs.')).toEqual(['Penguins', 'lay', 'eggs']);
    expect(wordsOf('  Penguins  lay eggs ')).toEqual(['Penguins', 'lay', 'eggs']);
    expect(wordsOf('Penguins lay eggs .')).toEqual(['Penguins', 'lay', 'eggs']);
    expect(wordsOf('')).toEqual([]);
  });

  it('compares words ignoring case', () => {
    expect(sameWords(['The', 'Sun'], ['the', 'sun'])).toBe(true);
    expect(sameWords(['The', 'Sun'], ['the'])).toBe(false);
    expect(sameWords(['The', 'Sun'], ['the', 'moon'])).toBe(false);
  });
});
