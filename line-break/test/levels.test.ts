/** AC-12 (the World 1 levels) and AC-21 (level keys). */
import { describe, expect, it } from 'vitest';
import { idOfKey, levelKey, LEVEL_KEY_PATTERN, MODEL_VERSIONS, scoringText } from '../src/core/key';
import { score } from '../src/core/model';
import type { MonoLevel } from '../src/core/mono';
import { LEVELS, WORLDS, levelById, nextLevel, solutionOf } from '../src/levels';
import { WORLD1 } from '../src/levels/world1';

describe('AC-12: the eight World 1 levels', () => {
  const W1 = WORLDS[0].levels;
  it('are w1-01 to w1-08, in order, and come first in the list', () => {
    expect(W1.map((l) => l.id)).toEqual(['w1-01', 'w1-02', 'w1-03', 'w1-04', 'w1-05', 'w1-06', 'w1-07', 'w1-08']);
    expect(LEVELS.slice(0, 8)).toEqual(W1);
  });

  it.each(W1.map((l) => [l.id, l] as const))('%s keeps every rule', (_id, level) => {
    expect(level.title.length).toBeGreaterThan(0);
    const s = level.source;
    expect(s.author.length).toBeGreaterThan(0);
    expect(s.work.length).toBeGreaterThan(0);
    expect(s.published).toBeLessThanOrEqual(1930);
    expect(s.authorDied).toBeLessThanOrEqual(1955);
    if (s.translator !== undefined) expect(s.translatorDied).toBeLessThanOrEqual(1955);
    const { width, words, lengths } = level.scoring as MonoLevel;
    expect(width).toBeGreaterThanOrEqual(20);
    expect(width).toBeLessThanOrEqual(32);
    expect(words.length).toBeGreaterThanOrEqual(25);
    expect(words.length).toBeLessThanOrEqual(70);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(width);
    for (const w of words) expect(w).not.toMatch(/[-\u2010-\u2015\u2212]/); // no hyphen and no dash of any kind
    expect(words.join(' ')).toBe(level.text); // one space between words, nothing lost
    const sol = solutionOf(level);
    const g = score(level.scoring, sol.greedyAnswer);
    expect(g.ok).toBe(true);
    expect(sol.greedyTotal).toBeGreaterThan(sol.optimum.total);
    expect(sol.greedyTotal).toBeGreaterThanOrEqual(1.25 * sol.optimum.total);
  });

  it('lists the worlds, Worlds 1 and 2 built with 8 levels each, World 3 with 10, and World 4 (its own screen, milestone 5)', () => {
    expect(WORLDS.map((w) => [w.number, w.built, w.levels.length])).toEqual([
      [1, true, 8],
      [2, true, 8],
      [3, true, 10],
      [4, true, 0],
    ]);
    expect(levelById('w1-03')?.title).toBe('The best of times');
    expect(levelById('none')).toBeUndefined();
    expect(nextLevel(LEVELS[0])?.id).toBe('w1-02');
    expect(nextLevel(LEVELS[7])).toBeNull();
    expect(nextLevel(LEVELS[8])?.id).toBe('w2-02');
    expect(nextLevel(LEVELS[15])).toBeNull();
  });

  it('keeps the solution once computed', () => {
    expect(solutionOf(LEVELS[0])).toBe(solutionOf(LEVELS[0]));
  });
});

describe('AC-21: level keys', () => {
  // A change here starts that level's histogram afresh: it must be on purpose, and seen in the diff.
  it('pins the keys of the released levels', () => {
    expect(WORLDS[0].levels.map((l) => l.key)).toEqual([
      'w1-01.a0c831bc',
      'w1-02.9b0a8ab9',
      'w1-03.20bb14bd',
      'w1-04.deb5c1ad',
      'w1-05.e0fa2e2d',
      'w1-06.83b55ae1',
      'w1-07.fffb80df',
      'w1-08.fa93964f',
    ]);
    for (const l of LEVELS) {
      expect(l.key).toMatch(LEVEL_KEY_PATTERN);
      expect(idOfKey(l.key)).toBe(l.id);
    }
  });

  const d = WORLD1[0];
  const words = d.text.split(' ');
  const base = levelKey(d.id, { model: 'mono', width: d.width, words }, 1);

  it('changes with a word, the width, the edition or the model version', () => {
    expect(base).toBe(LEVELS[0].key);
    expect(levelKey(d.id, { model: 'mono', width: d.width, words: [...words.slice(0, -1), 'going.'] }, 1)).not.toBe(base);
    expect(levelKey(d.id, { model: 'mono', width: d.width + 1, words }, 1)).not.toBe(base);
    expect(levelKey(d.id, { model: 'mono', width: d.width, words }, 2)).not.toBe(base);
    expect(levelKey(d.id, { model: 'mono', width: d.width, words }, 1, { ...MODEL_VERSIONS, mono: 2 })).not.toBe(base);
  });

  it("does not change with the title, the source or another model's version", () => {
    // The title and the source are not part of the hashed text at all.
    const text = scoringText({ model: 'mono', width: d.width, words }, 1);
    expect(text).not.toContain(d.title);
    expect(text).not.toContain(d.source.author);
    expect(levelKey(d.id, { model: 'mono', width: d.width, words }, 1, { ...MODEL_VERSIONS, badness: 7, penalties: 9 })).toBe(base);
  });

  it('has the form of section 5', () => {
    for (const k of ['w1-01.0a1b2c3d', 'w3-99.ffffffff', 'w4-set.01234567']) expect(k).toMatch(LEVEL_KEY_PATTERN);
    for (const k of ['w1-00.0a1b2c3d', 'w5-01.0a1b2c3d', 'w1-01.0A1B2C3D', 'w1-01.0a1b2c3', 'w4-01.0a1b2c3d', 'w1-1.0a1b2c3d', ' w1-01.0a1b2c3d'])
      expect(k).not.toMatch(LEVEL_KEY_PATTERN);
  });
});
