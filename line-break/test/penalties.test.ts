/**
 * AC-56: World 3's penalty terms (SPEC section 3). The optimum against an exhaustive search written here, sharing no
 * code with src/core/penalties.ts (it measures lines, ratios, badness, fitness classes and the five terms itself), on
 * 500 seeded random paragraphs with hyphenation points; fixtures where a dynamic program that ignores the previous
 * line's fitness class or hyphen sets the paragraph worse than the module; and each term pinned at its edge.
 */
import { describe, expect, it } from 'vitest';
import { greedy, isHyphenPoint, isWellFormed, lineOf, linesOf, naturalWidth, optimum, score, table, TEX_TERMS, tooLongFromHere, type PenaltyLevel, type PenaltyTerms } from '../src/core/penalties';
import type { Glue } from '../src/core/badness';
import { intBetween, seeded } from './helpers/random';

const GLUE: Glue = { width: 10, stretch: 10, shrink: 5 };
const NONE: PenaltyTerms = { hyphen: 0, doubleHyphen: 0, finalHyphen: 0, fitness: 0, shortLast: 0 };

/** A level from part widths and the positions that are hyphenation points. */
function level(widths: number[], hyphens: number[], width: number, tolerance: number, terms: PenaltyTerms = TEX_TERMS, glue: Glue = GLUE, hyphenWidth = 4): PenaltyLevel {
  const n = widths.length;
  return {
    model: 'penalties',
    width,
    words: widths.map((_, i) => `p${i}`),
    widths,
    hyphenAt: Array.from({ length: n + 1 }, (_, k) => hyphens.includes(k)),
    hyphenWidth,
    glue,
    tolerance,
    terms,
    unitsPerEm: 1000,
  };
}

// ---- the test's own model: section 3 written out again, sharing nothing with the module ----------------------------

interface Para {
  readonly widths: number[];
  readonly hyph: boolean[]; // index k: position k is a hyphenation point
  readonly glue: Glue;
  readonly hw: number;
  readonly W: number;
  readonly tol: number;
  readonly t: PenaltyTerms;
}

/** TeX's classes as numbers: very loose 0, loose 1, decent 2, tight 3. */
function ownClass(r: number, b: number): number {
  if (r < 0) return b > 12 ? 3 : 2;
  if (b <= 12) return 2;
  return b < 100 ? 1 : 0;
}

/** One line's badness part and class, or null when it is not allowed. */
function ownLine(p: Para, from: number, to: number): { d: number; cls: number; natural: number } | null {
  const n = p.widths.length;
  let natural = 0;
  let spaces = 0;
  for (let k = from; k < to; k++) natural += p.widths[k];
  for (let k = from + 1; k < to; k++) if (!p.hyph[k]) spaces++;
  natural += spaces * p.glue.width;
  if (to < n && p.hyph[to]) natural += p.hw;
  const room = p.W - natural;
  let r: number;
  let b: number;
  if (room === 0) {
    r = 0;
    b = 0;
  } else if (room > 0) {
    if (to === n) {
      r = 0;
      b = 0;
    } else if (spaces === 0) {
      r = Infinity;
      b = 10000;
    } else {
      r = room / (spaces * p.glue.stretch);
      b = Math.min(10000, Math.floor(100 * r * r * r + 0.5));
    }
  } else {
    if (spaces === 0) return null;
    r = room / (spaces * p.glue.shrink);
    if (r < -1) return null;
    b = Math.min(10000, Math.floor(-100 * r * r * r + 0.5));
  }
  if (b > p.tol) return null;
  return { d: (10 + b) * (10 + b), cls: ownClass(r, b), natural };
}

/** The total of one answer (the ends of every line, the last being n), or null when a line is not allowed. */
function ownTotal(p: Para, ends: number[]): number | null {
  const n = p.widths.length;
  let total = 0;
  let from = 0;
  let prevCls = 2;
  for (const to of ends) {
    const l = ownLine(p, from, to);
    if (!l) return null;
    const endsH = to < n && p.hyph[to];
    const afterH = from > 0 && p.hyph[from];
    total += l.d;
    if (endsH) total += p.t.hyphen * p.t.hyphen;
    if (endsH && afterH) total += p.t.doubleHyphen;
    if (to === n && afterH) total += p.t.finalHyphen;
    if (Math.abs(l.cls - prevCls) > 1) total += p.t.fitness;
    if (to === n && 4 * l.natural < p.W) total += p.t.shortLast;
    prevCls = l.cls;
    from = to;
  }
  return total;
}

/** Every answer tried one by one. */
function exhaustive(p: Para): number | null {
  const n = p.widths.length;
  let best: number | null = null;
  for (let mask = 0; mask < 2 ** (n - 1); mask++) {
    const ends: number[] = [];
    for (let k = 1; k < n; k++) if (mask & (1 << (k - 1))) ends.push(k);
    ends.push(n);
    const t = ownTotal(p, ends);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

const asLevel = (p: Para) => level(p.widths, p.hyph.flatMap((h, k) => (h ? [k] : [])), p.W, p.tol, p.t, p.glue, p.hw);

/** A random paragraph: up to 14 break positions, about a third of them hyphenation points. */
function randomPara(rnd: () => number): Para {
  const n = intBetween(rnd, 1, 15);
  const widths = Array.from({ length: n }, () => intBetween(rnd, 3, 50));
  const hyph = Array.from({ length: n + 1 }, (_, k) => k > 0 && k < n && rnd() < 0.35);
  const gw = intBetween(rnd, 5, 15);
  // Mostly glue that shrinks by at most its width (every shipped level's), sometimes by more (R2.1-1).
  const shrink = rnd() < 0.3 ? intBetween(rnd, gw + 1, 4 * gw) : intBetween(rnd, 1, gw);
  const glue = { width: gw, stretch: intBetween(rnd, 3, 15), shrink };
  const pick = (tex: number) => [tex, 0, intBetween(rnd, 1, 2 * tex)][intBetween(rnd, 0, 2)];
  const t: PenaltyTerms = { hyphen: pick(50), doubleHyphen: pick(10000), finalHyphen: pick(5000), fitness: pick(10000), shortLast: pick(2500) };
  return { widths, hyph, glue, hw: intBetween(rnd, 2, 12), W: intBetween(rnd, 40, 150), tol: [50, 100, 200, 1000, 10000][intBetween(rnd, 0, 4)], t };
}

/** Whether the paragraph has a line that is too long but a longer line to the same end is allowed (the test's own arithmetic). */
function tooLongThenAllowed(p: Para): boolean {
  const n = p.widths.length;
  for (let j = 1; j <= n; j++) {
    let seenTooLong = false;
    for (let i = j - 1; i >= 0; i--) {
      const l = ownLine(p, i, j);
      if (l && seenTooLong) return true;
      if (!l) {
        // too long when it would have to shrink: room below 0
        let natural = 0;
        for (let k = i; k < j; k++) natural += p.widths[k];
        for (let k = i + 1; k < j; k++) if (!p.hyph[k]) natural += p.glue.width;
        if (j < n && p.hyph[j]) natural += p.hw;
        if (natural > p.W) seenTooLong = true;
      }
    }
  }
  return false;
}

describe('AC-56: the optimum with penalty terms equals an exhaustive search', () => {
  it('agrees on 500 seeded random paragraphs with hyphenation points, some with no allowed answer', () => {
    const rnd = seeded(20261229);
    let none = 0;
    let some = 0;
    let hyphenated = 0;
    let wide = 0;
    let termsOn = 0;
    for (let t = 0; t < 500; t++) {
      const p = randomPara(rnd);
      const l = asLevel(p);
      const want = exhaustive(p);
      const got = optimum(l);
      if (p.glue.shrink > p.glue.width && tooLongThenAllowed(p)) wide++;
      if (want === null) {
        expect(got).toBeNull();
        none++;
        continue;
      }
      some++;
      expect(got?.total).toBe(want);
      const s = score(l, got?.answer);
      expect(s.ok && s.total).toBe(want);
      if (s.ok && s.lines.some((x) => x.hyphen)) hyphenated++;
      if (s.ok && s.lines.some((x) => x.terms.some((term) => term.term !== 'hyphen'))) termsOn++;
    }
    expect(none).toBeGreaterThan(20);
    expect(some).toBeGreaterThan(200);
    // The optimum often ends lines at hyphenation points and pays terms besides the hyphen's, and the generator
    // draws paragraphs where a line too long to the same end is followed by an allowed longer one (R2.1-1).
    expect(hyphenated).toBeGreaterThan(50);
    expect(termsOn).toBeGreaterThan(50);
    expect(wide).toBeGreaterThan(5);
  });

  it('agrees on the line costs too: the scorer sums its lines, each line its badness part and its terms', () => {
    const rnd = seeded(4242);
    for (let t = 0; t < 300; t++) {
      const p = randomPara(rnd);
      const l = asLevel(p);
      const n = p.widths.length;
      const answer = Array.from({ length: n - 1 }, (_, i) => i + 1).filter(() => rnd() < 0.4);
      const s = score(l, answer);
      const own = ownTotal(p, [...answer, n]);
      if (own === null) expect(s.ok).toBe(false);
      else {
        expect(s.ok && s.total).toBe(own);
        if (s.ok) for (const line of s.lines) expect(line.cost).toBe(line.terms.reduce((a, x) => a + x.amount, line.demerits));
      }
    }
  });
});

describe('AC-56: looking one line back matters', () => {
  /** A dynamic program over positions only, which never looks at the line before: the per-line terms it can see, no join terms. */
  function positionOnly(l: PenaltyLevel, keep: { fitness: boolean; hyphenJoin: boolean }): number[] | null {
    const n = l.words.length;
    const best = new Array<number>(n + 1).fill(Infinity);
    const from = new Array<number>(n + 1).fill(-1);
    best[0] = 0;
    for (let j = 1; j <= n; j++)
      for (let i = 0; i < j; i++) {
        const line = lineOf(l, i, j, 0, 'decent');
        if (line.cost === Infinity || best[i] === Infinity) continue;
        let c = line.demerits;
        for (const term of line.terms) {
          if (term.term === 'fitness' && !keep.fitness) continue; // counted against "decent", not the real line before
          if ((term.term === 'doubleHyphen' || term.term === 'finalHyphen') && !keep.hyphenJoin) continue;
          c += term.amount;
        }
        if (best[i] + c < best[j]) {
          best[j] = best[i] + c;
          from[j] = i;
        }
      }
    if (best[n] === Infinity) return null;
    const answer: number[] = [];
    for (let j = from[n]; j > 0; j = from[j]) answer.unshift(j);
    return answer;
  }
  const realTotal = (l: PenaltyLevel, a: number[] | null) => {
    const s = score(l, a);
    return s.ok ? s.total : Infinity;
  };

  it('ignoring the previous line’s fitness class gives a worse total than the module’s optimum', () => {
    // Found by a seeded search and kept as fixtures. Judged line by line after a decent line, or with the fitness
    // term left out, the cheapest lines put a very loose line next to a tight one and pay 10,000.
    const plain = level([24, 12, 13, 21, 22, 5], [], 60, 1000, { ...NONE, fitness: 10000 });
    expect(optimum(plain)).toEqual({ total: 10610, answer: [3] });
    for (const fitness of [true, false]) {
      const naive = positionOnly(plain, { fitness, hyphenJoin: true });
      expect(naive).toEqual([3, 5]);
      expect(realTotal(plain, naive)).toBe(18925);
      expect(linesOf(plain, naive ?? []).some((x) => x.terms.some((t) => t.term === 'fitness'))).toBe(true);
    }
    // The same with hyphenation points in play.
    const hy = level([13, 20, 25, 15, 22, 9, 8, 8], [2, 4, 7], 60, 1000, { ...NONE, hyphen: 50, fitness: 10000 });
    expect(optimum(hy)?.total).toBe(71693);
    expect(realTotal(hy, positionOnly(hy, { fitness: true, hyphenJoin: true }))).toBe(80860);
  });

  it('ignoring whether the previous line ended at a hyphen gives a worse total than the module’s optimum', () => {
    // Judged alone, the second of two hyphenated lines does not know the first one was: it pays 10,000 more.
    const two = level([14, 15, 8, 21, 23, 10], [3, 5], 60, 1000, { ...NONE, hyphen: 50, doubleHyphen: 10000 });
    const naive = positionOnly(two, { fitness: true, hyphenJoin: false });
    expect(optimum(two)).toEqual({ total: 6321, answer: [3] });
    expect(naive).toEqual([3, 5]);
    expect(realTotal(two, naive)).toBe(15321);
    expect(linesOf(two, naive ?? []).some((x) => x.terms.some((t) => t.term === 'doubleHyphen'))).toBe(true);
    // And the hyphen before the last line: judged alone, the last line does not know it follows a hyphen.
    const fin = level([21, 22, 11, 33, 18], [2, 4], 60, 1000, { ...NONE, hyphen: 10, finalHyphen: 5000 });
    const naiveF = positionOnly(fin, { fitness: true, hyphenJoin: false });
    expect(optimum(fin)).toEqual({ total: 3821, answer: [3] });
    expect(naiveF).toEqual([2, 4]);
    expect(realTotal(fin, naiveF)).toBe(5590);
    expect(linesOf(fin, naiveF ?? []).some((x) => x.terms.some((t) => t.term === 'finalHyphen'))).toBe(true);
  });
});

describe('the five terms, pinned', () => {
  // Parts 30 | 20 (a hyphenation point between) | 25 | 10; spaces at 2 and 3; hyphen 4 wide; W 60.
  const l = level([30, 20, 25, 10], [1], 60, 10000);

  it('a line ending at a hyphenation point counts the hyphen in its width and adds 50 squared', () => {
    const line = lineOf(l, 0, 1, 0);
    expect(isHyphenPoint(l, 1)).toBe(true);
    expect(isHyphenPoint(l, 2)).toBe(false);
    expect(line.natural).toBe(34);
    expect(naturalWidth(l, 0, 2)).toBe(50); // no space inside a word
    expect(line.hyphen).toBe(true);
    expect(line.terms).toContainEqual({ term: 'hyphen', amount: 2500 });
    expect(lineOf({ ...l, terms: { ...TEX_TERMS, hyphen: 30 } }, 0, 1, 0).terms).toContainEqual({ term: 'hyphen', amount: 900 });
    expect(lineOf({ ...l, terms: { ...TEX_TERMS, hyphen: 0 } }, 0, 1, 0).terms.map((t) => t.term)).not.toContain('hyphen');
  });

  it('two hyphenated lines in a row add 10,000 to the second; a hyphen before the last line adds 5,000 to it', () => {
    const two = level([30, 20, 25, 10, 15], [1, 2], 60, 10000, { ...TEX_TERMS, fitness: 0 });
    const lines = linesOf(two, [1, 2]);
    expect(lines[0].terms.map((t) => t.term)).toEqual(['hyphen']);
    expect(lines[1].terms).toEqual(expect.arrayContaining([{ term: 'hyphen', amount: 2500 }, { term: 'doubleHyphen', amount: 10000 }]));
    const fin = linesOf({ ...l, terms: { ...TEX_TERMS, fitness: 0 } }, [1]);
    expect(fin[1].terms).toContainEqual({ term: 'finalHyphen', amount: 5000 });
    expect(linesOf(l, [2])[1].terms.map((t) => t.term)).not.toContain('finalHyphen');
  });

  it('neighbours more than one class apart add 10,000; the line before the first counts as decent', () => {
    // A line with no space that does not fill the column has badness 10,000: very loose. After a very loose line
    // it pays nothing; after a decent one (or as the first line) 10,000.
    expect(lineOf(l, 0, 1, 0, 'very loose').terms.map((t) => t.term)).toEqual(['hyphen']);
    expect(lineOf(l, 0, 1, 0).terms.map((t) => t.term)).toEqual(['hyphen', 'fitness']);
    const base = level([40, 40, 5], [], 100, 10000, TEX_TERMS, { width: 10, stretch: 10, shrink: 5 });
    // natural 90: at W 100 r = 1, badness 100, very loose; at W 95 loose (13); at 85 tight (100); at 90 decent.
    const at = (W: number, prev: Parameters<typeof lineOf>[4]) => lineOf({ ...base, width: W }, 0, 2, 0, prev);
    expect(at(100, 'decent').terms).toContainEqual({ term: 'fitness', amount: 10000 }); // first line very loose
    expect(at(95, 'decent').terms).toEqual([]); // loose after decent: one apart
    expect(at(85, 'loose').terms).toContainEqual({ term: 'fitness', amount: 10000 }); // tight after loose
    expect(at(85, 'decent').terms).toEqual([]);
    expect(at(100, 'loose').terms).toEqual([]);
    expect(at(100, 'tight').fitness).toBe('very loose');
  });

  it('a last line narrower than a quarter of W adds 2,500; exactly a quarter does not', () => {
    const s = level([40, 40, 15], [], 60, 10000);
    expect(lineOf({ ...s, width: 61 }, 2, 3, 1).terms).toContainEqual({ term: 'shortLast', amount: 2500 });
    expect(lineOf({ ...s, width: 60 }, 2, 3, 1).terms.map((t) => t.term)).not.toContain('shortLast'); // 15 x 4 = 60
    expect(lineOf({ ...s, width: 59 }, 2, 3, 1).terms.map((t) => t.term)).not.toContain('shortLast');
    expect(lineOf({ ...s, width: 61 }, 0, 1, 0).terms.map((t) => t.term)).not.toContain('shortLast'); // not the last line
  });

  it('terms add to an allowed line only; a line that is not allowed costs Infinity whatever its terms', () => {
    const tight = lineOf({ ...l, width: 20 }, 0, 1, 0);
    expect(tight.state).toBe('over');
    expect(tight.cost).toBe(Infinity);
  });
});

describe('the scorer, the table, greedy and the early stop', () => {
  const l = level([30, 20, 25, 10, 18, 22], [1, 4], 60, 1000);

  it('refuses answers that are not ascending positions inside the paragraph', () => {
    for (const bad of [[0], [6], [2, 2], [3, 1], [1.5], 'x', null]) {
      expect(isWellFormed(l, bad)).toBe(false);
      expect(score(l, bad)).toEqual({ ok: false, reason: 'bad_answer' });
    }
    expect(score({ ...l, tolerance: 0 }, [1, 3])).toMatchObject({ ok: false, reason: 'not_allowed' });
  });

  it('the table: following “from” back gives the optimum, each row’s total is the scorer’s along its path', () => {
    const t = table(l);
    const o = optimum(l);
    expect(t?.total).toBe(o?.total);
    expect(t?.answer).toEqual(o?.answer);
    for (const row of t?.rows ?? []) {
      const best = row.candidates.filter((c) => c.best);
      expect(best).toHaveLength(1);
      expect(best[0].total).toBe(row.total);
      expect(best[0].line.fitness).toBe(row.fitness);
      expect(row.hyphen).toBe(isHyphenPoint(l, row.position));
    }
    expect(table(level([100], [], 60, 1000))).toBeNull();
  });

  it('greedy takes the furthest position, hyphenation points included, at which the line fits with its hyphen', () => {
    // 30 + 20 = 50 at position 2 (a space follows); position 3: 50 + 10 + 25 = 85, too long. So [2]; then 25 10 18 = 73? no:
    // from 2: 25 at 3, 25 + 10 + 10 = 45 at 4 (+ hyphen 4 = 49), 45 + 18 = 63 at 5: too long. So 4. Then 18 + 10 + 22 = 50.
    expect(greedy(l)).toEqual([2, 4]);
    // The furthest that fits, not the first that does not: with a wide hyphen, the line to the hyphenation point 2
    // (40 + 2 + 9 = 51) does not fit, but the line to the space at 3 (40 + 2 + 3 = 45) does.
    const odd = level([40, 2, 3, 30], [1, 2], 50, 1000, TEX_TERMS, GLUE, 9);
    expect(naturalWidth(odd, 0, 2)).toBe(51);
    expect(greedy(odd)).toEqual([3]);
    expect(greedy(level([70, 5], [], 60, 1000))).toBeNull();
    expect(greedy(level([20, 20], [], 60, 1000))).toEqual([]);
  });

  it('stops early for glue that shrinks by no more than its width, and never for glue that shrinks by more (R2.1-1)', () => {
    const over = lineOf({ ...l, width: 30 }, 0, 3, 0);
    expect(over.state).toBe('over');
    expect(tooLongFromHere({ ...l, width: 30 }, over)).toBe(true);
    expect(tooLongFromHere({ ...l, width: 30, glue: { width: 10, stretch: 10, shrink: 10 } }, over)).toBe(true);
    expect(tooLongFromHere({ ...l, width: 30, glue: { width: 10, stretch: 10, shrink: 11 } }, over)).toBe(false);
    expect(tooLongFromHere(l, lineOf(l, 0, 2, 0))).toBe(false);
  });
});

describe('the module’s own state space and its tie rule (R4.1-1, R4.1-2)', () => {
  it('keeps one state per position and fitness class: a cheaper looser row does not hide the one on the best path (R4.1-1)', () => {
    // Reviewer's fixture (review-m4-r1.md, R4.1-1). At position 5 the very loose row (13,124, from [3]) is cheaper than
    // the tight one (21,325), but the decent last line after a very loose line pays 10,000, so a program that keeps one
    // state per position sets [3, 5] = 23,224, where the optimum is [2, 5] = 21,425.
    const l = level([23, 20, 7, 39, 7, 10, 9], [2], 66, 200);
    expect(optimum(l)).toEqual({ total: 21425, answer: [2, 5] });
    expect(score(l, [3, 5])).toMatchObject({ ok: true, total: 23224 });
    const rows = table(l)?.rows.filter((r) => r.position === 5) ?? [];
    expect(rows.find((r) => r.fitness === 'very loose')).toMatchObject({ total: 13124, onPath: false });
    expect(rows.find((r) => r.fitness === 'tight')).toMatchObject({ total: 21325, onPath: true });
  });

  it('among equal totals the earliest start wins, in the optimum and in the row’s “from” (R4.1-2, D-103)', () => {
    // [3] and [4] both total 1,124; the earlier start of the last line, position 3, wins.
    const l = level([9, 13, 11, 11, 9, 7], [], 65, 10000, { ...NONE, hyphen: 50 });
    expect(score(l, [3])).toMatchObject({ ok: true, total: 1124 });
    expect(score(l, [4])).toMatchObject({ ok: true, total: 1124 });
    expect(optimum(l)).toEqual({ total: 1124, answer: [3] });
    const end = table(l)?.rows.find((r) => r.position === 6 && r.onPath);
    expect(end?.from).toBe(3);
    expect(end?.candidates.filter((c) => c.total === 1124).map((c) => [c.from, c.best])).toEqual([
      [4, false],
      [3, true],
    ]);
  });

  it('among equal totals from one start, the loosest class before it wins (R4.1-2, D-103)', () => {
    // The row (4, very loose) is reached from position 3 after a decent line and after a very loose one at the same
    // total, 200,400,321; the very loose one is kept.
    const l = level([7, 11, 7, 19, 27, 15], [], 30, 10000, { ...NONE, hyphen: 50 });
    const row = table(l)?.rows.find((r) => r.position === 4 && r.fitness === 'very loose');
    expect(row).toMatchObject({ from: 3, fromFitness: 'very loose', total: 200400321 });
    const tied = row?.candidates.filter((c) => c.total === 200400321).map((c) => [c.fromFitness, c.best]);
    expect(tied).toEqual([
      ['decent', false],
      ['very loose', true],
    ]);
  });
});
