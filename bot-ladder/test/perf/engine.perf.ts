/**
 * AC-8: the engine alone, in Node without the sandbox. A 3,000-tick match
 * takes at most 4 times as long as a 1,000-tick one (the engine's cost per
 * tick does not grow with the match). The times are printed for
 * build/DECISIONS.md: they are a measure, not a pass mark.
 *
 * No pair of house bots lasts 3,000 ticks (build/DECISIONS.md), so the
 * 3,000-tick match is Idle against Idle, which runs to the tick cap; Turtler
 * against Turtler on Corridor, the longest house match, is timed too.
 */
import { describe, expect, it } from 'vitest';
import { buildView, houseBot, newGame, RULES, startInfo, step, type GameState } from '../../src/core/index.ts';

type Bot = { onTick: (view: unknown, api: unknown) => void; onStart?: (info: unknown) => void };

/** Runs a house bot's source as plain JavaScript in Node: the same code the sandbox runs, without it. */
function plain(key: string, state: GameState, seed: number, side: 0 | 1): (view: unknown) => unknown[] {
  const src = houseBot(key)?.source;
  if (!src) throw new Error(key);
  const bot = new Function(`${src}\nreturn { onTick: onTick, onStart: typeof onStart === 'function' ? onStart : undefined };`)() as Bot;
  bot.onStart?.(JSON.parse(JSON.stringify(startInfo(state, side))));
  let out: unknown[] = [];
  let s = (seed ^ (side ? 0x9e3779b9 : 0x85ebca6b)) >>> 0;
  const api = {
    move: (...a: unknown[]) => out.push(['move', ...a]),
    attack: (...a: unknown[]) => out.push(['attack', ...a]),
    attackMove: (...a: unknown[]) => out.push(['attackMove', ...a]),
    mine: (...a: unknown[]) => out.push(['mine', ...a]),
    build: (...a: unknown[]) => out.push(['build', ...a]),
    train: (...a: unknown[]) => out.push(['train', ...a]),
    random: (n: number) => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) % n;
    },
    log: () => {},
  };
  return (view) => {
    out = [];
    bot.onTick(view, api);
    return out;
  };
}

function run(a: string, b: string, mapId: string, ticks: number): { ms: number; state: GameState } {
  const state = newGame(mapId, 1);
  const bots = [plain(a, state, 1, 0), plain(b, state, 1, 1)];
  const t0 = performance.now();
  while (!state.result && state.tick < ticks) {
    // The views are built as in a real match (JSON round trip included), so their cost is counted.
    const ca = bots[0](JSON.parse(JSON.stringify(buildView(state, 0))));
    const cb = bots[1](JSON.parse(JSON.stringify(buildView(state, 1))));
    step(state, ca, cb);
  }
  return { ms: performance.now() - t0, state };
}

function best(n: number, f: () => number): number {
  let m = Infinity;
  for (let i = 0; i < n; i++) m = Math.min(m, f());
  return m;
}

describe('AC-8: the engine scales with the match length', () => {
  it('a 3,000-tick match takes at most 4 times as long as a 1,000-tick one (Idle against Idle)', () => {
    run('idle', 'idle', 'open-field', 200);
    const short = best(3, () => run('idle', 'idle', 'open-field', 1000).ms);
    const long = best(3, () => {
      const r = run('idle', 'idle', 'open-field', RULES.tickCap);
      expect(r.state.tick).toBe(RULES.tickCap);
      return r.ms;
    });
    console.log(`AC-8: Idle v Idle, Open field: 1000 ticks ${short.toFixed(1)} ms, ${RULES.tickCap} ticks ${long.toFixed(1)} ms, ratio ${(long / short).toFixed(2)}`);
    expect(long / short).toBeLessThanOrEqual(4);
  });

  it('times the longest house match too (Turtler against Turtler on Corridor)', () => {
    const short = best(3, () => run('turtler', 'turtler', 'corridor', 1000).ms);
    // The best of three for both sizes, as above, so one slow run of the whole match does not decide it.
    let ticks = 0;
    const wholeMs = best(3, () => {
      const r = run('turtler', 'turtler', 'corridor', RULES.tickCap);
      ticks = r.state.tick;
      return r.ms;
    });
    console.log(`AC-8: Turtler v Turtler, Corridor: 1000 ticks ${short.toFixed(1)} ms, the whole match (${ticks} ticks) ${wholeMs.toFixed(1)} ms`);
    expect(wholeMs / short).toBeLessThanOrEqual(4 * (ticks / 3000) + 1);
  });
});
