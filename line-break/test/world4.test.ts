/**
 * AC-63's paragraphs and AC-67's set key: World 4's ten paragraphs from the compiler (compiled as World 3, the same
 * checks), their sources and texts, and the set key, which changes with any paragraph, the set's edition, the penalties
 * model's version and the rule language's version, and is pinned so a change that starts World 4's histogram afresh
 * shows in the diff.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CompileError, compileRepository4, compileWorld3, dateProblem, OUTPUT4, SOURCES4, type Sources3 } from '../scripts/compile-levels.mjs';
import { LEVEL_KEY_PATTERN, MODEL_VERSIONS } from '../src/core/key';
import { greedy, optimum, score } from '../src/core/penalties';
import { RULE_LANGUAGE_VERSION } from '../src/rules/limits';
import { RULE_PARAGRAPHS, SET_EDITION, SET_GREEDY, SET_KEY, SET_OPTIMUM, setKeyOf, WORLD4_DATA } from '../src/levels/world4';
import { WORLD4_SOURCES } from '../src/levels/world4-sources';
import { WORLD3_DATA } from '../src/levels/world3';

const sources = JSON.parse(fs.readFileSync(SOURCES4, 'utf8')) as Sources3;
const fontBytes = fs.readFileSync(sources.font.file);
const patternBytes = fs.readFileSync(sources.patterns.file);
const LEVELS = RULE_PARAGRAPHS.map((p) => p.scoring);

describe('AC-63: the ten paragraphs, compiled as World 3', () => {
  it('the compiler writes the same bytes twice, equal to the committed file (CI runs it with --check)', () => {
    const a = compileRepository4();
    expect(compileRepository4()).toBe(a);
    expect(fs.readFileSync(OUTPUT4, 'utf8')).toBe(a);
    expect(WORLD4_DATA.font).toEqual(WORLD3_DATA.font);
    expect(WORLD4_DATA.patterns).toEqual(WORLD3_DATA.patterns);
    expect(WORLD4_DATA.glue).toEqual(WORLD3_DATA.glue);
  });

  it('stops for an id that is not w4-01 to w4-99, and for World 3’s reasons (a hyphen, a word wider than the column, a date)', () => {
    const fails = (patch: Record<string, unknown>) => {
      try {
        compileWorld3({ ...sources, levels: [{ ...sources.levels[0], ...patch }] }, fontBytes, patternBytes, 4);
      } catch (e) {
        expect(e).toBeInstanceOf(CompileError);
        return (e as Error).message;
      }
      throw new Error('compiled');
    };
    expect(fails({ id: 'w3-01' })).toMatch(/the id must be a new w4-01 to w4-99/);
    expect(fails({ text: 'a well-known word' })).toMatch(/holds a hyphen or a dash/);
    expect(fails({ width: 3000 })).toMatch(/is wider than the column/);
    expect(fails({ source: { ...(sources.levels[0].source as object), published: 1931 } })).toMatch(/after 1930/);
    expect(() => compileWorld3({ ...sources, levels: [sources.levels[0], sources.levels[0]] }, fontBytes, patternBytes, 4)).toThrow(/the id must be a new w4-01/);
  });

  it('each passes AC-12’s source rules, 60 to 150 words, no hyphen or dash, and has an allowed optimum and greedy setting', () => {
    for (const [i, p] of RULE_PARAGRAPHS.entries()) {
      expect(dateProblem(p.source), p.id).toBeNull();
      expect(p.text.split(' ').length).toBeGreaterThanOrEqual(60);
      expect(p.text.split(' ').length).toBeLessThanOrEqual(150);
      expect(p.text).not.toMatch(/[-\u2010-\u2015]/);
      expect(optimum(p.scoring)?.total).toBe(p.optimum);
      const g = greedy(p.scoring);
      expect(g && score(p.scoring, g)).toMatchObject({ ok: true, total: p.greedy });
      expect(WORLD4_SOURCES[i]).toEqual({ id: p.id, title: p.title, source: p.source });
    }
    expect(WORLD4_SOURCES).toHaveLength(10);
  });

  it('pins the measured totals (D-122): each optimum and greedy total, and the sums the histogram bins with', () => {
    expect(RULE_PARAGRAPHS.map((p) => [p.id, p.scoring.words.length, p.scoring.width, p.scoring.tolerance, p.optimum, p.greedy])).toEqual([
      ['w4-01', 84, 21250, 400, 9679, 126347],
      ['w4-02', 73, 19250, 400, 10280, 130785],
      ['w4-03', 82, 18250, 400, 11211, 178880],
      ['w4-04', 100, 22500, 400, 10319, 122715],
      ['w4-05', 117, 21750, 400, 19540, 221173],
      ['w4-06', 146, 21750, 400, 24310, 93970],
      ['w4-07', 187, 22250, 400, 35507, 86465],
      ['w4-08', 155, 22000, 400, 27366, 281374],
      ['w4-09', 174, 22750, 400, 29891, 65568],
      ['w4-10', 187, 22000, 400, 44152, 354434],
    ]);
    expect([SET_OPTIMUM, SET_GREEDY]).toEqual([222255, 1661711]);
  });
});

describe('AC-67: the set key', () => {
  it('is pinned, and of section 5’s form', () => {
    expect(SET_KEY).toBe('w4-set.b0cc104f');
    expect(LEVEL_KEY_PATTERN.test(SET_KEY)).toBe(true);
  });

  it('changes with a word, a width, a number of a paragraph, the edition, the penalties version and the language version', () => {
    const v = { ...MODEL_VERSIONS };
    const changed = (levels = LEVELS, edition = SET_EDITION, pen: number = v.penalties, lang = RULE_LANGUAGE_VERSION) => setKeyOf(levels, edition, pen, lang) !== SET_KEY;
    expect(changed()).toBe(false);
    const swap = (i: number, patch: object) => LEVELS.map((l, k) => (k === i ? { ...l, ...patch } : l));
    expect(changed(swap(3, { words: LEVELS[3].words.map((w, k) => (k === 0 ? `${w}x` : w)) }))).toBe(true);
    expect(changed(swap(9, { width: LEVELS[9].width + 1 }))).toBe(true);
    expect(changed(swap(0, { widths: LEVELS[0].widths.map((w, k) => (k === 5 ? w + 1 : w)) }))).toBe(true);
    expect(changed(swap(6, { terms: { ...LEVELS[6].terms, fitness: 9999 } }))).toBe(true);
    expect(changed(swap(2, { tolerance: 401 }))).toBe(true);
    expect(changed(LEVELS, SET_EDITION + 1)).toBe(true);
    expect(changed(LEVELS, SET_EDITION, v.penalties + 1)).toBe(true);
    expect(changed(LEVELS, SET_EDITION, v.penalties, RULE_LANGUAGE_VERSION + 1)).toBe(true);
  });
});
