/**
 * AC-4: 2,000 seeded programs with all jar counts, each judged by the referee and run by the second simulator
 * (test/sim2.ts) for up to 10,000 turns or until a jar passes 10^30; each invariant also checked on a larger box;
 * and false certificates refused by `verify`.
 */
import { describe, expect, it } from 'vitest';
import { BIG, LIMIT_TURNS } from '../src/core/interpret';
import { judge, verify, invariantHoldsBig, invariantHolds, type Invariant, type Verdict } from '../src/core/referee';
import type { Program } from '../src/core/program';
import { F } from './fixtures';
import { randomProgram, seeded } from './gen';
import { startJars, stopped, turn, values } from './sim2';

/** The simulator's run: the positions after each turn, up to the limit, the stop or a jar past 10^30. */
function simulate(p: Program): { positions: bigint[][]; stoppedAt: number | null } {
  let jars = startJars(p);
  const positions = [values(p, jars)];
  for (let t = 0; t < LIMIT_TURNS; t++) {
    if (stopped(p, jars)) return { positions, stoppedAt: t };
    if (positions[t].some((v) => v > BIG)) break;
    jars = turn(p, jars).jars;
    positions.push(values(p, jars));
  }
  return { positions, stoppedAt: stopped(p, jars) ? positions.length - 1 : null };
}

/** The invariant checked "the way verify checks its box", on each jar 0 to 400, 80 or 48 (by jar count). */
function holdsOnLargeBox(p: Program, inv: Invariant): boolean {
  const top = [0, 400, 80, 48][p.start.length];
  const pos = p.start.map(() => 0);
  for (;;) {
    if (invariantHolds(inv, pos)) {
      const jars = startJars({ ...p, start: pos });
      if (stopped(p, jars)) return false;
      if (!invariantHolds(inv, values(p, turn(p, jars).jars).map(Number))) return false;
    }
    let i = 0;
    while (i < pos.length && pos[i] === top) pos[i++] = 0;
    if (i === pos.length) return true;
    pos[i]++;
  }
}

const weighted = (w: number[], pos: bigint[]) => pos.reduce((s, v, i) => s + v * BigInt(w[i]), 0n);
const same = (a: bigint[], b: bigint[]) => a.length === b.length && a.every((v, i) => v === b[i]);

describe('AC-4 the referee against a second simulator', () => {
  it('2,000 seeded programs: every certificate holds', () => {
    const r = seeded(20261226);
    const kinds: Record<Verdict['kind'], number> = { stops: 0, circle: 0, grows: 0, trapped: 0, unknown: 0 };
    const jarCounts = [0, 0, 0, 0];
    for (let i = 0; i < 2000; i++) {
      const p = randomProgram(r, { jars: (i % 3) + 1 });
      jarCounts[p.start.length]++;
      const v = judge(p);
      kinds[v.kind]++;
      const sim = simulate(p);
      const where = JSON.stringify(p);
      switch (v.kind) {
        case 'stops':
          expect(sim.stoppedAt, where).toBe(v.turns);
          break;
        case 'circle':
          expect(same(sim.positions[v.first], sim.positions[v.second]), where).toBe(true);
          expect(v.first).toBeLessThan(v.second);
          // No stop before turn J: the simulator ran past it.
          expect(sim.stoppedAt === null || sim.stoppedAt > v.second, where).toBe(true);
          break;
        case 'grows':
        case 'trapped': {
          expect(sim.stoppedAt, where).toBeNull();
          expect(sim.positions.every((pos) => invariantHoldsBig(v.invariant, pos)), where).toBe(true);
          if (v.kind === 'grows') expect(sim.positions.every((pos, t) => t === 0 || weighted(v.weights, pos) > weighted(v.weights, sim.positions[t - 1])), where).toBe(true);
          expect(holdsOnLargeBox(p, v.invariant), where).toBe(true);
          break;
        }
        case 'unknown':
          expect(sim.stoppedAt, where).toBeNull();
          break;
      }
    }
    expect(jarCounts.slice(1)).toEqual([667, 667, 666]);
    // Every verdict occurs, so the checks above are not vacuous.
    for (const k of Object.keys(kinds) as Verdict['kind'][]) expect(kinds[k], k).toBeGreaterThan(10);
  }, 300_000);
});

describe('AC-4 verify refuses false certificates', () => {
  const atLeast = (jar: 'red' | 'blue', n: number) => ({ kind: 'atLeast' as const, jar, n });
  const mod = (jars: ('red' | 'blue')[], m: number, rems: number[]) => ({ kind: 'mod' as const, jars, m, rems });
  const cases: [string, Program, Invariant][] = [
    ['wrong remainder: F4 red is always even', F.F4, [mod(['red'], 2, [0])]],
    ['wrong remainder: F4 red leaves 1 when divided by 4', F.F4, [mod(['red'], 4, [1])]],
    ['wrong bound: F5 red is never less than 4 (false at the start)', F.F5, [atLeast('red', 4)]],
    ['wrong bound: F8 red is never less than 3', F.F8, [atLeast('red', 3)]],
    ['overlaps the stop rule: F4 red is never less than 1 (red 8 stops)', F.F4, [atLeast('red', 1)]],
    ['not kept: F8 blue is always odd', F.F8, [mod(['blue'], 2, [1])]],
    ['holds at the start, not kept: F5 blue is always even', F.F5, [mod(['blue'], 2, [0])]],
    ['holds at the start, not kept: F6 red is never less than 5', F.F6, [atLeast('red', 5)]],
    ['holds at the start, not kept: F8 blue leaves 1 when divided by 3', F.F8, [atLeast('red', 2), mod(['blue'], 3, [1])]],
    ['not kept: F7 red leaves 3 or 4 when divided by 5', F.F7, [mod(['red'], 5, [3, 4])]],
    ['a pair sum that is not kept: F5 red and blue together are always odd', F.F5, [mod(['red', 'blue'], 2, [1])]],
    ['not of the referee\'s forms: at least 0', F.F5, [atLeast('red', 0)]],
    ['not of the referee\'s forms: every remainder', F.F4, [mod(['red'], 2, [0, 1])]],
    ['not of the referee\'s forms: three clauses', F.F5, [atLeast('red', 3), atLeast('red', 2), atLeast('red', 1)]],
  ];
  it.each(cases)('%s', (_, p, inv) => expect(verify(p, inv)).toBe(false));

  it('and accepts the true ones it found', () => {
    expect(verify(F.F4, [mod(['red'], 2, [1])])).toBe(true);
    expect(verify(F.F5, [atLeast('red', 3)])).toBe(true);
    expect(verify(F.F8, [atLeast('red', 2)])).toBe(true);
    expect(verify(F.F8, [atLeast('red', 1)])).toBe(true);
  });
});
