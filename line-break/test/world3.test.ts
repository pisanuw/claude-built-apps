/**
 * AC-55 (World 3's ten levels from the compiler, with hyphenation points from TeX's US English patterns, the patterns'
 * licence and authors kept) and AC-58's data side (each new term is in force from the level that introduces it, and
 * matters there), with World 3's level keys (AC-21).
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { create as createFont, type Font } from 'fontkit';
import { CompileError, compileRepository3, compileWorld3, dateProblem, OUTPUT3, SOURCES3, TERM_NAMES, type Sources3 } from '../scripts/compile-levels.mjs';
import { hyphenate, LEFT_MIN, parsePatterns, pointsOf, RIGHT_MIN } from '../scripts/hyphenate.mjs';
import { levelKey, LEVEL_KEY_PATTERN, MODEL_VERSIONS } from '../src/core/key';
import { linesOf, optimum, score, TERM_ORDER, TEX_TERMS, type PenaltyLevel } from '../src/core/penalties';
import { WORLDS, solutionOf } from '../src/levels';
import { hyphenPositions, penaltyLevelOf, WORLD3_DATA } from '../src/levels/world3';

const sources = JSON.parse(fs.readFileSync(SOURCES3, 'utf8')) as Sources3;
const fontBytes = fs.readFileSync(sources.font.file);
const patternBytes = fs.readFileSync(sources.patterns.file);
const patternText = patternBytes.toString('utf8');
const dict = parsePatterns(patternText);
const W3 = WORLDS[2].levels;
const one = (patch: Record<string, unknown>): Sources3 => ({ ...sources, levels: [{ ...sources.levels[0], ...patch }] });
const fails = (s: Sources3, pat: Uint8Array = patternBytes) => {
  try {
    compileWorld3(s, fontBytes, pat);
  } catch (e) {
    expect(e).toBeInstanceOf(CompileError);
    return (e as Error).message;
  }
  throw new Error('compiled');
};

describe('AC-55: hyphenation by TeX’s US English patterns', () => {
  it('reads the pattern file kept in the repository, unmodified (its SHA-256 pinned), with its exceptions', () => {
    expect(createHash('sha256').update(patternBytes).digest('hex')).toBe('f4ffcd96c5cbc886bdad23f95dcae8edc3cd3620eae62f7946eceda97c4e68f8');
    expect(sources.patterns.sha256).toBe('f4ffcd96c5cbc886bdad23f95dcae8edc3cd3620eae62f7946eceda97c4e68f8');
    expect(dict.patterns.size).toBe(4938);
    expect(dict.exceptions.get('associates')).toEqual([2, 4]);
    expect(dict.exceptions.get('present')).toEqual([]);
    expect(dict.patterns.get('.ach')).toEqual([0, 0, 0, 0, 4]);
  });

  it('hyphenates as TeX does, with at least 2 letters before a point and 3 after', () => {
    expect(LEFT_MIN).toBe(2);
    expect(RIGHT_MIN).toBe(3);
    const cases: Record<string, string> = {
      hyphenation: 'hy-phen-ation', // TeX's own well-known answer
      vulnerable: 'vul-ner-a-ble',
      table: 'ta-ble', // from the exception list
      present: 'present', // listed with no point
      associates: 'as-so-ciates',
      oppressively: 'op-pres-sively',
      Appalachian: 'Ap-palachian', // a capital is taken as its small letter
      'criticizing,': 'crit-i-ciz-ing,', // punctuation stays on the last part
      '“Whenever': '“When-ever',
      'man’s': 'man’s', // an apostrophe inside: no point
      'Æra,': 'Æra,', // a letter outside a to z: no point
      the: 'the',
    };
    for (const [word, want] of Object.entries(cases)) expect(hyphenate(dict, word).join('-')).toBe(want);
    // The minima: "ahead" has a point after 1 letter in the patterns, and none is kept.
    for (const w of ['ahead', 'over', 'abbey', 'react', 'into']) {
      for (const p of pointsOf(dict, w)) {
        expect(p).toBeGreaterThanOrEqual(2);
        expect(w.length - p).toBeGreaterThanOrEqual(3);
      }
    }
    expect(pointsOf(dict, 'ab')).toEqual([]);
  });

  it('every hyphenation point of every level is the patterns’ own, and no other place in a word is one', () => {
    for (const level of WORLD3_DATA.levels) {
      const words = level.text.split(' ');
      const s = penaltyLevelOf(level);
      let k = 0;
      for (const w of words) {
        const parts = hyphenate(dict, w);
        expect(s.words.slice(k, k + parts.length)).toEqual(parts);
        for (let i = 1; i < parts.length; i++) expect(s.hyphenAt[k + i]).toBe(true);
        if (k > 0) expect(s.hyphenAt[k]).toBe(false);
        k += parts.length;
      }
      expect(k).toBe(s.words.length);
    }
  });

  it('keeps the patterns’ licence and authors in the repository, and the site serves them', () => {
    // The licence travels in the file's own header (the file is kept unmodified), and the site's licence file
    // copies that header verbatim and names the authors.
    expect(patternText).toContain('Copying and distribution of this file, with or without modification,');
    expect(patternText).toContain('notice and this notice are preserved.');
    const site = fs.readFileSync('public/licences/hyphenation-patterns.txt', 'utf8');
    expect(site).toContain(patternText.split('\n').slice(0, 58).join('\n'));
    for (const name of ['Frank M. Liang', 'Donald E. Knuth', 'Gerard D.C. Kuiken', 'hyph-utf8']) expect(site).toContain(name);
  });
});

describe('AC-55: the compiler writes World 3', () => {
  it('writes byte-identical files on every run, equal to the file in the repository (CI fails on a difference)', () => {
    const a = compileRepository3();
    expect(compileRepository3()).toBe(a);
    expect(fs.readFileSync(OUTPUT3, 'utf8')).toBe(a);
  });

  it('measures each part from the font, and puts a flagged penalty as wide as the hyphen at each point', () => {
    const font = createFont(Buffer.from(fontBytes)) as Font;
    const data = compileWorld3(sources, fontBytes, patternBytes);
    const hyphen = font.glyphForCodePoint(0x2d).advanceWidth;
    expect(data.hyphen).toEqual({ text: '-', width: hyphen });
    expect(data.glue).toEqual({ width: 232, stretch: 232, shrink: 116 });
    for (const level of data.levels) {
      expect(level.items[level.items.length - 1]).toEqual({ type: 'penalty', width: 0, penalty: -10000 });
      for (const item of level.items) {
        expect(Number.isInteger(item.width)).toBe(true);
        if (item.type === 'box') {
          let sum = 0;
          for (const ch of item.text ?? '') sum += font.glyphForCodePoint(ch.codePointAt(0) ?? 0).advanceWidth;
          expect(item.width).toBe(sum);
        } else if (item.type === 'penalty' && item.penalty !== -10000) expect(item).toEqual({ type: 'penalty', width: hyphen, penalty: level.terms.hyphen, flagged: true });
      }
      // Each item between two boxes is glue or a hyphenation point; never two in a row.
      for (let i = 1; i < level.items.length - 1; i++) if (level.items[i].type !== 'box') expect(level.items[i + 1].type).toBe('box');
    }
  });

  it('stops, naming the level, for World 2’s reasons, for a terms object that is not the five numbers, and for a bad id', () => {
    expect(fails(one({ text: 'A well-known start.' }))).toBe('w3-01 “Some advice”: “well-known” holds a hyphen or a dash.');
    expect(fails(one({ source: { ...sources.levels[0].source as object, published: 1931 } }))).toMatch(/AC-12’s dates: it was first published in 1931/);
    expect(fails(one({ text: 'Ōsaka.' }))).toMatch(/no glyph for “Ō”/);
    expect(fails(one({ width: 3000 }))).toMatch(/is wider than the column \(3000\)/);
    const bad = `w3-01 “Some advice”: the terms must be ${TERM_NAMES.join(', ')}, each a whole number of 0 or more.`;
    for (const terms of [undefined, {}, { ...TEX_TERMS, fitness: -1 }, { ...TEX_TERMS, fitness: 1.5 }, { ...TEX_TERMS, extra: 1 }, { hyphen: 50 }])
      expect(fails(one({ terms }))).toBe(bad);
    expect(fails(one({ id: 'w2-01' }))).toMatch(/the id must be a new w3-01 to w3-99/);
    expect(fails({ ...sources, levels: [sources.levels[0], sources.levels[0]] })).toMatch(/the id must be a new w3-01/);
  });

  it('refuses a pattern file or a font that is not the pinned one', () => {
    expect(fails(sources, Buffer.concat([patternBytes, Buffer.from('\n')]))).toMatch(/^The pattern file scripts\/hyphenation\/hyph-en-us\.tex is not the pinned one/);
    expect(() => compileWorld3({ ...sources, font: { ...sources.font, sha256: '0'.repeat(64) } }, fontBytes, patternBytes)).toThrow(/is not the pinned one/);
  });
});

/** The measured totals of each level (D-102): a change to a level shows here. */
const PINNED: Record<string, [optimum: number, greedy: number]> = {
  'w3-01': [11736, 23029],
  'w3-02': [25626, 171736],
  'w3-03': [18290, 57329],
  'w3-04': [12836, 68747],
  'w3-05': [26919, 72693],
  'w3-06': [66148, 256187],
  'w3-07': [25257, 287398],
  'w3-08': [13335, 78823],
  'w3-09': [24517, 168730],
  'w3-10': [454639, 809582],
};

describe('AC-55: the ten World 3 levels pass AC-40’s rules', () => {
  it('has ten levels w3-01 to w3-10', () => {
    expect(W3.map((l) => l.id)).toEqual(Array.from({ length: 10 }, (_, i) => `w3-${String(i + 1).padStart(2, '0')}`));
  });

  it.each(W3.map((l) => [l.id, l] as const))('%s: sources, words, column, tolerance, greedy allowed and at least 1.2 times the optimum', (_id, level) => {
    const s = level.scoring as PenaltyLevel;
    expect(s.model).toBe('penalties');
    expect(dateProblem(level.source)).toBeNull();
    expect(level.source.published).toBeLessThanOrEqual(1930);
    expect(level.source.authorDied).toBeLessThanOrEqual(1955);
    const words = level.text.split(' ');
    expect(words.length).toBeGreaterThanOrEqual(35);
    expect(words.length).toBeLessThanOrEqual(90);
    expect(s.width / s.unitsPerEm).toBeLessThanOrEqual(24);
    expect(Number.isInteger(s.tolerance) && s.tolerance > 0).toBe(true);
    for (const w of words) expect(w).not.toMatch(/[\u002D\u00AD\u2010-\u2015\u2212]/);
    const sol = solutionOf(level);
    const g = score(s, sol.greedyAnswer);
    expect(g.ok).toBe(true);
    expect(sol.greedyTotal).toBeGreaterThan(sol.optimum.total);
    expect(sol.greedyTotal).toBeGreaterThanOrEqual(1.2 * sol.optimum.total);
    expect([sol.optimum.total, sol.greedyTotal]).toEqual(PINNED[level.id]);
    // Hyphenation is in play: the best setting ends at least one line at a hyphenation point.
    expect(linesOf(s, sol.optimum.answer).some((l) => l.hyphen)).toBe(true);
  });
});

describe('AC-58: each term comes in on its own level, and matters there', () => {
  const INTRO: Record<string, (typeof TERM_ORDER)[number]> = { 'w3-01': 'hyphen', 'w3-02': 'doubleHyphen', 'w3-03': 'finalHyphen', 'w3-04': 'fitness', 'w3-05': 'shortLast' };

  it('a term is 0 before the level that introduces it, and TeX’s value (or the game’s) from it on', () => {
    W3.forEach((level, i) => {
      const s = level.scoring as PenaltyLevel;
      TERM_ORDER.forEach((term, t) => expect(s.terms[term]).toBe(t <= i ? TEX_TERMS[term] : 0));
    });
  });

  it.each(Object.entries(INTRO))('%s: setting the paragraph without %s gives a worse total under the level’s rules', (id, term) => {
    const level = W3.find((l) => l.id === id);
    const s = level?.scoring as PenaltyLevel;
    const without = optimum({ ...s, terms: { ...s.terms, [term]: 0 } });
    const real = score(s, without?.answer);
    expect(real.ok).toBe(true);
    if (real.ok) expect(real.total).toBeGreaterThan(solutionOf(level as NonNullable<typeof level>).optimum.total);
  });
});

describe('AC-21: World 3’s level keys', () => {
  it('pins the released keys', () => {
    expect(W3.map((l) => l.key)).toEqual([
      'w3-01.4f3899b7',
      'w3-02.c6d3acf3',
      'w3-03.c8c1cf91',
      'w3-04.d15d97b6',
      'w3-05.cb9d980b',
      'w3-06.f2e1fd7b',
      'w3-07.b82873c2',
      'w3-08.4ec941a2',
      'w3-09.468fdf9d',
      'w3-10.9355dae3',
    ]);
    for (const l of W3) expect(l.key).toMatch(LEVEL_KEY_PATTERN);
  });

  it('changes with the parts, the points, the hyphen, a term, the edition or the penalties model’s version, and not with the title or another model', () => {
    const s = W3[0].scoring as PenaltyLevel;
    const data = (x: PenaltyLevel) => ({ model: 'penalties' as const, width: x.width, words: x.words, numbers: [x.widths, hyphenPositions(x), x.hyphenWidth, [x.glue.width, x.glue.stretch, x.glue.shrink], x.tolerance, TERM_ORDER.map((t) => x.terms[t])] });
    const key = levelKey('w3-01', data(s), 1);
    expect(key).toBe(W3[0].key);
    const moved = { ...s, hyphenAt: s.hyphenAt.map((h, k) => (k === 6 ? false : h)) };
    for (const other of [
      levelKey('w3-01', data(moved), 1),
      levelKey('w3-01', data({ ...s, hyphenWidth: s.hyphenWidth + 1 }), 1),
      levelKey('w3-01', data({ ...s, terms: { ...s.terms, shortLast: 2500 } }), 1),
      levelKey('w3-01', data({ ...s, terms: { ...s.terms, hyphen: 51 } }), 1),
      levelKey('w3-01', data(s), 2),
      levelKey('w3-01', data(s), 1, { ...MODEL_VERSIONS, penalties: 2 }),
    ])
      expect(other).not.toBe(key);
    expect(levelKey('w3-01', data(s), 1, { ...MODEL_VERSIONS, badness: 2, mono: 2 })).toBe(key);
  });
});
