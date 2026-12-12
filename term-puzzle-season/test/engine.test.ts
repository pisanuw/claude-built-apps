/**
 * AC-9: the library suite, run over every registered puzzle (M1 has p01; AC-28 and AC-40 add the others to the same
 * loop), and the purity scan of the engine's files with the TypeScript parser.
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

describe('the registry', () => {
  it('finds a puzzle by key and nothing for an unknown key', () => {
    expect(puzzleByKey('p01')?.title).toBe('Lantern Row');
    expect(puzzleByKey('nope')).toBeNull();
    expect(puzzleByKey(null)).toBeNull();
  });

  it("p01's solver refuses an input that is not a line of numbers", () => {
    expect(() => puzzleByKey('p01')!.solve('1 2')).toThrow(/not a line of numbers/);
    expect(() => puzzleByKey('p01')!.solve('1 two 3')).toThrow(/not a line of numbers/);
  });
});
