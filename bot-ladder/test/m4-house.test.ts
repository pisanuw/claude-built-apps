/**
 * Milestone 4's house bot and map: AC-22 ("Scout and counter") and AC-84 ("Ore rush"). The scout and the counter
 * are read from the replay itself: it is played again (resimulate) and each tick's state says where the scout was,
 * what the bot's side could see, and which unit each accepted `train` command started.
 */
import { describe, expect, it } from 'vitest';
import { cheb, COMBAT_TYPES, HOUSE_BOTS, newGame, resimulate, sees, step, type GameState, type Replay, type Side, type UnitType } from '../src/core/index.ts';
import { bot, house, replayOf } from './helpers.ts';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** A bot of brutes only, to show the counter to brutes (the house bots train marines, or both). */
export const BRUTES = mixBot('brute');

/** The same bot training `kinds` in turn at its barracks (R4.1-6: three marines to a brute). */
export function mixBot(...kinds: string[]): string {
  return `var info = null, made = 0, KINDS = ${JSON.stringify(kinds)};
function onStart(i) { info = i; }
function onTick(view, api) {
  var base = null, bk = null, workers = [], army = [];
  for (var i = 0; i < view.buildings.length; i++) { var b = view.buildings[i]; if (b.type === 'base') base = b; else bk = b; }
  for (var j = 0; j < view.units.length; j++) { var u = view.units[j]; if (u.type === 'worker') workers.push(u); else army.push(u); }
  if (!base) return;
  var node = null, d = 1e9;
  for (var k = 0; k < view.nodes.length; k++) { var n = view.nodes[k], e = Math.max(Math.abs(n.x - base.x), Math.abs(n.y - base.y)); if (n.amount > 0 && e < d) { d = e; node = n; } }
  var sx = info.enemyStart.x > base.x ? 2 : -2, sy = info.enemyStart.y > base.y ? 2 : -2;
  for (var w = 0; w < workers.length; w++) {
    if (w === 0 && view.ore >= 150 && !bk) { api.build(workers[0].id, 'barracks', base.x + sx, base.y + sy); continue; }
    if (w === 0 && bk && !bk.done) { if (workers[0].order.type !== 'build') api.build(workers[0].id, 'barracks', bk.x, bk.y); continue; }
    if (node && workers[w].order.type !== 'mine') api.mine(workers[w].id, node.id);
  }
  if (!base.training && workers.length < 6 && view.ore >= 50 && (bk || view.ore >= 200)) api.train(base.id, 'worker');
  var kind = KINDS[made % KINDS.length];
  if (bk && bk.done && !bk.training && view.ore >= (kind === 'brute' ? 125 : 75)) { api.train(bk.id, kind); made++; }
  for (var a = 0; a < army.length; a++) if (army.length >= 4 && army[a].order.type === 'idle') api.attackMove(army[a].id, info.enemyStart.x, info.enemyStart.y);
}`;
}

interface ScoutRead {
  /** The first tick at which one of the side's workers stood within 8 cells of the enemy's base, or null. */
  reached: number | null;
  /** The first tick at which the side saw an enemy marine, and an enemy brute (null if never). */
  sawMarine: number | null;
  sawBrute: number | null;
  /** Each combat unit the side started to train: [tick, kind]. */
  trained: [number, UnitType][];
}

export function readScout(r: Replay, side: Side): ScoutRead {
  // The replay is checked (resimulate), then played once more tick by tick with its own commands, reading each
  // tick's state as it goes (one pass: TickStates.at would clone and step from a snapshot for every tick).
  const re = resimulate(r);
  if (!re.ok) throw new Error(re.message);
  const s: GameState = newGame(r.mapId, r.seed);
  const enemyBase = s.map.bases[1 - side];
  const out: ScoutRead = { reached: null, sawMarine: null, sawBrute: null, trained: [] };
  const byTick = new Map(r.ticks.map((t) => [t[0], t]));
  while (s.tick < r.result.ticks && !s.result) {
    const t = s.tick;
    if (out.reached === null && s.entities.some((e) => e.side === side && e.type === 'worker' && cheb(e, enemyBase) <= 8)) out.reached = t;
    for (const e of s.entities) {
      if (e.side === side || (e.type !== 'marine' && e.type !== 'brute') || !sees(s, side, e)) continue;
      if (e.type === 'marine' && out.sawMarine === null) out.sawMarine = t;
      if (e.type === 'brute' && out.sawBrute === null) out.sawBrute = t;
    }
    const cmds = byTick.get(t);
    for (const c of cmds ? (side === 0 ? cmds[1] : cmds[2]) : []) if (c[0] === 'train' && COMBAT_TYPES.includes(c[2])) out.trained.push([t, c[2]]);
    step(s, cmds ? cmds[1] : null, cmds ? cmds[2] : null);
  }
  return out;
}

describe('AC-22: Scout and counter', () => {
  it('is a plain source in src/core/house/ with the key the database seeds for it (scout)', async () => {
    const r = await replayOf(house('scout'), house('idle'), 'open-field', 1);
    expect(r.a).toMatchObject({ name: 'Scout and counter', house: 'scout' });
  });

  for (const mapId of ['open-field', 'corridor', 'ore-rush']) {
    it(`against Idle on ${mapId}: a worker within 8 cells of the enemy base by tick 400 on at least 9 of 10 seeds, and a win on all 10`, async () => {
      let reached = 0;
      for (const seed of SEEDS) {
        const r = await replayOf(house('scout'), house('idle'), mapId, seed);
        expect(r.result.winner, `seed ${seed}: ${JSON.stringify(r.result)}`).toBe('a');
        expect(r.result.reason).toBe('base');
        expect(r.result.overBudget).toEqual([0, 0]);
        expect(r.result.errors).toEqual([0, 0]);
        const read = readScout(r, 0);
        if (read.reached !== null && read.reached <= 400) reached++;
      }
      expect(reached).toBeGreaterThanOrEqual(9);
    }, 240_000);
  }

  it('plays from side B too: the scout reaches and it wins against Idle', async () => {
    const r = await replayOf(house('idle'), house('scout'), 'open-field', 4);
    expect(r.result.winner).toBe('b');
    expect(readScout(r, 1).reached).toBeLessThanOrEqual(400);
  });

  it('against marines (the Rusher) it trains only brutes once it has seen a marine', async () => {
    for (const [mapId, seed] of [['open-field', 1], ['corridor', 2], ['ore-rush', 3]] as const) {
      const r = await replayOf(house('scout'), house('rusher'), mapId, seed);
      const read = readScout(r, 0);
      expect(read.sawMarine, `${mapId}`).not.toBeNull();
      expect(read.sawBrute).toBeNull();
      const after = read.trained.filter(([t]) => t > (read.sawMarine as number));
      expect(after.length, `${mapId}: ${JSON.stringify(read)}`).toBeGreaterThan(0);
      expect(new Set(after.map(([, k]) => k)), mapId).toEqual(new Set(['brute']));
    }
  }, 120_000);

  it('against brutes only it trains only marines once it has seen a brute', async () => {
    for (const [mapId, seed] of [['open-field', 1], ['ore-rush', 5]] as const) {
      const r = await replayOf(house('scout'), bot(BRUTES, 'Brutes'), mapId, seed);
      const read = readScout(r, 0);
      expect(read.sawBrute, mapId).not.toBeNull();
      expect(read.sawMarine).toBeNull();
      const after = read.trained.filter(([t]) => t > (read.sawBrute as number));
      expect(after.length, `${mapId}: ${JSON.stringify(read)}`).toBeGreaterThan(0);
      expect(new Set(after.map(([, k]) => k)), mapId).toEqual(new Set(['marine']));
    }
  }, 120_000);

  it('against both (the Turtler trains brutes and marines) it trains a mix once it has seen both', async () => {
    const r = await replayOf(house('scout'), house('turtler'), 'open-field', 1);
    const read = readScout(r, 0);
    expect(read.sawMarine).not.toBeNull();
    expect(read.sawBrute).not.toBeNull();
    const both = Math.max(read.sawMarine as number, read.sawBrute as number);
    const after = read.trained.filter(([t]) => t > both).map(([, k]) => k);
    expect(after, JSON.stringify(read)).toContain('brute');
    expect(after).toContain('marine');
  }, 120_000);

  it('R4.1-6: having seen both, it trains a brute for each marine seen and a marine for each brute (the counter of the mix, not the mix)', () => {
    // The bot's own counter(), run on its source in plain JavaScript: units are added one by one as it chooses them.
    const scout = HOUSE_BOTS.find((h) => h.key === 'scout')!.source;
    const make = new Function(`${scout}\nreturn { counter: counter, saw: function (m, b) { nMarines = m; nBrutes = b; } };`) as () => { counter: (army: { type: string }[]) => string; saw: (m: number, b: number) => void };
    const mixFor = (marines: number, brutes: number, n = 40) => {
      const bot = make();
      bot.saw(marines, brutes);
      const army: { type: string }[] = [];
      for (let i = 0; i < n; i++) army.push({ type: bot.counter(army) });
      return { brutes: army.filter((u) => u.type === 'brute').length, marines: army.filter((u) => u.type === 'marine').length };
    };
    expect(mixFor(3, 1)).toEqual({ brutes: 30, marines: 10 });
    expect(mixFor(1, 3)).toEqual({ brutes: 10, marines: 30 });
    expect(mixFor(2, 2)).toEqual({ brutes: 20, marines: 20 });
    // Manager's sighting in acceptance (AC-22): 5 marines and 2 brutes seen; the old rule copied it as 5 marines to 2 brutes.
    expect(mixFor(5, 2, 7)).toEqual({ brutes: 5, marines: 2 });
    expect(mixFor(5, 2, 35)).toEqual({ brutes: 25, marines: 10 });
    // The nearest cases the old code got right: one kind seen, or none.
    expect(mixFor(5, 0)).toEqual({ brutes: 40, marines: 0 });
    expect(mixFor(0, 4)).toEqual({ brutes: 0, marines: 40 });
    expect(mixFor(0, 0)).toEqual({ brutes: 0, marines: 40 });
  });

  it('R4.2-4 (4): two free barracks in one tick follow the ratio too (what this tick trains counts as it is chosen)', () => {
    // The bot's own onTick on a view of its own: two finished barracks, no army yet, ore for both.
    const scout = HOUSE_BOTS.find((h) => h.key === 'scout')!.source;
    const make = new Function(`${scout}\nreturn { onStart: onStart, onTick: onTick, saw: function (m, b) { nMarines = m; nBrutes = b; scoutSent = 0; } };`) as () => { onStart: (i: unknown) => void; onTick: (v: unknown, api: unknown) => void; saw: (m: number, b: number) => void };
    const trainedWith = (marines: number, brutes: number, army: string[]) => {
      const bot = make();
      bot.onStart({ map: { width: 30, height: 30, walls: Array.from({ length: 30 }, () => '.'.repeat(30)) }, enemyStart: { x: 25, y: 25 } });
      bot.saw(marines, brutes);
      const trained: string[] = [];
      const api = { train: (_id: number, kind: string) => void (kind !== 'worker' && trained.push(kind)), move: () => {}, mine: () => {}, build: () => {}, attackMove: () => {} };
      const units = [...Array.from({ length: 6 }, (_, k) => ({ id: 10 + k, type: 'worker', x: 5, y: 5, order: { type: 'mine' } })), ...army.map((type, k) => ({ id: 50 + k, type, x: 6, y: 6, order: { type: 'idle' } }))];
      const view = { tick: 900, ore: 1000, nodes: [], enemies: [], units, buildings: [{ id: 1, type: 'base', x: 5, y: 5, done: true, training: null }, { id: 2, type: 'barracks', x: 8, y: 7, done: true, training: null }, { id: 3, type: 'barracks', x: 7, y: 8, done: true, training: null }] };
      bot.onTick(view, api);
      return trained;
    };
    // Seen 3 marines to a brute, no army: a brute, then (with that brute counted) a marine; the old snapshot gave two brutes.
    expect(trainedWith(3, 1, [])).toEqual(['brute', 'marine']);
    // Another form: seen 1 to 1, with 2 brutes and no marine already: a marine, and (2 brutes to 1 marine still over 1:1) a marine.
    expect(trainedWith(1, 1, ['brute', 'brute'])).toEqual(['marine', 'marine']);
    // The nearest cases the snapshot got right: one kind seen gives that kind's counter at both barracks.
    expect(trainedWith(4, 0, [])).toEqual(['brute', 'brute']);
    expect(trainedWith(0, 4, [])).toEqual(['marine', 'marine']);
  });

  it('trains marines while it has seen no combat unit', async () => {
    const r = await replayOf(house('scout'), house('idle'), 'open-field', 2);
    const read = readScout(r, 0);
    expect(read.sawMarine).toBeNull();
    expect(read.sawBrute).toBeNull();
    expect(read.trained.length).toBeGreaterThan(0);
    expect(new Set(read.trained.map(([, k]) => k))).toEqual(new Set(['marine']));
  }, 60_000);
});
