/**
 * AC-62 and AC-63: the rule interface and World 4's ten paragraphs. `p.line(i, j)` answers what src/core/penalties.ts
 * says about the line, `p.join` the terms between two neighbours, and a setting's lines and joins add up to the
 * scorer's total; the answer (with or without `p.n`) is scored by that scorer, and one not allowed fails with its
 * line. The shipped greedy starter, the one-line-lookahead rule and the dynamic-programming rule of test/rules/ run on
 * w4-01 to w4-10; and the largest submission's body stays under the function's 4 KB.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { greedy, lineOf, linesOf, score, type PenaltyLevel } from '../src/core/penalties';
import { RuleParagraph } from '../src/rules/paragraph';
import { runRule } from '../src/rules/run';
import { STARTER_RULE } from '../src/rules/starter';
import { STEP_LIMIT } from '../src/rules/limits';
import { RULE_PARAGRAPHS, SET_KEY } from '../src/levels/world4';
import { setSubmissionJson } from '../src/lib/answers-api';
import { MAX_BODY_BYTES, postAnswer } from '../src/server/answers';
import { LIMITS } from '../src/core/limits';
import { MemoryStore } from './helpers/memory-store';
import { intBetween, seeded } from './helpers/random';

const LEVELS = RULE_PARAGRAPHS.map((p) => p.scoring);
export const LOOKAHEAD_RULE = fs.readFileSync('test/rules/lookahead.rule', 'utf8');
export const DP_RULE = fs.readFileSync('test/rules/dp.rule', 'utf8');
const OWN = new Set(['hyphen', 'shortLast']);

/** A random allowed setting: lines taken at random among the allowed next lines (null at a dead end). */
function randomAllowed(level: PenaltyLevel, rnd: () => number): number[] | null {
  const n = level.words.length;
  const out: number[] = [];
  let i = 0;
  while (i < n) {
    const next: number[] = [];
    for (let j = i + 1; j <= n; j++) if (lineOf(level, i, j, 0).cost !== Infinity) next.push(j);
    if (!next.length) return null;
    const j = next[intBetween(rnd, 0, next.length - 1)];
    if (j < n) out.push(j);
    i = j;
  }
  return out;
}

describe('AC-62: p, a line and a join', () => {
  it('p.line(i, j) gives the scorer’s line: allowed, its own demerits, its fitness class, its hyphen and width (every line of every paragraph)', () => {
    let lines = 0;
    for (const level of LEVELS) {
      const p = new RuleParagraph(level);
      expect(p.n).toBe(level.words.length);
      expect(p.width).toBe(level.width);
      for (let i = 0; i < p.n; i++)
        for (let j = i + 1; j <= p.n; j++) {
          const want = lineOf(level, i, j, 0);
          const got = p.line(i, j);
          const allowed = want.cost !== Infinity;
          const own = allowed ? want.demerits + want.terms.filter((t) => OWN.has(t.term)).reduce((s, t) => s + t.amount, 0) : Infinity;
          expect([got.allowed, got.demerits, got.fitness, got.hyphen, got.width]).toEqual([allowed, own, { 'very loose': 0, loose: 1, decent: 2, tight: 3 }[want.fitness], want.hyphen, want.natural]);
          lines++;
        }
    }
    expect(lines).toBeGreaterThan(90_000);
    expect(new RuleParagraph(LEVELS[0]).line(0, 0)).toMatchObject({ allowed: true, demerits: 0, fitness: 2, hyphen: false, width: 0 });
  });

  it('line by line, p.line(i, j).demerits + p.join(before, line) adds up to the scorer’s total, on 200 random allowed settings a paragraph', () => {
    const rnd = seeded(62);
    let joined = 0;
    for (const level of LEVELS) {
      const p = new RuleParagraph(level);
      let found = 0;
      for (let t = 0; t < 2000 && found < 200; t++) {
        const answer = randomAllowed(level, rnd);
        if (!answer) continue;
        found++;
        let before = p.line(0, 0);
        let total = 0;
        let from = 0;
        for (const to of [...answer, p.n]) {
          const line = p.line(from, to);
          const j = p.join(before, line);
          if (j > 0) joined++;
          total += line.demerits + j;
          before = line;
          from = to;
        }
        const s = score(level, answer);
        expect(s.ok && s.total).toBe(total);
      }
      expect(found).toBe(200);
    }
    expect(joined).toBeGreaterThan(100);
  });

  it('a join is 0 on w4-01 to w4-06 (only a line’s own terms), and can be each of the three terms on w4-07 to w4-10', () => {
    for (const [k, level] of LEVELS.entries()) {
      const t = level.terms;
      if (k < 6) expect([t.doubleHyphen, t.finalHyphen, t.fitness]).toEqual([0, 0, 0]);
      else expect([t.hyphen, t.doubleHyphen, t.finalHyphen, t.fitness, t.shortLast]).toEqual([50, 10000, 5000, 10000, 2500]);
      expect(t.hyphen).toBe(50);
      expect(t.shortLast).toBe(2500);
    }
  });

  it('the answer may end with p.n or not; a setting that is not allowed fails that paragraph with the failing line', () => {
    const level = LEVELS[0];
    const opt = RULE_PARAGRAPHS[0].optimalAnswer;
    const n = level.words.length;
    const ret = (list: readonly number[]) => runRule(`function breakLines(p) { return [${list.join(', ')}]; }`, [level], STEP_LIMIT)[0];
    expect(ret(opt)).toMatchObject({ ok: true, answer: [...opt], total: RULE_PARAGRAPHS[0].optimum });
    expect(ret([...opt, n])).toMatchObject({ ok: true, answer: [...opt], total: RULE_PARAGRAPHS[0].optimum });
    // The first line made one word too long: the scorer's first failing line is named.
    const bad = [opt[0] + 1, ...opt.slice(1)];
    const s = score(level, bad);
    expect(s.ok).toBe(false);
    const failing = !s.ok && s.reason === 'not_allowed' ? s.line : -1;
    expect(ret(bad)).toMatchObject({ ok: false, kind: 'not_allowed', line: failing + 1, answer: bad, message: expect.stringMatching(new RegExp(`^Line ${failing + 1} of the setting is (overfull|too (loose|tight) \\(badness [0-9,]+\\)), so the setting is not allowed\\.$`)) });
    expect(ret([])).toMatchObject({ ok: false, kind: 'not_allowed', line: 1 });
  });
});

describe('AC-63: the ten paragraphs and three rules', () => {
  const run = (src: string) => runRule(src, LEVELS, STEP_LIMIT);

  it('w4-01 to w4-10 are 60 to 150 words each, compiled as World 3', () => {
    expect(RULE_PARAGRAPHS.map((p) => p.id)).toEqual(['w4-01', 'w4-02', 'w4-03', 'w4-04', 'w4-05', 'w4-06', 'w4-07', 'w4-08', 'w4-09', 'w4-10']);
    for (const p of RULE_PARAGRAPHS) {
      const words = p.text.split(' ').length;
      expect(words, p.id).toBeGreaterThanOrEqual(60);
      expect(words, p.id).toBeLessThanOrEqual(150);
      expect(p.scoring.model).toBe('penalties');
    }
  });

  it('the dynamic-programming rule scores the optimum on all ten', () => {
    const r = run(DP_RULE);
    r.forEach((x, i) => expect(x.ok && x.total, RULE_PARAGRAPHS[i].id).toBe(RULE_PARAGRAPHS[i].optimum));
  });

  it('the greedy starter is section 3’s greedy setting, allowed on all ten, and misses the optimum on at least 3', () => {
    const r = run(STARTER_RULE);
    let missed = 0;
    r.forEach((x, i) => {
      expect(x.ok, RULE_PARAGRAPHS[i].id).toBe(true);
      if (!x.ok) return;
      expect(x.answer).toEqual(greedy(LEVELS[i]));
      expect(x.total).toBe(RULE_PARAGRAPHS[i].greedy);
      if (x.total > RULE_PARAGRAPHS[i].optimum) missed++;
    });
    expect(missed).toBeGreaterThanOrEqual(3);
  });

  it('the lookahead rule’s total is below the greedy one’s', () => {
    const total = (rs: ReturnType<typeof run>) => rs.reduce((s, x) => s + (x.ok ? x.total : Infinity), 0);
    const look = total(run(LOOKAHEAD_RULE));
    const starter = total(run(STARTER_RULE));
    expect(look).toBeLessThan(starter);
    // And not the optimum: there is still something to find.
    expect(look).toBeGreaterThan(total(run(DP_RULE)));
  });

  it('on w4-07 to w4-10 a program that ignores the line before (p.join) sets at least one worse than the optimum', () => {
    const noJoin = DP_RULE.replace('p.join(last[here], line)', '0');
    expect(noJoin).not.toBe(DP_RULE);
    const r = runRule(noJoin, LEVELS.slice(6), STEP_LIMIT);
    expect(r.filter((x, i) => !x.ok || x.total > RULE_PARAGRAPHS[6 + i].optimum).length).toBeGreaterThanOrEqual(1);
  });

  it('the POST body of the largest submission (the allowed setting with the most lines of each, the largest steps, a class submission’s fields) is under 4 KB, and the function takes it', async () => {
    const most = LEVELS.map((level) => {
      const n = level.words.length;
      const lines = new Array<number>(n + 1).fill(-Infinity);
      const from = new Array<number>(n + 1).fill(-1);
      lines[0] = 0;
      for (let j = 1; j <= n; j++)
        for (let i = 0; i < j; i++)
          if (lines[i] > -Infinity && lineOf(level, i, j, 0).cost !== Infinity && lines[i] + 1 > lines[j]) {
            lines[j] = lines[i] + 1;
            from[j] = i;
          }
      const answer: number[] = [];
      for (let j = from[n]; j > 0; j = from[j]) answer.unshift(j);
      expect(score(level, answer).ok).toBe(true);
      expect(linesOf(level, answer).length).toBe(lines[n]);
      return answer;
    });
    const hash = 'f'.repeat(64);
    const body = { key: SET_KEY, answer: most, steps: LIMITS.maxSteps, hash };
    // AC-70's class fields (milestone 6): the class code (8 characters), the member hash (64 hexadecimal) and
    // `class_only`, under long names, with 200 bytes to spare for whatever milestone 6 names them.
    const withClass = JSON.stringify({ ...(JSON.parse(setSubmissionJson(body)) as object), class_code: 'abcdefgh', member_hash: 'e'.repeat(64), class_only: true });
    const bytes = new TextEncoder().encode(withClass).length;
    expect(bytes).toBeLessThan(MAX_BODY_BYTES - 200);
    const res = await postAnswer(setSubmissionJson(body), new MemoryStore());
    expect(res.status).toBe(200);
  });
});
