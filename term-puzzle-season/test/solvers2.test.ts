/**
 * AC-42: a second solver for every library puzzle, written differently from the reference in src/engine (its own
 * parsing, and another method: brute force, direct simulation, another graph walk or exact big-number arithmetic), run
 * on 200 seeds against `solve` and against `generate`'s answers; and the characters of every input (AC-42 asks it of
 * levels 1 and 2; the test holds all six to it, since none names any punctuation).
 */
import { describe, expect, it } from 'vitest';
import { LIBRARY, puzzleByKey } from '../src/engine';

/** 200 seeds from a fixed xorshift32 sequence, 1 to 2,147,483,647, different from the library suite's. */
const SEEDS: number[] = (() => {
  let x = 20261216;
  const out: number[] = [];
  while (out.length < 200) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    const s = x & 0x7fffffff;
    if (s >= 1) out.push(s);
  }
  return out;
})();

const numbersIn = (text: string): number[] => (text.match(/\d+/g) ?? []).map(Number);

/** p01: every neighbour pair compared by index, and each window of three summed from a running prefix. */
function p01(input: string): string[] {
  const v = numbersIn(input);
  const rising = v.reduce((sum, x, i) => (i > 0 && x > v[i - 1] ? sum + x : sum), 0);
  const prefix = [0];
  for (const x of v) prefix.push(prefix[prefix.length - 1] + x);
  let best = 0;
  for (let i = 3; i < prefix.length; i++) best = Math.max(best, prefix[i] - prefix[i - 3]);
  return [String(rising), String(best)];
}

/** p02: each customer's wait as the sum of every earlier order, and shortest-first by picking the smallest left each time. */
function p02(input: string): string[] {
  const minutes = input
    .trim()
    .split('\n')
    .map((l) => Number(l.trim().split(/\s+/)[1]));
  const waits = (order: number[]) => order.reduce((total, _m, i) => total + order.slice(0, i).reduce((a, b) => a + b, 0), 0);
  const left = minutes.map((m, i) => ({ m, i }));
  const sjf: number[] = [];
  while (left.length > 0) {
    let k = 0;
    for (let j = 1; j < left.length; j++) if (left[j].m < left[k].m || (left[j].m === left[k].m && left[j].i < left[k].i)) k = j;
    sjf.push(left[k].m);
    left.splice(k, 1);
  }
  return [String(waits(minutes)), String(waits(sjf))];
}

/** A small union-find over integer ids. */
function unionFind(n: number) {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  return { find, join };
}

/** p03: a cell is full when no cell of its row is larger; the patches by union-find, the top-left found as the least index. */
function p03(input: string): string[] {
  const grid = input
    .trim()
    .split('\n')
    .map((l) => l.trim().split('').map(Number));
  const rows = grid.length;
  const cols = grid[0].length;
  let s1 = 0;
  grid.forEach((row, r) => row.forEach((d, c) => (row.every((e) => e <= d) ? (s1 += (r + 1) * (c + 1) * d) : undefined)));
  const uf = unionFind(rows * cols);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && grid[r][c] === grid[r][c + 1]) uf.join(r * cols + c, r * cols + c + 1);
      if (r + 1 < rows && grid[r][c] === grid[r + 1][c]) uf.join(r * cols + c, (r + 1) * cols + c);
    }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < rows * cols; i++) groups.set(uf.find(i), [...(groups.get(uf.find(i)) ?? []), i]);
  let s2 = 0;
  for (const cells of groups.values()) {
    if (cells.length < 2) continue;
    const first = Math.min(...cells);
    s2 += cells.length * (Math.floor(first / cols) + 1) * ((first % cols) + 1);
  }
  return [String(s1), String(s2)];
}

/** p04: the people met on exactly one distinct pair; the circles by breadth-first search from each number in turn. */
function p04(input: string): string[] {
  const pairs = input
    .trim()
    .split('\n')
    .map((l) => numbersIn(l) as [number, number]);
  const edges = new Map<number, Set<number>>();
  for (const [a, b] of pairs) {
    edges.set(a, (edges.get(a) ?? new Set()).add(b));
    edges.set(b, (edges.get(b) ?? new Set()).add(a));
  }
  let s1 = 0;
  for (const [k, s] of edges) if (s.size === 1) s1 += k;
  const seen = new Set<number>();
  let best: number[] = [];
  for (const start of [...edges.keys()].sort((a, b) => a - b)) {
    if (seen.has(start)) continue;
    const circle = [start];
    seen.add(start);
    for (let i = 0; i < circle.length; i++)
      for (const n of edges.get(circle[i]) ?? [])
        if (!seen.has(n)) {
          seen.add(n);
          circle.push(n);
        }
    // Starts are taken in increasing order, so the first circle of the largest size has the lowest smallest number.
    if (circle.length > best.length) best = circle;
  }
  return [String(s1), String(best.reduce((a, b) => a + b, 0))];
}

/** p05: the cheapest crossing by Dijkstra over the stones; the safe crossings counted exactly with BigInt, top-down. */
function p05(input: string): string[] {
  const cost = numbersIn(input);
  const n = cost.length;
  const dist = new Array<number>(n).fill(Infinity);
  const done = new Array<boolean>(n).fill(false);
  dist[0] = cost[0];
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break;
    done[u] = true;
    for (let s = 1; s <= 3 && u + s < n; s++) dist[u + s] = Math.min(dist[u + s], dist[u] + cost[u + s]);
  }
  const memo = new Map<number, bigint>();
  const ways = (i: number): bigint => {
    if (cost[i] > 90) return 0n;
    if (i === n - 1) return 1n;
    const known = memo.get(i);
    if (known !== undefined) return known;
    let total = 0n;
    for (let s = 1; s <= 3 && i + s < n; s++) total += ways(i + s);
    memo.set(i, total);
    return total;
  };
  // From the last stone back, so the recursion never goes deeper than a few hundred calls.
  for (let i = n - 1; i >= 0; i--) ways(i);
  return [String(dist[n - 1]), String(ways(0) % 1_000_007n)];
}

/** p06: the affine map x -> a x + c composed with itself by repeated squaring, in BigInt: no loop, no cycle. */
function p06(input: string): string[] {
  const [a, c, m, x0] = numbersIn(input).map(BigInt);
  const after = (steps: bigint): bigint => {
    // Compose maps (p, q): x -> p x + q. The result starts as the identity.
    let rp = 1n;
    let rq = 0n;
    let bp = a % m;
    let bq = c % m;
    for (let k = steps; k > 0n; k >>= 1n) {
      if (k & 1n) {
        rq = (bp * rq + bq) % m;
        rp = (bp * rp) % m;
      }
      bq = (bp * bq + bq) % m;
      bp = (bp * bp) % m;
    }
    return (rp * (x0 % m) + rq) % m;
  };
  return [String(after(1000n)), String(after(1_000_000_000_000_000n))];
}

const SECOND: Record<string, (input: string) => string[]> = { p01, p02, p03, p04, p05, p06 };

describe('AC-42: a second solver agrees with solve and with generate on 200 seeds', () => {
  it('every registered puzzle has a second solver', () => {
    expect(Object.keys(SECOND).sort()).toEqual(LIBRARY.map((p) => p.id));
  });

  for (const puzzle of LIBRARY) {
    it(`${puzzle.id} (${puzzle.title}): 200 seeds and the worked example`, () => {
      const second = SECOND[puzzle.id];
      expect(second(puzzle.example.input)).toEqual(puzzle.example.answers);
      for (const seed of SEEDS) {
        const g = puzzle.generate(seed);
        const other = second(g.input);
        expect(other, `seed ${seed}`).toEqual(g.answers);
        expect(other, `seed ${seed}`).toEqual(puzzle.solve(g.input));
      }
    });

    it(`${puzzle.id}: every input holds only digits, letters, spaces and newlines (no punctuation is named in its statement)`, () => {
      for (const seed of SEEDS) expect(puzzle.generate(seed).input, `seed ${seed}`).toMatch(/^[A-Za-z0-9 \n]+$/);
    });
  }
});

describe('AC-42: brute force on small fixtures', () => {
  /** Every crossing of a short line of stones, listed one by one. */
  function crossings(n: number): number[][] {
    if (n === 1) return [[0]];
    const out: number[][] = [];
    const walk = (path: number[]) => {
      const at = path[path.length - 1];
      if (at === n - 1) return void out.push(path);
      for (let s = 1; s <= 3 && at + s < n; s++) walk([...path, at + s]);
    };
    walk([0]);
    return out;
  }

  it('p05: 300 random lines of 2 to 14 stones, every crossing listed, give the same two answers', () => {
    let x = 7;
    const next = (lo: number, hi: number) => {
      x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0;
      return lo + ((x >>> 8) % (hi - lo + 1));
    };
    for (let t = 0; t < 300; t++) {
      const cost = Array.from({ length: next(2, 14) }, () => next(85, 99) - next(0, 84));
      const fixed = cost.map((c) => Math.max(1, c));
      const all = crossings(fixed.length);
      const cheapest = Math.min(...all.map((p) => p.reduce((s, i) => s + fixed[i], 0)));
      const safe = all.filter((p) => p.every((i) => fixed[i] <= 90)).length;
      const input = `${fixed.join(' ')}\n`;
      expect(puzzleByKey('p05')!.solve(input), input).toEqual([String(cheapest), String(safe)]);
    }
  });

  it('p06: a dial stepped one tick at a time agrees on the first 1000 ticks for 50 seeds', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const g = puzzleByKey('p06')!.generate(seed);
      const [a, c, m, x0] = numbersIn(g.input);
      let v = x0;
      for (let i = 0; i < 1000; i++) v = (a * v + c) % m;
      expect(String(v)).toBe(g.answers[0]);
    }
  });
});
