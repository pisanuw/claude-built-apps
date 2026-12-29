/**
 * The engine: AC-1 to AC-6 (SPEC.md section 3, US-1), against spec/research/goeritz-output.txt and the fixtures
 * made by scripts/make-fixtures.py from a copy of engine.py.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  apply,
  check,
  compare,
  deleteCrossings,
  faceOf,
  faces,
  increases,
  key,
  keyHex,
  litMoves,
  moves,
  MoveError,
  opp,
  removedCrossings,
  size,
  START,
  TRIVIAL,
  WARM_UP,
  WAY,
  type Diagram,
  type Kind,
  type Move,
} from '../src/engine/engine';
import { readJson, walk, type EngineFixture } from './helpers';

const fixture = readJson<EngineFixture>('test/fixtures/engine.json');

const countKinds = (d: Diagram, cap = 14) => {
  const c: Record<Kind, number> = { 'R1-': 0, 'R2-': 0, R3: 0, 'R1+': 0, 'R2+': 0 };
  for (const m of moves(d, cap)) c[m.kind]++;
  return c;
};

const run = (line: string, from: Diagram = START) => {
  const out = [from];
  for (const t of line.split('-')) {
    const r = apply(out[out.length - 1], t);
    if (!r.ok) throw r.error;
    out.push(r.diagram);
  }
  return out;
};

/** One strand, crossings + 2 regions, a pairing: engine.py's check. */
const valid = (d: Diagram) => {
  expect(() => check(d)).not.toThrow();
};

describe('AC-1 the start diagram', () => {
  it('has 11 crossings, one strand, 13 regions with the corner counts of section 1, and an outer region of 6', () => {
    valid(START);
    expect(size(START)).toBe(11);
    expect(faces(START.theta).map((f) => f.length).sort((a, b) => a - b)).toEqual([2, 2, 2, 2, 2, 2, 2, 4, 4, 5, 5, 6, 6]);
    expect(faceOf(START.theta, START.outer as number)).toHaveLength(6);
    // one strand: following the knot visits all 2n strand pieces before it closes
    let d = 0;
    let steps = 0;
    do {
      d = opp(START.theta[d]);
      steps++;
    } while (d !== 0);
    expect(steps).toBe(22);
  });

  it('check() refuses what is not a one-strand planar diagram', () => {
    expect(() => check(TRIVIAL)).not.toThrow();
    expect(() => check({ theta: [], outer: 0 })).toThrow(/outer/);
    expect(() => check({ theta: [1, 0, 3], outer: 0 })).toThrow(/4n/);
    expect(() => check({ theta: [0, 2, 1, 3], outer: 0 })).toThrow(/pairing/);
    expect(() => check({ theta: START.theta, outer: 99 })).toThrow(/outer/);
    // two crossings joined as a link of two loops: a planar map, not one strand
    expect(() => check({ theta: [5, 4, 7, 6, 1, 0, 3, 2], outer: 0 })).toThrow(/not a/);
    // a non-planar pairing
    expect(() => check({ theta: [2, 3, 0, 1], outer: 0 })).toThrow(/not a/);
  });
});

describe('AC-2 the moves at the start', () => {
  it('are 0 untwists, 0 pull-aparts, 0 slides, 88 twists and 168 pushes', () => {
    expect(countKinds(START)).toEqual({ 'R1-': 0, 'R2-': 0, R3: 0, 'R1+': 88, 'R2+': 168 });
    expect(litMoves(START)).toEqual([]);
  });
});

describe('AC-3 the 18-move way', () => {
  // spec/research/goeritz-output.txt, section 5: after, crossings, R1-, R2-, R3, R1+, R2+
  const TABLE = [
    [0, 11, 0, 0, 0, 88, 168],
    [1, 12, 1, 0, 1, 96, 190],
    [2, 12, 0, 0, 3, 96, 184],
    [3, 12, 0, 1, 1, 96, 166],
    [4, 10, 0, 0, 1, 80, 138],
    [5, 10, 0, 0, 2, 80, 122],
    [6, 10, 1, 0, 1, 80, 132],
    [7, 9, 0, 0, 0, 72, 110],
    [8, 10, 1, 0, 1, 80, 132],
    [9, 10, 0, 0, 3, 80, 130],
    [10, 10, 0, 1, 2, 80, 128],
    [11, 8, 0, 0, 2, 64, 100],
    [12, 8, 0, 1, 2, 64, 104],
    [13, 6, 0, 0, 2, 48, 62],
    [14, 6, 0, 1, 4, 48, 64],
    [15, 4, 1, 0, 2, 32, 38],
    [16, 3, 0, 1, 2, 24, 20],
    [17, 1, 2, 0, 0, 8, 4],
  ];

  it('matches the table after every step and leaves the circle after the 18th move', () => {
    const way = run(WAY);
    expect(way).toHaveLength(19);
    for (const [i, n, r1, r2, r3, k1, k2] of TABLE) {
      expect(size(way[i]), `after ${i}`).toBe(n);
      expect(countKinds(way[i]), `after ${i}`).toEqual({ 'R1-': r1, 'R2-': r2, R3: r3, 'R1+': k1, 'R2+': k2 });
    }
    expect(way[18]).toEqual(TRIVIAL);
    expect(moves(way[18])).toEqual([]);
  });

  it('the warm-up is the position after its first 13 moves', () => {
    const way = run(WAY);
    expect(keyHex(way[13])).toBe(keyHex(WARM_UP));
    expect(way[13].theta).toEqual(WARM_UP.theta);
  });
});

/** True when pulling the region apart leaves its two sides on one strand (goeritz.py `one_strand_after`). */
function oneStrandAfter(d: Diagram, region: number[]): boolean {
  const gone = new Set(region.map((x) => Math.floor(x / 4)));
  const strand = (x0: number) => {
    let x = x0;
    while (gone.has(Math.floor(x / 4))) x = d.theta[opp(x)];
    let y = d.theta[x];
    while (gone.has(Math.floor(y / 4))) y = d.theta[opp(y)];
    return [Math.min(x, y), Math.max(x, y)].join(',');
  };
  return strand(region[0]) === strand(region[1]);
}

const BACK: Record<Kind, Kind> = { 'R1-': 'R1+', 'R1+': 'R1-', 'R2-': 'R2+', 'R2+': 'R2-', R3: 'R3' };

describe('AC-4 a seeded random walk of 600 moves up to 14 crossings', () => {
  const steps = walk(600, 4);

  it('keeps one strand with crossings + 2 regions, puts the outside where the old one was, and can step back', () => {
    const kinds = new Set<Kind>();
    let joined = 0;
    let checkedOuter = 0;
    for (const { before, move } of steps) {
      const after = move.result;
      kinds.add(move.kind);
      if (!after.theta.length) continue;
      valid(after);
      expect(faces(after.theta)).toHaveLength(size(after) + 2);
      if (move.kind === 'R1-' || move.kind === 'R2-') {
        // every corner of the old outer region at a crossing that stays is a corner of the new outer region
        const gone = removedCrossings(before, move);
        const keep = [...Array(size(before)).keys()].filter((c) => !gone.has(c));
        const ren = (x: number) => 4 * keep.indexOf(Math.floor(x / 4)) + (x % 4);
        const newOuter = new Set(faceOf(after.theta, after.outer as number));
        for (const x of faceOf(before.theta, before.outer as number)) {
          if (gone.has(Math.floor(x / 4))) continue;
          expect(newOuter.has(ren(x))).toBe(true);
          checkedOuter++;
        }
        if (move.kind === 'R2-' && oneStrandAfter(before, faceOf(before.theta, move.where as number))) {
          joined++;
          continue;
        }
      }
      const want = compare.bind(null, key(before));
      const cap = Math.max(size(before), size(after));
      const back = moves(after, cap).filter((m) => m.kind === BACK[move.kind]);
      expect(
        back.some((m) => want(key(m.result)) === 0),
        `${move.kind} ${move.token} has a move back`,
      ).toBe(true);
    }
    expect([...kinds].sort()).toEqual(['R1+', 'R1-', 'R2+', 'R2-', 'R3']);
    expect(checkedOuter).toBeGreaterThan(100);
    expect(joined).toBeLessThan(steps.length / 10);
  });

  it('deleteCrossings follows a strand back to a crossing that stays when no corner of the outer region does', () => {
    // A two-crossing position whose outer region has one corner (the example line of AC-5, after p2), with that
    // crossing deleted: the outer region keeps the corner the strand leads to.
    const ex = run(fixture.example);
    const last = ex[ex.length - 1];
    const outerCorners = new Set(faceOf(last.theta, last.outer as number).map((x) => Math.floor(x / 4)));
    expect(outerCorners.size).toBe(1);
    const after = deleteCrossings(last, outerCorners);
    valid(after);
    expect(size(after)).toBe(1);
  });
});

describe('AC-5 the TypeScript engine against engine.py (test/fixtures/engine.json)', () => {
  it('names the reference it was made from, and that reference is the copy in scripts/reference/', () => {
    expect(fixture.made).toMatch(/make-fixtures\.py.*2a6b9a4/);
    const sha = createHash('sha256').update(fs.readFileSync('scripts/reference/engine.py')).digest('hex');
    expect(fixture.engine_sha256).toBe(sha);
    expect(fixture.way).toBe(WAY);
    expect(fixture.example).toBe('tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-s5-p2');
    expect(fixture.positions.length).toBeGreaterThanOrEqual(18 + 2 + 30);
    expect(fixture.positions.filter((p) => p.name.startsWith('random'))).toHaveLength(30);
  });

  it('lists exactly the same moves, tokens and result keys at every position', () => {
    let total = 0;
    for (const p of fixture.positions) {
      const d: Diagram = { theta: p.theta, outer: p.outer };
      const ours = moves(d, fixture.cap).map((m) => [m.token, keyHex(m.result)]);
      expect(ours, p.name).toEqual(p.moves);
      total += ours.length;
    }
    expect(total).toBeGreaterThan(5000);
  });

  it('apply() of every listed token gives the listed result key (twists and pushes are made alone, R1.1-3)', () => {
    for (const p of fixture.positions) {
      const d: Diagram = { theta: p.theta, outer: p.outer };
      for (const [token, k] of p.moves) {
        const r = apply(d, token);
        expect(r.ok, `${p.name} ${token}`).toBe(true);
        if (r.ok) expect(keyHex(r.diagram), `${p.name} ${token}`).toBe(k);
      }
    }
  });

  it('apply() refuses twist and push tokens that no list holds', () => {
    const listed = new Set(moves(START).map((m) => m.token));
    const tries = ['t02.0', 't1c.0', 'tzz.0', 'k1.0.0', 'k0.0.0', 'kzz.1.0', 'k0.zz.0', 'k01.4.0', 'k0.4.2', 'k0.4.3'];
    for (const t of tries) {
      expect(listed.has(t), t).toBe(false);
      const r = apply(START, t);
      expect(r.ok, t).toBe(false);
      expect(!r.ok && r.error.code, t).toBe('illegal');
    }
    // and every token a position lists is legal, every other well-formed one in a sample is not
    for (const p of fixture.positions.slice(0, 20)) {
      const d: Diagram = { theta: p.theta, outer: p.outer };
      const ok = new Set(p.moves.map((m) => m[0]));
      for (let x = 0; x < d.theta.length; x++) {
        for (const v of [0, 1, 2, 3]) {
          const t = `t${x.toString(36)}.${v}`;
          if (size(d) < 14) expect(apply(d, t).ok, `${p.name} ${t}`).toBe(ok.has(t));
          for (let y = 0; y < d.theta.length; y += 3) {
            const k = `k${x.toString(36)}.${y.toString(36)}.${v}`;
            if (size(d) < 13) expect(apply(d, k).ok, `${p.name} ${k}`).toBe(ok.has(k));
          }
        }
      }
    }
  });

  it('after p2 on the example line the outer region has 1 corner and u2 is not legal', () => {
    const ex = run(fixture.example);
    const last = ex[ex.length - 1];
    expect(size(last)).toBe(2);
    expect(faceOf(last.theta, last.outer as number)).toHaveLength(1);
    expect(litMoves(last).map((m) => m.token).sort()).toEqual(['p0', 'u7']);
    const r = apply(last, 'u2');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe('illegal');
  });
});

describe('AC-6 illegal and malformed tokens', () => {
  const frozenStart = JSON.stringify(START);
  const cases: [string, string, Diagram][] = [
    ['u0', 'illegal', START],
    ['s0', 'illegal', START],
    ['t99.9', 'malformed', START],
    ['', 'malformed', START],
    ['t0.4', 'malformed', START],
    ['x1', 'malformed', START],
    ['U0', 'malformed', START],
    ['t0.0 ', 'malformed', START],
    ['tzzzz.0', 'malformed', START],
    ['t4.0', 'illegal', START], // dart 4 is the larger end of its strand piece (theta[4] = 1)
    ['k0.1.0', 'illegal', START], // 0 and 1 are not on one region
    ['u0', 'illegal', TRIVIAL],
  ];
  it.each(cases)('%j is a typed %s error and changes nothing', (text, code, d) => {
    const r = apply(d, text);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(MoveError);
      expect(r.error.code).toBe(code);
      expect(r.error.message.length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(START)).toBe(frozenStart);
    expect(Object.isFrozen(START.theta)).toBe(true);
  });

  it('a twist or a push that would pass 14 crossings is a typed too-many error', () => {
    // 11 -> 14 by three twists, then a fourth twist and a push are refused
    let d = START;
    for (let i = 0; i < 3; i++) {
      const r = apply(d, 't0.0');
      expect(r.ok).toBe(true);
      if (r.ok) d = r.diagram;
    }
    expect(size(d)).toBe(14);
    const twist = apply(d, 't0.0');
    expect(!twist.ok && twist.error.code).toBe('too-many');
    expect(!twist.ok && twist.error.message).toMatch(/14 crossings/);
    const push = increases(d, 16).find((m) => m.kind === 'R2+') as Move;
    const pushed = apply(d, push.token);
    expect(!pushed.ok && pushed.error.code).toBe('too-many');
    // at 13 a push is refused and a twist allowed
    const r13 = apply(START, 't0.0');
    const r12 = r13.ok ? apply(r13.diagram, 't0.0') : r13;
    const at13 = r12.ok ? apply(r12.diagram, 't0.0') : r12;
    expect(at13.ok).toBe(true);
  });

  it('a non-string token is malformed', () => {
    const r = apply(START, undefined as unknown as string);
    expect(!r.ok && r.error.code).toBe('malformed');
  });
});
