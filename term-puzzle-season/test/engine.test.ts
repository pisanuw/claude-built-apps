/**
 * AC-9: the library suite, run over every registered puzzle (M1 has p01; AC-28 adds p02 and p03 and AC-40 p04 to p06
 * to the same loop), the registry's fields (AC-28, the fields of AC-41) and the purity scan of the engine's files with
 * the TypeScript parser.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { LIBRARY, puzzleByKey } from '../src/engine';
import { makeRng } from '../src/engine/rng';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const SEEDS = Array.from({ length: 1000 }, (_, i) => 1 + ((i * 2_654_435_761) % 2_147_483_647));

// The SHA-256 of generate(seed).input for five fixed seeds: a change of the engine shows here.
const PINNED: Record<string, Record<number, string>> = {
  p01: {
    1: '4b54e4b243ad3d26187f7f1e0ac63269c296241cfdbc30af05ec75be995d7da0',
    42: 'f881578cb00e773ad0ee6937ffe42b6cd1c92cfb72980d1873c0b26543313be2',
    2024: '1c7b88683559dc20a977dff9350749f2725e7ae609ff853fd35aadcf568d50d7',
    1_000_000: 'e384b9b6566324ae6d0d3871de3e78f907a0a03096f1f9f1d8d204e16b2b88d0',
    2_147_483_647: '1975c35e9173b00a1bea002df85d0be74ff2d1f27b710b659ce5bc699a831270',
  },
  p02: {
    1: '9cbb3f237e01fe98dcb34a2d802a379d6b54a098e0b29a327e9847d04210fa5c',
    42: '4c719839e68bae40bb5d1fc0cf340cb5c604dd044791a6196b43b82540e4c5a5',
    2024: '97fe524c8a72a4cc139a432b68afdcfda82ba02853814ac0f27af9e59eafca82',
    1_000_000: '4d3be2428c9bae4142cd673822c6037bc36a8496672c0a17aef003bc3cba657c',
    2_147_483_647: '32b7afdd4280f2d9b91843c78652feed3cd283e3d58ac66a637a0dafce1e1da2',
  },
  p03: {
    1: '9ce12a0393241c89642079b52db3b457de947725e394ee7e708879df33027daf',
    42: 'f0b867cf58268a680c7cb54eae053f0046860c34425f765a15cc7ae8bf135492',
    2024: '49637086fe71513041714340424586a8b32ab718b0496ab6cd0c92d35c9030f6',
    1_000_000: 'c7b7044d9b1050efa105e5d6678a7e878f3bfa89171fa6f31aaa02205bdedc07',
    2_147_483_647: '4004ad5ff87f6262e5d35f0cb59bf46499316a3f4ace26191b19bcfd8f451b70',
  },
  p04: {
    1: '4ee0a4c57903536569e72572014787ca3fdff908be2cd84de268fbd4ccbcb9b8',
    42: 'db738c7a8b1707447579e4f18638f7e4d9ce378915ac72c0b27b02dd2f6fa162',
    2024: 'c60b65efe9aae56ac09cbe5ddee153ac1df3fe93c80350019e01f9136c91588b',
    1_000_000: '75b869e48323babf244133e1b12cc483f6a98eeae0871bd0c809fbd544e4085f',
    2_147_483_647: '7ce37a4f62da2a822edda9a8479871ac9dc230be6314f8bf7e8bb8063b30ce44',
  },
  p05: {
    1: '1f4b79d48db8e96f46e0b42b4a6a27358a0728601491f52578196014cd967065',
    42: 'db7e85fa1a8cdc78fb72a52e9d979a8b824e89df4dccfc19d1e92c5fcd0b3a19',
    2024: '934784004bb6222294218e36484f1888dea7a2a0bb4eb394631ba7b79cddcb80',
    1_000_000: '5930479fcb6c1b9013e9409b79be478dcb101d1bed727d02122516d8ef3ae982',
    2_147_483_647: 'df5ac2695be6d0bd56f6847828d175e72f3d528894aed1fcc9497002c25d5930',
  },
  p06: {
    1: '351e6265f7c8e26dc09d152a784ca92122682fa6aa715360bef7469b30912ae5',
    42: '75ec0a4c53d387d84c519f4370525e9f00f41f0e837a99c0d698058ecbad23b4',
    2024: '7ab48f6073e76bd592eb8281d09e9475df703215d785f066882f122a2836af7a',
    1_000_000: '1ba9ca3caeb457380c7a1e3af62e5a4fbd6248c84467f55e7e79ec3d86bbf698',
    2_147_483_647: 'b9852a708175a25153f75307659820fe6d92803c4e996c9b5307fe0032485985',
  },
};

describe('AC-9: the engine is pure integer code', () => {
  const dir = path.join('src', 'engine');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));

  /** Every identifier use of a banned global, in code (not strings or comments), as "file: name". */
  function banned(file: string, text: string): string[] {
    const src = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
    const found: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isIdentifier(node) && ['Date', 'Intl', 'performance'].includes(node.text)) found.push(`${file}: ${node.text}`);
      if (ts.isPropertyAccessExpression(node) && node.expression.getText(src) === 'Math' && node.name.text === 'random') found.push(`${file}: Math.random`);
      if (ts.isElementAccessExpression(node) && node.expression.getText(src) === 'Math') found.push(`${file}: Math[...]`);
      ts.forEachChild(node, visit);
    };
    visit(src);
    return found;
  }

  it('no engine file uses Math.random, Date, Intl or performance in code', () => {
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const f of files) expect(banned(f, fs.readFileSync(path.join(dir, f), 'utf8'))).toEqual([]);
  });

  it('the scan finds them in code and not in strings or comments', () => {
    expect(banned('x.ts', `// Math.random Date\nconst s = "Intl performance Date";\nconst x = Math.random();\nconst d = new Date();\nconst i = Intl.DateTimeFormat;\nconst p = performance.now();\nconst q = Math['random'];`)).toEqual([
      'x.ts: Math.random',
      'x.ts: Date',
      'x.ts: Intl',
      'x.ts: performance',
      'x.ts: Math[...]',
    ]);
  });

  it('the generator is a 32-bit integer sequence fixed by its seed, and int() stays in range', () => {
    const a = makeRng(7);
    const b = makeRng(7);
    const xs = Array.from({ length: 100 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 100 }, () => b.next()));
    expect(xs.every((x) => Number.isInteger(x) && x >= 0 && x < 2 ** 32)).toBe(true);
    const r = makeRng(9);
    const vs = Array.from({ length: 5000 }, () => r.int(3, 5));
    expect(new Set(vs)).toEqual(new Set([3, 4, 5]));
    expect(makeRng(1).next()).not.toBe(makeRng(2).next());
  });
});

for (const puzzle of LIBRARY) {
  describe(`AC-9: the library suite for ${puzzle.id} (${puzzle.title})`, () => {
    const runs = SEEDS.map((seed) => ({ seed, g: puzzle.generate(seed) }));

    it('generate(seed) twice gives identical { input, answers }', () => {
      for (const seed of SEEDS.slice(0, 50)) expect(puzzle.generate(seed)).toEqual(puzzle.generate(seed));
    });

    it('the SHA-256 of the input of 5 fixed seeds equals the pinned value', () => {
      const pinned = PINNED[puzzle.id];
      expect(pinned, `pin five seeds for ${puzzle.id}`).toBeDefined();
      for (const [seed, hash] of Object.entries(pinned)) expect(sha(puzzle.generate(Number(seed)).input), `seed ${seed}`).toBe(hash);
    });

    it('solve(input), reading only the input text, gives the same answers as generate for 1,000 seeds', () => {
      for (const { seed, g } of runs) expect(puzzle.solve(g.input), `seed ${seed}`).toEqual(g.answers);
      expect(puzzle.solve(puzzle.example.input)).toEqual(puzzle.example.answers);
    });

    it('at least 990 of the 1,000 inputs are distinct and each stage has at least 500 distinct answers', () => {
      expect(new Set(runs.map((r) => r.g.input)).size).toBeGreaterThanOrEqual(990);
      for (let stage = 0; stage < puzzle.stages.length; stage++) {
        expect(new Set(runs.map((r) => r.g.answers[stage])).size, `stage ${stage + 1}`).toBeGreaterThanOrEqual(500);
      }
    });

    it('no single answer of a stage is shared by more than 20 of the 1,000 seeds (spec review S2-2)', () => {
      for (let stage = 0; stage < puzzle.stages.length; stage++) {
        const count = new Map<string, number>();
        for (const r of runs) count.set(r.g.answers[stage], (count.get(r.g.answers[stage]) ?? 0) + 1);
        expect(Math.max(...count.values()), `stage ${stage + 1}`).toBeLessThanOrEqual(20);
      }
    });

    it('the two answers of one input are equal for at most 20 of 20,000 seeds (review R4.1-1)', { timeout: 60_000 }, () => {
      // A player who types their stage 1 answer again at stage 2 is right that often. The 1,000 seeds above, then
      // 19,000 more of the same sequence.
      let equal = 0;
      for (let i = 0; i < 20_000; i++) {
        const g = i < 1000 ? runs[i].g : puzzle.generate(1 + ((i * 2_654_435_761) % 2_147_483_647));
        if (g.answers.length > 1 && g.answers[0] === g.answers[1]) equal += 1;
      }
      expect(equal).toBeLessThanOrEqual(20);
    });

    it("inputs stay within the puzzle's size limit, and each answer is an integer or a short lower-case word", () => {
      for (const { g } of runs) {
        expect(new TextEncoder().encode(g.input).length).toBeLessThanOrEqual(puzzle.maxInput.bytes);
        expect(g.input.split('\n').filter((l) => l !== '').length).toBeLessThanOrEqual(puzzle.maxInput.lines);
        expect(g.answers).toHaveLength(puzzle.stages.length);
        for (const a of g.answers) expect(a).toMatch(/^(-?[1-9][0-9]*|0|[a-z]{1,20})$/);
      }
    });

    it('a statement never calls a stage a "part" and avoids the words AC-41 lists', () => {
      for (const s of puzzle.stages) {
        expect(s.statement.split(/\s+/).length).toBeLessThanOrEqual(250);
        expect(s.statement).not.toMatch(/\b(part|advent|aoc|price|pay|payment|waitlist)\b/i);
      }
    });
  });
}

describe('AC-28, AC-40 and AC-41: the registry lists p01 to p06 with the fields of AC-41', () => {
  const LEVEL_LIMIT = { 1: { lines: 15, bytes: 1024 }, 2: { lines: 100, bytes: 10_240 }, 3: { lines: 10_000, bytes: 102_400 } } as const;

  it('holds six puzzles, p01 to p06, in order, at levels 1, 1, 2, 2, 3 and 3, with distinct ids and titles (AC-40)', () => {
    expect(LIBRARY.map((p) => [p.id, p.title, p.level])).toEqual([
      ['p01', 'Lantern Row', 1],
      ['p02', 'Bakery Queue', 1],
      ['p03', 'Seed Trays', 2],
      ['p04', 'Postcard Swaps', 2],
      ['p05', 'Stepping Stones', 3],
      ['p06', 'Vault Clock', 3],
    ]);
    expect(new Set(LIBRARY.map((p) => p.title)).size).toBe(6);
  });

  for (const p of LIBRARY) {
    it(`${p.id}: a blurb of one sentence, concepts, two stage statements, an example shown in the statement, a size within its level, and a three-part originality note`, () => {
      expect(p.blurb).toMatch(/^[A-Z][^.!?]*[.!?]$/);
      expect(p.concepts.length).toBeGreaterThanOrEqual(2);
      for (const c of p.concepts) expect(c).toMatch(/^[a-z][a-z ]+$/);
      expect(p.stages).toHaveLength(2);
      expect(p.solve(p.example.input)).toEqual(p.example.answers);
      // The example's input and both answers are in the statements, so the player sees them worked through.
      const firstLine = p.example.input.split('\n')[0].split(/\s+/)[0];
      expect(p.stages[0].statement).toContain(firstLine);
      p.example.answers.forEach((a, i) => expect(p.stages[i].statement, `stage ${i + 1}`).toContain(a));
      expect(p.maxInput.lines).toBeLessThanOrEqual(LEVEL_LIMIT[p.level].lines);
      expect(p.maxInput.bytes).toBeLessThanOrEqual(LEVEL_LIMIT[p.level].bytes);
      for (const part of [p.originality.what, p.originality.nearest, p.originality.differs]) expect(part.trim().length).toBeGreaterThan(20);
      const all = [p.blurb, ...p.stages.map((s) => s.statement), p.example.input].join(' ');
      expect(all).not.toMatch(/\b(advent|aoc|price|pay|payment|waitlist|part 1|part 2)\b/i);
    });
  }
});

describe('the registry', () => {
  it('finds a puzzle by key and nothing for an unknown key', () => {
    expect(puzzleByKey('p01')?.title).toBe('Lantern Row');
    expect(puzzleByKey('p03')?.title).toBe('Seed Trays');
    expect(puzzleByKey('nope')).toBeNull();
    expect(puzzleByKey(null)).toBeNull();
  });

  it("p01's solver refuses an input that is not a line of numbers", () => {
    expect(() => puzzleByKey('p01')!.solve('1 2')).toThrow(/not a line of numbers/);
    expect(() => puzzleByKey('p01')!.solve('1 two 3')).toThrow(/not a line of numbers/);
  });

  it("p02's and p03's solvers refuse input of the wrong shape", () => {
    expect(() => puzzleByKey('p02')!.solve('')).toThrow(/empty/);
    expect(() => puzzleByKey('p02')!.solve('Ada five\n')).toThrow(/name and a number/);
    expect(() => puzzleByKey('p03')!.solve('123\n45\n')).toThrow(/grid of digits/);
    expect(() => puzzleByKey('p03')!.solve('120\n456\n')).toThrow(/grid of digits/);
  });

  it("p04's, p05's and p06's solvers refuse input of the wrong shape", () => {
    expect(() => puzzleByKey('p04')!.solve('')).toThrow(/no swaps/);
    expect(() => puzzleByKey('p04')!.solve('p1 q2\n')).toThrow(/two names/);
    expect(() => puzzleByKey('p04')!.solve('p1 p02\n')).toThrow(/two names/);
    expect(() => puzzleByKey('p05')!.solve('7\n')).toThrow(/line of costs/);
    expect(() => puzzleByKey('p05')!.solve('7 -3 4\n')).toThrow(/line of costs/);
    expect(() => puzzleByKey('p06')!.solve('5 3 16\n')).toThrow(/four numbers/);
    expect(() => puzzleByKey('p06')!.solve('5 3 0 1\n')).toThrow(/four numbers/);
    expect(() => puzzleByKey('p06')!.solve('5 3 100001 1\n')).toThrow(/four numbers/);
  });

  it('p04 counts a pair written twice once, p05 counts the costly stones in stage 1 and none in stage 2, p06 finds a loop after a tail', () => {
    // p1 and p2 swapped twice: each still has exactly one partner. The cluster p1, p2 (sum 3) is the only one.
    expect(puzzleByKey('p04')!.solve('p1 p2\np2 p1\n')).toEqual(['3', '3']);
    // A cluster of two (p4, p9) and one of two (p1, p50): the tie goes to the one holding p1.
    expect(puzzleByKey('p04')!.solve('p4 p9\np50 p1\n')).toEqual(['64', '51']);
    // Every way across meets the 95s: stage 2 is 0, and stage 1 still stands on the cheapest stones.
    expect(puzzleByKey('p05')!.solve('1 95 95 95 1\n')).toEqual(['97', '0']);
    expect(puzzleByKey('p05')!.solve('91 1\n')).toEqual(['92', '0']);
    // a = 2, c = 0, m = 8, start 1: 1, 2, 4, 0, 0, ... a tail of three, then 0 for ever.
    expect(puzzleByKey('p06')!.solve('2 0 8 1\n')).toEqual(['0', '0']);
    // a = 3, c = 1, m = 10, start 0: 0, 1, 4, 3, 0, ... a loop of four through the start; 1000 and 10^12 are multiples of 4.
    expect(puzzleByKey('p06')!.solve('3 1 10 0\n')).toEqual(['0', '0']);
    expect(puzzleByKey('p06')!.solve('3 1 10 1\n')).toEqual(['1', '1']);
    // Review R4.1-1: seed 12's first dial (1320 44037 95000 7305: a tail of 4, a loop of 9, which divides 10^12 - 1000)
    // shows 37677 after both counts, so the generator draws another; the first dial is still solved as it is.
    expect(puzzleByKey('p06')!.solve('1320 44037 95000 7305\n')).toEqual(['37677', '37677']);
    const twelve = puzzleByKey('p06')!.generate(12);
    expect(twelve.input).not.toBe('1320 44037 95000 7305\n');
    expect(twelve.answers[0]).not.toBe(twelve.answers[1]);
    expect(puzzleByKey('p06')!.solve(twelve.input)).toEqual(twelve.answers);
    // Values at or above m are read modulo m.
    expect(puzzleByKey('p06')!.solve('13 11 10 21\n')).toEqual(puzzleByKey('p06')!.solve('3 1 10 1\n'));
  });

  it("p02 serves equal orders in the order of arrival, and p03 counts a row's ties and skips single cells", () => {
    // Equal orders: the stable order keeps Ben before Cy, so the shortest-first total is the same either way.
    expect(puzzleByKey('p02')!.solve('Ada 9\nBen 3\nCy 3\n')).toEqual(['21', '9']);
    // Row 1 has two 9s (1x1x9 + 1x3x9 = 36); row 2's 7 (2x2x7 = 28). No two equal cells touch: stage 2 is 0.
    expect(puzzleByKey('p03')!.solve('919\n171\n')).toEqual(['64', '0']);
    // Stage 1: 1x2x2 + 1x3x2 + 2x1x3 + 3x1x3 + 3x2x3 = 43. Stage 2: the 2s (size 4 from row 1, column 2: 8) and the 3s
    // (size 3 from row 2, column 1: 6); the two 1s touch only at a corner.
    expect(puzzleByKey('p03')!.solve('122\n312\n332\n')).toEqual(['43', '14']);
  });
});
