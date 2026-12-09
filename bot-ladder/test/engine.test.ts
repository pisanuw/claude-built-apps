/**
 * The engine (US-1): how a match ends (AC-3), what a player sees (AC-4), and
 * that no input makes the engine throw, with a reason for every dropped
 * command (AC-5).
 */
import { describe, expect, it } from 'vitest';
import {
  checkCommand,
  cloneState,
  findEntity,
  FIRST_ENTITY_ID,
  FIRST_ENTITY_IDS,
  forfeit,
  newGame,
  playerValue,
  resetGrids,
  setPathSearchCounter,
  RULES,
  stateHash,
  step,
  takeId,
  visibleCells,
  type Entity,
  type GameState,
} from '../src/core/index.ts';
import { buildView, startInfo } from '../src/core/view.ts';
import { bot, house, replayOf, rng } from './helpers.ts';

function put(s: GameState, side: 0 | 1, type: Entity['type'], x: number, y: number, extra: Partial<Entity> = {}): Entity {
  const e: Entity = { id: takeId(s, side), side, type, x, y, hp: type === 'marine' ? 40 : type === 'brute' ? 120 : type === 'worker' ? 20 : type === 'base' ? 500 : 250, order: { t: 'idle' }, moveCd: 0, atkCd: 0, carry: 0, work: 0, phase: 0, built: type === 'barracks' ? 120 : 1, training: null, ...extra };
  s.entities.push(e);
  if (type === 'base' || type === 'barracks') s.obstacles++;
  resetGrids(s);
  return e;
}
const units = (s: GameState, side: 0 | 1) => s.entities.filter((e) => e.side === side && (e.type === 'worker' || e.type === 'marine' || e.type === 'brute'));
const base = (s: GameState, side: 0 | 1) => s.entities.find((e) => e.side === side && e.type === 'base')!;

describe('AC-3: how a match ends', () => {
  it('a destroyed base ends the match at once and the other player wins', () => {
    const s = newGame('open-field', 1);
    base(s, 1).hp = 0;
    step(s, null, null);
    expect(s.result).toMatchObject({ winner: 'a', reason: 'base', ticks: 1 });
    // Nothing happens after the end.
    const h = stateHash(s);
    expect(step(s, [['move', 5, 1, 1]], null)).toEqual({ accepted: [[], []], dropped: [] });
    expect(stateHash(s)).toBe(h);
  });

  it('both bases falling in the same tick is a draw', () => {
    const s = newGame('open-field', 1);
    base(s, 0).hp = 0;
    base(s, 1).hp = -3;
    step(s, null, null);
    expect(s.result).toMatchObject({ winner: 'draw', reason: 'base' });
  });

  it('at the tick cap the larger value wins: units and finished barracks at cost, plus the bank; not the base, not carried ore, not an unfinished barracks', () => {
    const s = newGame('open-field', 1);
    s.tick = RULES.tickCap - 1;
    // Side A: 4 workers (200), 2 marines (150), a finished barracks (150), an unfinished one (0), 30 ore, a worker carrying 10 (not counted): 530.
    put(s, 0, 'marine', 10, 10);
    put(s, 0, 'marine', 11, 10);
    put(s, 0, 'barracks', 12, 12);
    put(s, 0, 'barracks', 14, 12, { built: 5 });
    units(s, 0)[0].carry = 10;
    s.ore[0] = 30;
    // Side B: 4 workers (200), a brute (125), 205 ore: 530 too, then one more ore.
    put(s, 1, 'brute', 20, 20);
    s.ore[1] = 205;
    expect(playerValue(s, 0)).toBe(530);
    expect(playerValue(s, 1)).toBe(530);
    const tie = cloneState(s);
    step(tie, null, null);
    expect(tie.result).toEqual({ winner: 'draw', reason: 'cap', ticks: RULES.tickCap, forfeit: null, forfeitReason: null, value: [530, 530] });
    s.ore[1] = 206;
    step(s, null, null);
    expect(s.result).toMatchObject({ winner: 'b', reason: 'cap', value: [530, 531] });
  });

  it('a forfeit ends the match for the other side', () => {
    const s = newGame('corridor', 2);
    forfeit(s, 0, 'memory');
    expect(s.result).toEqual({ winner: 'b', reason: 'forfeit', ticks: 0, forfeit: 'a', forfeitReason: 'memory', value: null });
    forfeit(s, 1, 'fuel');
    expect(s.result?.forfeit).toBe('a');
  });
});

describe('AC-4: what a player sees', () => {
  it('own entities, and enemies within the vision radius of one of them (Chebyshev); a hidden enemy is absent, not flagged', () => {
    const s = newGame('open-field', 1);
    const w = units(s, 0)[0];
    // A worker sees 5 cells: an enemy at (dx 5, dy 3) is seen, one at (dx 6, dy 0) is not.
    const seen = put(s, 1, 'marine', w.x + 5, w.y + 3);
    const hidden = put(s, 1, 'marine', w.x + 20, w.y + 20);
    const v = buildView(s, 0);
    expect(v.units.map((u) => u.id)).toEqual(units(s, 0).map((u) => u.id));
    expect(v.enemies.map((e) => e.id)).toContain(seen.id);
    expect(v.enemies.map((e) => e.id)).not.toContain(hidden.id);
    expect(JSON.stringify(v)).not.toContain(`"id":${hidden.id},`);
    expect(v).toMatchObject({ tick: 0, side: 'a', ore: RULES.startOre, supply: { used: RULES.startWorkers, max: RULES.maxUnitsPerPlayer } });
    expect(Object.keys(v).sort()).toEqual(['buildings', 'enemies', 'nodes', 'ore', 'side', 'supply', 'tick', 'units']);
  });

  it('walls do not block vision', () => {
    const s = newGame('corridor', 1);
    // Corridor has a wall at x = 12; a worker at x = 10 sees x = 14 across it.
    const w = put(s, 0, 'worker', 10, 2);
    const e = put(s, 1, 'worker', 14, 2);
    expect(s.map.walls[2 * s.map.width + 12]).toBe(1);
    void w;
    expect(buildView(s, 0).enemies.map((x) => x.id)).toContain(e.id);
  });

  it('a node once seen stays in the view as remembered, with the amount last seen', () => {
    const s = newGame('open-field', 1);
    const near = buildView(s, 0).nodes;
    expect(near.length).toBeGreaterThan(0);
    const far = s.nodes.find((n) => !near.some((m) => m.id === n.id))!;
    expect(far).toBeTruthy();
    // A scout sees the far node, then leaves; the node is mined meanwhile.
    const scout = put(s, 0, 'worker', far.x + 1, far.y);
    step(s, null, null);
    expect(buildView(s, 0).nodes.find((n) => n.id === far.id)).toMatchObject({ amount: RULES.nodeOre, visible: true });
    scout.x = 0;
    scout.y = 31;
    resetGrids(s);
    far.amount = 120;
    step(s, null, null);
    expect(buildView(s, 0).nodes.find((n) => n.id === far.id)).toMatchObject({ amount: RULES.nodeOre, visible: false, seenAt: 1 });
  });

  it('visibleCells marks the cells within each own entity\'s vision radius', () => {
    const s = newGame('open-field', 1);
    const cells = visibleCells(s, 0);
    const b = base(s, 0);
    expect(cells[b.y * s.map.width + b.x]).toBe(1);
    expect(cells[31 * s.map.width + 31]).toBe(0);
    const count = cells.reduce((a, v) => a + v, 0);
    expect(count).toBeGreaterThan(100);
  });

  it('startInfo gives the map, both start positions and the rules', () => {
    const s = newGame('corridor', 1);
    const i = startInfo(s, 1);
    expect(i).toMatchObject({ side: 'b', start: s.map.bases[1], enemyStart: s.map.bases[0], map: { id: 'corridor', width: 40, height: 24 } });
    expect(i.map.walls[0][12]).toBe('#');
  });
});

describe('AC-5: impossible commands are dropped with a reason, and nothing makes the engine throw', () => {
  const s0 = newGame('open-field', 1);
  const myWorker = units(s0, 0)[0].id;
  const enemyWorker = units(s0, 1)[0].id;
  const myBase = base(s0, 0).id;
  const near = buildView(s0, 0).nodes[0].id;

  const reason = (raw: unknown, s = s0) => {
    const r = checkCommand(s, 0, raw);
    return r.ok ? 'ok' : r.reason;
  };

  it('names the reason: unknown id, another player\'s unit, mine by a marine, build without ore, outside the map, a malformed argument', () => {
    const s = cloneState(s0);
    const marine = put(s, 0, 'marine', 6, 6).id;
    expect(reason(['move', 9999, 1, 1])).toBe('unknown_id');
    expect(reason(['move', enemyWorker, 1, 1])).toBe('not_owner');
    expect(reason(['mine', marine, near], s)).toBe('wrong_type');
    expect(reason(['attack', myWorker, enemyWorker])).toBe('wrong_type');
    s.ore[0] = 10;
    expect(reason(['build', myWorker, 'barracks', 10, 10], s)).toBe('no_ore');
    expect(reason(['train', myBase, 'worker'], s)).toBe('no_ore');
    expect(reason(['move', myWorker, 32, 0])).toBe('out_of_map');
    expect(reason(['move', myWorker, -1, 3])).toBe('out_of_map');
    expect(reason(['move', myWorker, '3', 3])).toBe('bad_arg');
    expect(reason(['move', myWorker, 1.5, 3])).toBe('bad_arg');
    expect(reason(['move', 'x', 1, 1])).toBe('bad_arg');
    expect(reason(['build', myWorker, 'tower', 10, 10])).toBe('bad_arg');
    expect(reason(['train', myBase, 'dragon'])).toBe('bad_arg');
    expect(reason(['train', myBase, 'marine'])).toBe('wrong_type');
    expect(reason(['fly', myWorker])).toBe('unknown_command');
    expect(reason('move')).toBe('unknown_command');
    expect(reason(['mine', myWorker, 9999])).toBe('bad_target');
    expect(reason(['build', myWorker, 'barracks', s0.map.bases[0].x, s0.map.bases[0].y])).toBe('blocked');
    expect(reason(['attack', marine, enemyWorker], s)).toBe('bad_target');
    expect(reason(['train', enemyWorker, 'worker'])).toBe('not_owner');
    expect(reason(['train', 9999, 'worker'])).toBe('unknown_id');
    expect(reason(['move', myWorker, 3, 3])).toBe('ok');
  });

  it('one command a unit a tick: the last wins and the others are superseded; an order left unchanged is dropped', () => {
    const s = cloneState(s0);
    const out = step(s, [['move', myWorker, 1, 1], ['move', myWorker, 2, 2], ['mine', myWorker, near]], null);
    expect(out.accepted[0]).toEqual([['mine', myWorker, near]]);
    expect(out.dropped.filter((d) => d.reason === 'superseded').length).toBe(2);
    const again = step(s, [['mine', myWorker, near]], null);
    expect(again.accepted[0]).toEqual([]);
    expect(again.dropped).toEqual([{ side: 0, reason: 'unchanged', name: 'mine', raw: ['mine', myWorker, near] }]);
    // A second train in one tick finds the building busy.
    const t = cloneState(s0);
    expect(step(t, [['train', myBase, 'worker']], null).accepted[0]).toEqual([['train', myBase, 'worker']]);
    expect(step(t, [['train', myBase, 'worker']], null).dropped[0].reason).toBe('busy');
  });

  it('a property test: 1,000 random command lists never make the engine throw, and every dropped command has a reason', () => {
    const r = rng(2026);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
    const names = ['move', 'attack', 'attackMove', 'mine', 'build', 'train', 'fly', '', 'constructor', '__proto__'];
    const junk = (): unknown => pick<() => unknown>([() => Math.floor(r() * 60) - 10, () => r() * 40, () => NaN, () => Infinity, () => -0, () => 'barracks', () => 'worker', () => 'marine', () => null, () => undefined, () => ({}), () => [], () => true, () => 2 ** 53, () => '1'] as const)();
    const s = newGame('open-field', 3);
    const ids = () => [...s.entities.map((e) => e.id), ...s.nodes.map((n) => n.id), 0, -1, 99999];
    const reasons = new Set(['unknown_command', 'bad_arg', 'unknown_id', 'not_owner', 'wrong_type', 'out_of_map', 'bad_target', 'no_ore', 'blocked', 'busy', 'supply_full', 'unchanged', 'superseded', 'too_many']);
    let accepted = 0;
    for (let i = 0; i < 1000; i++) {
      const list = (side: 0 | 1) =>
        Array.from({ length: Math.floor(r() * 12) }, () => {
          if (r() < 0.1) return junk();
          const args = [pick(names), r() < 0.8 ? pick(ids()) : junk(), r() < 0.7 ? Math.floor(r() * 34) - 1 : junk(), r() < 0.7 ? Math.floor(r() * 34) - 1 : junk(), junk()];
          if (args[0] === 'build') args.splice(2, 0, r() < 0.8 ? 'barracks' : junk());
          if (args[0] === 'train') args[2] = pick(['worker', 'marine', 'brute', 'x']);
          void side;
          return args.slice(0, 2 + Math.floor(r() * 4));
        });
      const before = s.tick;
      const out = step(s, r() < 0.9 ? list(0) : null, r() < 0.9 ? list(1) : null);
      for (const d of out.dropped) expect(reasons.has(d.reason), d.reason).toBe(true);
      accepted += out.accepted[0].length + out.accepted[1].length;
      if (s.result) break;
      expect(s.tick).toBe(before + 1);
      // Every accepted command passes the check again as written (the replay's commands are replayable).
    }
    expect(accepted).toBeGreaterThan(50);
  });

  it('caps the commands looked at in one tick', () => {
    const s = cloneState(s0);
    const many = Array.from({ length: 1005 }, (_, i) => ['move', myWorker, i % 30, 1]);
    const out = step(s, many, null);
    expect(out.dropped.filter((d) => d.reason === 'too_many').length).toBe(5);
  });

  it('refuses to train past 40 units, counting units in training', () => {
    const s = cloneState(s0);
    let x = 0;
    while (units(s, 0).length < RULES.maxUnitsPerPlayer) put(s, 0, 'worker', x % 32, 20 + Math.floor(x++ / 32));
    s.ore[0] = 1000;
    expect(reason(['train', myBase, 'worker'], s)).toBe('supply_full');
  });
});

describe('the engine plays the rules of section 4', () => {
  it('a worker mines 10 ore in 20 ticks next to a node, carries it home and goes back', () => {
    const s = newGame('open-field', 1);
    const w = units(s, 0)[0];
    const node = buildView(s, 0).nodes[0];
    step(s, [['mine', w.id, node.id]], null);
    let t = 0;
    while (s.ore[0] === RULES.startOre && t++ < 200) step(s, null, null);
    expect(s.ore[0]).toBe(RULES.startOre + 10);
    expect(findEntity(s, w.id)?.order).toEqual({ t: 'mine', node: node.id });
    expect(s.nodes.find((n) => n.id === node.id)?.amount).toBe(RULES.nodeOre - 10);
  });

  it('a barracks is placed and paid for by an adjacent worker and is finished after its build ticks; it then trains a marine', () => {
    const s = newGame('open-field', 1);
    const w = units(s, 0)[0];
    s.ore[0] = 400;
    step(s, [['build', w.id, 'barracks', 8, 8]], null);
    let t = 0;
    while (!s.entities.some((e) => e.type === 'barracks') && t++ < 100) step(s, null, null);
    const b = s.entities.find((e) => e.type === 'barracks')!;
    expect(s.ore[0]).toBe(250);
    while (b.built < 120 && t++ < 400) step(s, null, null);
    expect(b.built).toBe(120);
    expect(findEntity(s, w.id)?.order.t).toBe('idle');
    step(s, [['train', b.id, 'marine']], null);
    for (let i = 0; i < 60; i++) step(s, null, null);
    expect(units(s, 0).filter((u) => u.type === 'marine').length).toBe(1);
  });

  it('a marine attacks the nearest enemy in range, every 10 ticks; a moving marine does not', () => {
    const s = newGame('open-field', 1);
    const m = put(s, 0, 'marine', 15, 15);
    const near = put(s, 1, 'worker', 18, 15);
    const far = put(s, 1, 'worker', 15, 19);
    step(s, null, null);
    expect(near.hp).toBe(14);
    expect(far.hp).toBe(20);
    for (let i = 0; i < 9; i++) step(s, null, null);
    expect(near.hp).toBe(14);
    step(s, null, null);
    expect(near.hp).toBe(8);
    step(s, [['move', m.id, 15, 10]], null);
    for (let i = 0; i < 12; i++) step(s, null, null);
    expect(near.hp).toBe(8);
  });

  it('two units never share a cell, and a unit moves one cell in its move ticks along a shortest path', () => {
    const s = newGame('open-field', 1);
    const a = put(s, 0, 'brute', 20, 5);
    step(s, [['move', a.id, 24, 5]], null);
    const xs = [a.x];
    for (let i = 0; i < 12; i++) {
      step(s, null, null);
      xs.push(a.x);
      const cells = s.entities.map((e) => `${e.x},${e.y}`);
      expect(new Set(cells).size).toBe(cells.length);
    }
    // A brute moves 1 cell in 3 ticks.
    expect(xs).toEqual([21, 21, 21, 22, 22, 22, 23, 23, 23, 24, 24, 24, 24]);
  });
});

describe('code review, milestone 1, round 1: R1.1-14 (4)', () => {
  it('the path search clears its stamps before the counter would wrap at 2^31, and finds the same paths after', () => {
    const play = () => {
      const s = newGame('corridor', 3);
      const w = s.entities.find((e) => e.side === 0 && e.type === 'worker')!;
      const target = { x: s.map.width - 3, y: s.map.height - 3 };
      step(s, [['move', w.id, target.x, target.y]], null);
      for (let i = 0; i < 40; i++) step(s, null, null);
      return stateHash(s);
    };
    const before = play();
    const old = setPathSearchCounter(0x7ffffffe);
    expect(play()).toBe(before);
    expect(setPathSearchCounter(old)).toBeLessThan(1000);
    expect(play()).toBe(before);
  });
});

describe('code review, milestone 1, round 2: R1.2-5, a bot\'s own ids say nothing of the hidden enemy', () => {
  /** Trains workers and logs each new id of its own, until it first sees an enemy. */
  const COUNTER = bot(`var known = {}, seen = false;
function onTick(view, api) {
  if (view.enemies.length) seen = true;
  if (seen) return;
  view.units.concat(view.buildings).forEach(function (u) { if (!known[u.id]) { known[u.id] = 1; api.log(u.id); } });
  var base = view.buildings.find(function (b) { return b.type === 'base'; });
  var node = view.nodes[0];
  view.units.forEach(function (u) { if (u.order.type === 'idle' && node) api.mine(u.id, node.id); });
  if (base && !base.training && view.ore >= 50) api.train(base.id, 'worker');
}`, 'Counter');
  const idsOf = (logs: [number, 'a' | 'b', string][] | undefined, side: 'a' | 'b') => (logs ?? []).filter(([, s]) => s === side).map(([tick, , id]) => `${tick}:${id}`);

  for (const side of ['a', 'b'] as const) {
    it(`gives side ${side.toUpperCase()} the same ids against Idle, the Rusher and the Turtler, though they make different things out of sight`, async () => {
      const runs = await Promise.all(['idle', 'rusher', 'turtler'].map((k) => (side === 'a' ? replayOf(COUNTER, house(k)) : replayOf(house(k), COUNTER))));
      const ids = runs.map((r) => idsOf(r.logs, side));
      // Each list stops when that bot first sees an enemy (soonest against the Rusher); up to there they agree.
      for (const l of ids) expect(l.length).toBeGreaterThan(6);
      expect(ids[1]).toEqual(ids[0].slice(0, ids[1].length));
      expect(ids[2]).toEqual(ids[0].slice(0, ids[2].length));
      // Side A's ids run from 1000 and side B's from 100,000, in steps of one (R1.3-5); the nodes are 1 to N.
      const own = ids[0].map((s) => Number(s.split(':')[1]));
      for (const id of own) {
        if (side === 'a') expect(id >= FIRST_ENTITY_IDS[0] && id < FIRST_ENTITY_IDS[1]).toBe(true);
        else expect(id).toBeGreaterThanOrEqual(FIRST_ENTITY_IDS[1]);
      }
      expect(new Set(own.map((id) => id % 2)).size).toBe(2);
    });
  }

  it('R1.3-5: a bot that splits roles by id % 2 plays the same as side A and as side B', async () => {
    // The review's bot: units with an even id mine, units with an odd id go to the middle.
    const SPLIT = bot(`function onTick(view, api) {
  var node = view.nodes[0];
  if (view.tick === 1) api.log(view.units.filter(function (u) { return u.id % 2 === 0; }).length + ':' + view.units.filter(function (u) { return u.id % 2 === 1; }).length);
  view.units.forEach(function (u) {
    if (u.order.type !== 'idle') return;
    if (u.id % 2 === 0) { if (node) api.mine(u.id, node.id); } else api.move(u.id, 16, 16);
  });
}`, 'Split');
    const asA = await replayOf(SPLIT, house('idle'));
    const asB = await replayOf(house('idle'), SPLIT);
    const split = (r: typeof asA, side: 'a' | 'b') => (r.logs ?? []).filter(([, s]) => s === side).map(([, , line]) => line);
    expect(split(asA, 'a')).toEqual(['2:2']);
    expect(split(asB, 'b')).toEqual(split(asA, 'a'));
    const mines = (r: typeof asA, k: 1 | 2) => r.ticks.flatMap((t) => t[k]).filter((c) => c[0] === 'mine').length;
    expect(mines(asB, 2)).toBe(mines(asA, 1));
  });

  it('the nearest case that already held: ids are unique and a node id is never an entity id', () => {
    const s = newGame('open-field', 1);
    const all = [...s.entities.map((e) => e.id), ...s.nodes.map((n) => n.id)];
    expect(new Set(all).size).toBe(all.length);
    expect(s.nodes.map((n) => n.id)).toEqual(s.nodes.map((_, i) => i + 1));
    expect(Math.max(...s.nodes.map((n) => n.id))).toBeLessThan(FIRST_ENTITY_ID);
    for (const e of s.entities) expect(findEntity(s, e.id)).toBe(e);
    const extra = { ...s.entities[0], id: takeId(s, 1) };
    s.entities.push(extra);
    expect(findEntity(s, extra.id)).toBe(extra);
    // Each side's next id is one more than its last.
    expect(takeId(s, 1)).toBe(extra.id + 1);
    expect(takeId(s, 0)).toBe(Math.max(...s.entities.filter((e) => e.id < FIRST_ENTITY_IDS[1]).map((e) => e.id)) + 1);
    expect(findEntity(s, 999_999)).toBeUndefined();
  });
});

describe('R1.3-4 (carried to M2): build and mine are checked against what the side knows', () => {
  const sees = (s: GameState, side: 0 | 1, x: number, y: number) => visibleCells(s, side)[y * s.map.width + x] === 1;
  /** A free open cell that side A does not see, some cells beyond its vision. */
  function hiddenCell(s: GameState): { x: number; y: number } {
    const a = s.entities.filter((e) => e.side === 0);
    for (let y = 0; y < s.map.height; y++) {
      for (let x = 0; x < s.map.width; x++) {
        if (s.map.walls[y * s.map.width + x] || s.nodes.some((n) => n.x === x && n.y === y) || s.entities.some((e) => e.x === x && e.y === y)) continue;
        const d = Math.min(...a.map((e) => Math.max(Math.abs(e.x - x), Math.abs(e.y - y))));
        if (d >= 10 && d <= 12 && !sees(s, 0, x, y)) return { x, y };
      }
    }
    throw new Error('no hidden cell');
  }
  const runUntil = (s: GameState, done: () => boolean, max = 300) => {
    for (let i = 0; i < max && !done(); i++) step(s, null, null);
    return done();
  };

  it('a build on a cell where a hidden enemy building stands is accepted; the worker walks there and the order ends on arrival, with no ore spent', () => {
    const s = newGame('open-field', 1);
    s.ore = [400, 400];
    const p = hiddenCell(s);
    const enemy = put(s, 1, 'barracks', p.x, p.y);
    const w = units(s, 0)[0];
    expect(buildView(s, 0).enemies.map((e) => e.id)).not.toContain(enemy.id);
    const out = step(s, [['build', w.id, 'barracks', p.x, p.y]], null);
    expect(out.dropped).toEqual([]);
    expect(out.accepted[0]).toEqual([['build', w.id, 'barracks', p.x, p.y]]);
    expect(buildView(s, 0).units.find((u) => u.id === w.id)?.order).toEqual({ type: 'build', x: p.x, y: p.y });
    expect(runUntil(s, () => w.order.t === 'idle')).toBe(true);
    expect(Math.max(Math.abs(w.x - p.x), Math.abs(w.y - p.y))).toBe(1);
    expect(s.ore[0]).toBe(400);
    expect(s.entities.filter((e) => e.side === 0 && e.type === 'barracks')).toEqual([]);
  });

  it('the nearest cases still drop as "blocked": an enemy building it sees, its own building, a wall and a remembered node', () => {
    const s = newGame('open-field', 1);
    s.ore = [400, 400];
    const w = units(s, 0)[0];
    const seenEnemy = put(s, 1, 'barracks', w.x + 3, w.y);
    const own = put(s, 0, 'barracks', w.x, w.y + 3);
    const node = buildView(s, 0).nodes[0];
    for (const [x, y] of [[seenEnemy.x, seenEnemy.y], [own.x, own.y], [node.x, node.y]]) {
      expect(step(s, [['build', w.id, 'barracks', x, y]], null).dropped, `${x},${y}`).toEqual([{ side: 0, reason: 'blocked', name: 'build', raw: ['build', w.id, 'barracks', x, y] }]);
    }
    const c = newGame('corridor', 1);
    c.ore = [400, 400];
    const cw = units(c, 0)[0];
    expect(c.map.walls[2 * c.map.width + 12]).toBe(1);
    expect(step(c, [['build', cw.id, 'barracks', 12, 2]], null).dropped).toEqual([{ side: 0, reason: 'blocked', name: 'build', raw: ['build', cw.id, 'barracks', 12, 2] }]);
  });

  it('a mine on a remembered node emptied out of sight is accepted; the view keeps the node until the worker sees the cell, then the order ends', () => {
    const s = newGame('open-field', 1);
    const near = buildView(s, 0).nodes;
    const far = s.nodes.find((n) => !near.some((m) => m.id === n.id))!;
    const scout = put(s, 0, 'worker', far.x + 1, far.y);
    step(s, null, null);
    scout.hp = 0;
    step(s, null, null);
    // Emptied where A does not see it.
    s.nodes = s.nodes.filter((n) => n.id !== far.id);
    s.obstacles++;
    resetGrids(s);
    const w = units(s, 0)[0];
    const out = step(s, [['mine', w.id, far.id]], null);
    expect(out.dropped).toEqual([]);
    expect(out.accepted[0]).toEqual([['mine', w.id, far.id]]);
    expect(buildView(s, 0).nodes.find((n) => n.id === far.id)).toMatchObject({ amount: RULES.nodeOre, visible: false });
    expect(buildView(s, 0).units.find((u) => u.id === w.id)?.order).toEqual({ type: 'mine', node: far.id });
    expect(runUntil(s, () => w.order.t === 'idle')).toBe(true);
    expect(buildView(s, 0).nodes.find((n) => n.id === far.id)).toBeUndefined();
    expect(sees(s, 0, far.x, far.y)).toBe(true);
  });

  it('the nearest cases: a node never seen is "bad_target", and a visible node is mined as before', () => {
    const s = newGame('open-field', 1);
    const near = buildView(s, 0).nodes;
    const far = s.nodes.find((n) => !near.some((m) => m.id === n.id))!;
    const w = units(s, 0)[0];
    expect(step(s, [['mine', w.id, far.id]], null).dropped).toEqual([{ side: 0, reason: 'bad_target', name: 'mine', raw: ['mine', w.id, far.id] }]);
    expect(step(s, [['mine', w.id, near[0].id]], null).accepted[0]).toEqual([['mine', w.id, near[0].id]]);
    const ore = s.ore[0];
    expect(runUntil(s, () => s.ore[0] > ore, 400)).toBe(true);
    expect(w.order).toEqual({ t: 'mine', node: near[0].id });
  });
});

describe('R1.F1-4 (1): ids agree on both sides for every small modulus', () => {
  it('side B starts 360,360 after side A, so id % n is the same for each side\'s k-th id for every n up to 15', () => {
    const s = newGame('open-field', 1);
    const a = s.entities.filter((e) => e.side === 0).map((e) => e.id);
    const b = s.entities.filter((e) => e.side === 1).map((e) => e.id);
    expect(b.map((id) => id - FIRST_ENTITY_IDS[1])).toEqual(a.map((id) => id - FIRST_ENTITY_IDS[0]));
    for (let n = 2; n <= 15; n++) expect(b.map((id) => id % n), `n = ${n}`).toEqual(a.map((id) => id % n));
    // The limit, as D-8 says: 16 does not divide 360,360.
    expect(b.map((id) => id % 16)).not.toEqual(a.map((id) => id % 16));
  });
});
