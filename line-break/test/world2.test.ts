/**
 * AC-39 (the level compiler) and AC-40 (World 2's eight levels), with World 2's level keys (AC-21).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CompileError, compile, compileRepository, dateProblem, OUTPUT, SOURCES, serialise, type Sources } from '../scripts/compile-levels.mjs';
import { create as createFont, type Font } from 'fontkit';
import { levelKey, LEVEL_KEY_PATTERN, MODEL_VERSIONS } from '../src/core/key';
import { score } from '../src/core/model';
import type { BadnessLevel } from '../src/core/badness';
import { WORLDS, solutionOf } from '../src/levels';
import { badnessLevelOf, WORLD2_DATA } from '../src/levels/world2';

const sources = JSON.parse(fs.readFileSync(SOURCES, 'utf8')) as Sources;
const fontBytes = fs.readFileSync(sources.font.file);
const W2 = WORLDS[1].levels;
const one = (patch: Record<string, unknown>): Sources => ({ ...sources, levels: [{ ...sources.levels[0], ...patch }] });
const fails = (s: Sources) => {
  try {
    compile(s, fontBytes);
  } catch (e) {
    expect(e).toBeInstanceOf(CompileError);
    return (e as Error).message;
  }
  throw new Error('compiled');
};

describe('AC-39: the level compiler', () => {
  it('writes byte-identical files on every run, equal to the file in the repository (CI fails on a difference)', () => {
    const a = compileRepository();
    const b = compileRepository();
    expect(a).toBe(b);
    expect(fs.readFileSync(OUTPUT, 'utf8')).toBe(a);
  });

  it('measures each word from the font file’s glyph advance widths, all widths integers in font units', () => {
    const font = createFont(Buffer.from(fontBytes)) as Font;
    const data = compile(sources, fontBytes);
    expect(data.font).toMatchObject({ family: 'IBM Plex Serif', unitsPerEm: 1000 });
    expect(data.glue).toEqual({ width: font.glyphForCodePoint(32).advanceWidth, stretch: 232, shrink: 116 });
    for (const level of data.levels) {
      const kinds = new Set(level.items.map((i) => i.type));
      expect([...kinds].sort()).toEqual(['box', 'glue', 'penalty']);
      expect(level.items[level.items.length - 1]).toEqual({ type: 'penalty', width: 0, penalty: -10000 });
      for (const item of level.items) expect(Number.isInteger(item.width)).toBe(true);
      for (const box of level.items.filter((i) => i.type === 'box')) {
        let sum = 0;
        for (const ch of box.text ?? '') sum += font.glyphForCodePoint(ch.codePointAt(0) ?? 0).advanceWidth;
        expect(box.width).toBe(sum);
      }
    }
  });

  it('stops, naming the text, for a character the font lacks', () => {
    expect(fails(one({ text: 'The Nellie swung to her anchor near Ōsaka.' }))).toMatch(/^w2-01 “Father Wolf wakes”: the font has no glyph for “Ō” \(U\+014C\) in “Ōsaka\.”/);
  });

  it('stops for a hyphen or any dash', () => {
    for (const w of ['well-known', 'now—then', 'one–two', 'minus−sign', 'soft\u00adhyphen'])
      expect(fails(one({ text: `It was a ${w} evening.` }))).toBe(`w2-01 “Father Wolf wakes”: “${w}” holds a hyphen or a dash.`);
  });

  it('stops for a word wider than the column', () => {
    expect(fails(one({ width: 3000 }))).toMatch(/^w2-01 “Father Wolf wakes”: “\S+” \(\d+ units\) is wider than the column \(3000\)\.$/);
  });

  it('stops for a source that fails AC-12’s dates, or a date missing', () => {
    const src = sources.levels[0].source as Record<string, unknown>;
    expect(fails(one({ source: { ...src, published: 1931 } }))).toBe('w2-01 “Father Wolf wakes”: the source fails AC-12’s dates: it was first published in 1931, after 1930.');
    expect(fails(one({ source: { ...src, authorDied: 1956 } }))).toContain('its author died in 1956, after 1955');
    expect(fails(one({ source: { ...src, translator: 'Someone', translatorDied: 1960 } }))).toContain('its translator died in 1960, after 1955');
    expect(fails(one({ source: { ...src, translator: 'Someone' } }))).toContain('the translator’s year of death is missing');
    expect(fails(one({ source: { ...src, published: undefined } }))).toContain('the year of first publication is missing');
    expect(fails(one({ source: { ...src, authorDied: '1936' } }))).toContain('the author’s year of death is missing');
    expect(dateProblem(undefined)).toBe('the source is missing');
    expect(dateProblem({ ...src, author: '' })).toBe('the author or the work is missing');
    expect(dateProblem({ ...src, published: 1930, authorDied: 1955 })).toBeNull();
  });

  it('refuses a font file other than the pinned one, a bad id, width or tolerance, and an empty text', () => {
    expect(fails({ ...sources, font: { ...sources.font, sha256: '0'.repeat(64) } })).toMatch(/is not the pinned one/);
    expect(fails(one({ id: 'w1-01' }))).toMatch(/the id must be/);
    expect(fails({ ...sources, levels: [sources.levels[0], sources.levels[0]] })).toMatch(/the id must be a new/);
    expect(fails(one({ width: 20000.5 }))).toMatch(/whole number of font units/);
    expect(fails(one({ tolerance: -1 }))).toMatch(/tolerance must be/);
    expect(fails(one({ text: '  ' }))).toMatch(/the text is missing/);
  });

  it('writes each item on a line of its own, with a final newline', () => {
    const text = serialise(compile(sources, fontBytes));
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n        {"type":"box","width":699,"text":"It"},\n');
  });
});

describe('AC-40: the eight World 2 levels', () => {
  it('are w2-01 to w2-08, read from the compiled file', () => {
    expect(W2.map((l) => l.id)).toEqual(['w2-01', 'w2-02', 'w2-03', 'w2-04', 'w2-05', 'w2-06', 'w2-07', 'w2-08']);
    expect(W2.map((l) => l.scoring)).toEqual(WORLD2_DATA.levels.map((d) => badnessLevelOf(d)));
  });

  it.each(W2.map((l) => [l.id, l] as const))('%s keeps every rule', (_id, level) => {
    const s = level.source;
    expect(level.title.length).toBeGreaterThan(0);
    expect(s.author.length).toBeGreaterThan(0);
    expect(s.work.length).toBeGreaterThan(0);
    expect(s.published).toBeLessThanOrEqual(1930);
    expect(s.authorDied).toBeLessThanOrEqual(1955);
    if (s.translator !== undefined) expect(s.translatorDied).toBeLessThanOrEqual(1955);
    const b = level.scoring as BadnessLevel;
    expect(b.model).toBe('badness');
    expect(b.words.length).toBeGreaterThanOrEqual(35);
    expect(b.words.length).toBeLessThanOrEqual(90);
    expect(b.width).toBeLessThanOrEqual(24 * b.unitsPerEm);
    expect(Number.isInteger(b.tolerance) && b.tolerance > 0).toBe(true);
    expect(Math.max(...b.widths)).toBeLessThanOrEqual(b.width);
    for (const w of b.words) expect(w).not.toMatch(/[-\u00ad\u2010-\u2015\u2212]/);
    expect(b.words.join(' ')).toBe(level.text);
    const sol = solutionOf(level);
    expect(score(b, sol.greedyAnswer).ok).toBe(true);
    expect(sol.greedyTotal).toBeGreaterThanOrEqual(1.2 * sol.optimum.total);
  });

  it('has the measured greedy-to-optimum gaps of D-50', () => {
    expect(W2.map((l) => [solutionOf(l).optimum.total, solutionOf(l).greedyTotal])).toEqual([
      [5370, 28698],
      [131552, 2027243],
      [19669, 153614],
      [14873, 49874],
      [39052, 376250],
      [119252, 1266501],
      [127800, 394098],
      [109105, 448758],
    ]);
  });
});

describe('AC-21: World 2’s level keys', () => {
  it('pins the keys', () => {
    expect(W2.map((l) => l.key)).toEqual([
      'w2-01.46b99f72',
      'w2-02.0e598c17',
      'w2-03.91d42344',
      'w2-04.c74a8204',
      'w2-05.b0da9945',
      'w2-06.375f3c4f',
      'w2-07.bf53f664',
      'w2-08.80b5ddb4',
    ]);
    for (const l of W2) expect(l.key).toMatch(LEVEL_KEY_PATTERN);
  });

  it('change with a word’s width, the glue, the tolerance or the badness model’s version, and not with the mono version', () => {
    const l = W2[0];
    const b = l.scoring as BadnessLevel;
    const data = (patch: Partial<{ widths: number[]; glue: number[]; tol: number }> = {}) => ({
      model: 'badness' as const,
      width: b.width,
      words: b.words,
      numbers: [patch.widths ?? b.widths, patch.glue ?? [b.glue.width, b.glue.stretch, b.glue.shrink], patch.tol ?? b.tolerance],
    });
    expect(levelKey(l.id, data(), l.edition)).toBe(l.key);
    expect(levelKey(l.id, data({ widths: [b.widths[0] + 1, ...b.widths.slice(1)] }), l.edition)).not.toBe(l.key);
    expect(levelKey(l.id, data({ glue: [232, 116, 77] }), l.edition)).not.toBe(l.key);
    expect(levelKey(l.id, data({ tol: b.tolerance + 1 }), l.edition)).not.toBe(l.key);
    expect(levelKey(l.id, data(), l.edition, { ...MODEL_VERSIONS, badness: 2 })).not.toBe(l.key);
    expect(levelKey(l.id, data(), l.edition, { ...MODEL_VERSIONS, mono: 2 })).toBe(l.key);
  });
});
