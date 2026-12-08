// @vitest-environment jsdom
/**
 * AC-95 and AC-96 (CR-28): the commands the engine drops leave it by one practice-only hook, MatchOptions.onDrop,
 * and the reason table beside DropReason turns each reason code into a sentence; the page's worker carries them when
 * the page asks, and the bot console shows the player's own, with a cap of their own. No replay byte changes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  cloneState,
  DROP_SENTENCES,
  dropSentence,
  MAX_COMMANDS_PER_TICK,
  newGame,
  resetGrids,
  step,
  takeId,
  type DropReason,
  type Entity,
  type GameState,
  type ShownDropReason,
} from '../src/core/engine.ts';
import { houseBot } from '../src/core/house/index.ts';
import { playMatch } from '../src/core/match.ts';
import { RULES } from '../src/core/rules.ts';
import { buildView } from '../src/core/view.ts';
import { BotConsole, CONSOLE_EMPTY, CONSOLE_EMPTY_RUN, DROPS_CUT, LOG_CUT, NOTHING_THIS_TICK } from '../src/ui/console.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';
import type { PracticeDrops } from '../src/worker/protocol.ts';
import { commandText, DROPS_PER_MATCH, runRequest } from '../src/worker/run-match.ts';
import { AC42_CASES } from './ac42-cases.ts';
import { factory } from './helpers.ts';

afterEach(() => document.body.replaceChildren());

function put(s: GameState, side: 0 | 1, type: Entity['type'], x: number, y: number, extra: Partial<Entity> = {}): Entity {
  const e: Entity = { id: takeId(s, side), side, type, x, y, hp: 40, order: { t: 'idle' }, moveCd: 0, atkCd: 0, carry: 0, work: 0, phase: 0, built: type === 'barracks' ? 120 : 1, training: null, ...extra };
  s.entities.push(e);
  if (type === 'base' || type === 'barracks') s.obstacles++;
  resetGrids(s);
  return e;
}

/** The drops of one step of side A's commands, with their sentences from the state the step began with. */
function dropsOf(s: GameState, cmds: unknown[]): [DropReason, string | null][] {
  const before = cloneState(s);
  return step(s, cmds, null).dropped.filter((d) => d.side === 0).map((d) => [d.reason, dropSentence(d.reason, d.raw, { state: before, side: 0 })]);
}

const TICK3 = `function onTick(view, api) {
  if (view.tick === 3) {
    api.train(view.buildings[0].id, "brute");
    api.move(999999, 1, 1);
  }
}`;

describe('AC-95: one sentence for each reason of the table, from the engine\'s reason code', () => {
  const s0 = newGame('open-field', 1);
  const w = s0.entities.find((e) => e.side === 0 && e.type === 'worker')!.id;
  const base = s0.entities.find((e) => e.side === 0 && e.type === 'base')!.id;
  const enemy = s0.entities.find((e) => e.side === 1 && e.type === 'worker')!.id;
  const node = buildView(s0, 0).nodes[0].id;

  it('each reason happens once, and its sentence is the one a bot writer reads', () => {
    const seen = new Map<string, string>();
    const one = (cmds: unknown[], s = cloneState(s0)) => {
      const d = dropsOf(s, cmds);
      expect(d, JSON.stringify(cmds)).toHaveLength(1);
      return d[0];
    };
    const expectDrop = (key: string, got: [DropReason, string | null], reason: DropReason, sentence: string) => {
      expect(got, key).toEqual([reason, sentence]);
      seen.set(key, reason);
    };
    expectDrop('unknown command', one([['fly', w]]), 'unknown_command', '"fly" is not a command; the commands are move, attack, attackMove, mine, build and train');
    expectDrop('not a list', one(['move']), 'unknown_command', 'it is not a command: a command is a list that starts with its name');
    expectDrop('malformed', one([['move', w, '3', 3]]), 'bad_arg', 'move needs a unit id, x and y as whole numbers');
    expectDrop('malformed train', one([['train', base, 'dragon']]), 'bad_arg', 'train needs a building id and a unit type: worker, marine or brute');
    expectDrop('malformed build', one([['build', w, 'tower', 3, 3]]), 'bad_arg', "build needs a worker id, 'barracks' and the cell's x and y as whole numbers");
    expectDrop('malformed attack', one([['attack', 'x', enemy]]), 'bad_arg', 'attack needs your unit id and the target id as whole numbers');
    expectDrop('malformed mine', one([['mine', w, 'n']]), 'bad_arg', 'mine needs a worker id and a node id as whole numbers');
    expectDrop('unknown id', one([['move', 999999, 1, 1]]), 'unknown_id', 'there is no unit or building 999999');
    expectDrop("another player's unit", one([['move', enemy, 1, 1]]), 'not_owner', `${enemy} is not one of your units or buildings`);
    const withMarine = cloneState(s0);
    const marine = put(withMarine, 0, 'marine', 8, 8).id;
    expectDrop('mine by a marine', one([['mine', marine, node]], withMarine), 'wrong_type', 'a marine cannot mine; only workers mine');
    expectDrop('build by a marine', one([['build', marine, 'barracks', 10, 10]], cloneState(withMarine)), 'wrong_type', 'a marine cannot build; only workers build');
    expectDrop('attack by a worker', one([['attack', w, enemy]]), 'wrong_type', 'a worker cannot attack; only marines and brutes attack');
    expectDrop('move by a base', one([['move', base, 1, 1]]), 'wrong_type', 'a base cannot move; only workers, marines and brutes move');
    // R6b.1-3: attackMove has its own words, not attack's.
    expectDrop('attackMove by a worker', one([['attackMove', w, 3, 3]]), 'wrong_type', 'a worker cannot attackMove; only marines and brutes do');
    expectDrop('a base trains a brute', one([['train', base, 'brute']]), 'wrong_type', 'a base trains only workers');
    expectDrop('a worker trains', one([['train', w, 'worker']]), 'wrong_type', 'a worker cannot train; bases and barracks train units');
    const site = cloneState(s0);
    const rax = put(site, 0, 'barracks', 9, 9, { built: 3 }).id;
    expectDrop('an unfinished barracks', one([['train', rax, 'marine']], site), 'wrong_type', 'the barracks is not finished yet');
    // R6b.1-3: a barracks never trains a worker, finished or not, so waiting would not help.
    expectDrop('an unfinished barracks asked for a worker', one([['train', rax, 'worker']], cloneState(site)), 'wrong_type', 'a barracks trains only marines and brutes');
    const done = cloneState(s0);
    const rax2 = put(done, 0, 'barracks', 9, 9).id;
    done.ore[0] = 1000;
    expectDrop('a barracks trains a worker', one([['train', rax2, 'worker']], done), 'wrong_type', 'a barracks trains only marines and brutes');
    expectDrop('outside the map', one([['move', w, 32, 0]]), 'out_of_map', '32, 0 is outside the map, which is 32 by 32 (x and y from 0)');
    expectDrop('build outside the map', one([['build', w, 'barracks', -1, 5]]), 'out_of_map', '-1, 5 is outside the map, which is 32 by 32 (x and y from 0)');
    expectDrop('a node it does not know', one([['mine', w, 999]]), 'bad_target', 'your side knows no ore node 999');
    const fight = cloneState(s0);
    const m2 = put(fight, 0, 'marine', 8, 8).id;
    expectDrop('an enemy it cannot see', one([['attack', m2, enemy]], fight), 'bad_target', `your side cannot see an enemy ${enemy} now`);
    // R6b.1-3: an attack on your own unit or building is not about sight.
    expectDrop('an attack on your own worker', one([['attack', m2, w]], cloneState(fight)), 'bad_target', `${w} is one of your own`);
    expectDrop('an attack on your own base', one([['attack', m2, base]], cloneState(fight)), 'bad_target', `${base} is one of your own`);
    const poor = cloneState(s0);
    poor.ore[0] = 10;
    expectDrop('build without enough ore', one([['build', w, 'barracks', 10, 10]], poor), 'no_ore', `a barracks costs ${RULES.buildings.barracks.cost} ore, more than you have`);
    expectDrop('no ore to train', one([['train', base, 'worker']], cloneState(poor)), 'no_ore', `a worker costs ${RULES.units.worker.cost} ore, more than you have`);
    const b0 = s0.map.bases[0];
    expectDrop('a taken cell', one([['build', w, 'barracks', b0.x, b0.y]]), 'blocked', `the cell ${b0.x}, ${b0.y} is a wall or taken, as far as your side knows`);
    const busy = cloneState(s0);
    busy.entities.find((e) => e.id === base)!.training = { type: 'worker', left: 10 };
    expectDrop('already training', one([['train', base, 'worker']], busy), 'busy', 'the base is already training a unit');
    const full = cloneState(s0);
    full.ore[0] = 100000;
    for (let i = 0; full.entities.filter((e) => e.side === 0 && e.type !== 'base').length < RULES.maxUnitsPerPlayer; i++) put(full, 0, 'worker', 10 + (i % 10), 12 + Math.floor(i / 10));
    expectDrop('a full supply', one([['train', base, 'worker']], full), 'supply_full', `you have ${RULES.maxUnitsPerPlayer} units, the most a player may have (units in training count)`);
    // The second check of a tick: two trains, the second finds the ore spent by the first.
    const two = cloneState(s0);
    const rax3 = put(two, 0, 'barracks', 9, 9).id;
    two.ore[0] = RULES.units.worker.cost + 10;
    expectDrop('ore spent earlier in the tick', one([['train', base, 'worker'], ['train', rax3, 'marine']], two), 'no_ore', `a marine costs ${RULES.units.marine.cost} ore, more than you have`);
    const many = Array.from({ length: MAX_COMMANDS_PER_TICK + 1 }, () => ['move', 999999, 1, 1]);
    const dm = dropsOf(cloneState(s0), many);
    expectDrop('too many', dm[dm.length - 1], 'too_many', `only the first ${MAX_COMMANDS_PER_TICK} commands of a tick are read`);
    // Every reason of the table happened.
    expect([...new Set(seen.values())].sort()).toEqual(Object.keys(DROP_SENTENCES).sort());
  });

  it('superseded and unchanged have no sentence and are not in the table', () => {
    const s = cloneState(s0);
    const d = dropsOf(s, [['move', w, 1, 1], ['move', w, 2, 2]]);
    expect(d).toEqual([['superseded', null]]);
    expect(dropsOf(s, [['move', w, 2, 2]])).toEqual([['unchanged', null]]);
    expect(Object.keys(DROP_SENTENCES)).not.toContain('superseded');
    expect(Object.keys(DROP_SENTENCES)).not.toContain('unchanged');
  });

  it('a command in words', () => {
    expect(commandText(['train', 1000, 'brute'])).toBe('train brute');
    expect(commandText(['move', 999999, 1, 1])).toBe('move to 1, 1');
    expect(commandText(['attackMove', 1, 4, 5])).toBe('attackMove to 4, 5');
    expect(commandText(['attack', 1, 12])).toBe('attack 12');
    expect(commandText(['mine', 1, 7])).toBe('mine node 7');
    expect(commandText(['build', 1, 'barracks', 3, 4])).toBe('build barracks at 3, 4');
    expect(commandText(['fly', 1])).toBe('fly');
    expect(commandText(['x'.repeat(50)])).toBe('x'.repeat(20));
    expect(commandText(['move', 1, { a: 1 }, null])).toBe('move to object, null');
    expect(commandText('move')).toBe('a command that is not a list with a name');
  });
});

describe('AC-95: the worker carries the drops when the page asks, and no replay byte changes', () => {
  it('the tick-3 bot: two entries, for ticks 3 and 3, with their sentences', async () => {
    const a = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: TICK3, opponent: 'idle', drops: true });
    if (a.type !== 'replay') throw new Error(JSON.stringify(a));
    expect(a.drops).toEqual({
      list: [
        { tick: 3, side: 'a', command: 'train brute', reason: 'a base trains only workers' },
        { tick: 3, side: 'a', command: 'move to 1, 1', reason: 'there is no unit or building 999999' },
      ],
      cut: [false, false],
    });
  });

  it('the answer without `drops` is as before, and with it the replay is the same byte for byte', async () => {
    for (const c of [AC42_CASES[0], ...AC42_CASES.filter((x) => x.source !== STARTER_BOT).slice(0, 3)]) {
      const req = { type: 'run' as const, mapId: c.mapId, seed: c.seed, source: c.source, opponent: c.opponent };
      const plain = await runRequest(factory, req);
      const asked = await runRequest(factory, { ...req, drops: true });
      expect(Object.keys(plain), c.name).not.toContain('drops');
      expect(asked.type, c.name).toBe(plain.type);
      if (plain.type === 'replay' && asked.type === 'replay') expect(JSON.stringify(asked.replay), c.name).toBe(JSON.stringify(plain.replay));
    }
  }, 60_000);

  it('playMatch with onDrop and without: the same replay, byte for byte, and the hook sees every drop the engine logs', async () => {
    const rusher = houseBot('rusher')!;
    const bad = STARTER_BOT.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}  api.move(999999, 1, 1); if (view.units[0]) { api.move(view.units[0].id, 1, 1); api.move(view.units[0].id, 2, 2); }\n`);
    const opts = { mapId: 'corridor', seed: 5, keepLogs: true, a: { name: 'Your bot', source: bad, house: null }, b: { name: rusher.name, source: rusher.source, house: 'rusher' } };
    const seen: DropReason[] = [];
    const withHook = await playMatch(factory, { ...opts, onDrop: (_t, _s, _r, reason) => seen.push(reason) });
    const without = await playMatch(factory, opts);
    if (withHook.kind !== 'replay' || without.kind !== 'replay') throw new Error('no replay');
    expect(JSON.stringify(withHook.replay)).toBe(JSON.stringify(without.replay));
    expect(seen).toContain('unknown_id');
    expect(seen).toContain('superseded');
  }, 60_000);

  it('superseded and unchanged drops are not in the result; each player keeps its first 100, and says when there were more', async () => {
    const every = `function onTick(view, api) { api.move(999999, 1, 1); var u = view.units[0]; if (u) { api.move(u.id, 1, 1); api.move(u.id, 1, 1); } }`;
    const a = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: every, opponent: 'idle', drops: true });
    if (a.type !== 'replay' || !a.drops) throw new Error('no drops');
    expect(a.drops.list.filter((d) => d.side === 'a')).toHaveLength(DROPS_PER_MATCH);
    expect(a.drops.list.every((d) => d.reason === 'there is no unit or building 999999')).toBe(true);
    expect(a.drops.cut).toEqual([true, false]);
    expect(a.drops.list.map((d) => d.tick)).toEqual(Array.from({ length: DROPS_PER_MATCH }, (_, i) => i));
  }, 60_000);

  it('a match with no bad command carries an empty list', async () => {
    const a = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: 'function onTick(view, api) {}', opponent: 'idle', drops: true });
    if (a.type !== 'replay') throw new Error('no replay');
    expect(a.drops).toEqual({ list: [], cut: [false, false] });
  }, 60_000);
});

describe('AC-96: the bot console shows the player\'s own dropped commands', () => {
  const replayWith = async (source: string) => {
    const a = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source, opponent: 'idle', drops: true });
    if (a.type !== 'replay') throw new Error('no replay');
    return a;
  };
  const mk = () => {
    const box = document.createElement('div');
    document.body.append(box);
    return new BotConsole(box);
  };

  it('a line "Tick 3: train brute was dropped: a base trains only workers", for the tick shown; the opponent\'s are not shown', async () => {
    const a = await replayWith(TICK3);
    const drops: PracticeDrops = { list: [...a.drops!.list, { tick: 4, side: 'b', command: 'move to 1, 1', reason: 'the opponent\'s' }], cut: [false, true] };
    const c = mk();
    c.setReplay(a.replay, drops);
    const lines = [...c.list.querySelectorAll('li')];
    expect(lines.map((l) => l.textContent)).toEqual(['Tick 3: train brute was dropped: a base trains only workers', 'Tick 3: move to 1, 1 was dropped: there is no unit or building 999999']);
    expect(lines.every((l) => l.classList.contains('console-drop'))).toBe(true);
    // The opponent's cut does not show either.
    expect(c.list.textContent).not.toContain(DROPS_CUT);
    c.showTick(3);
    expect(lines.every((l) => l.getAttribute('aria-current') === 'true')).toBe(true);
    c.showTick(4);
    expect(lines.some((l) => l.getAttribute('aria-current'))).toBe(false);
    (c.root.querySelector('#console-only-tick') as HTMLInputElement).click();
    expect(c.list.children).toHaveLength(0);
    expect(c.root.querySelector('.console-quiet')!.textContent).toBe(NOTHING_THIS_TICK);
    c.showTick(3);
    expect(c.list.children).toHaveLength(2);
  }, 60_000);

  it('a cap of its own: 100 drop lines and "Dropped commands cut off", apart from the log lines and their own note', async () => {
    const both = `function onTick(view, api) { api.move(999999, 1, 1); api.log("t" + view.tick); }`;
    const a = await replayWith(both);
    const c = mk();
    c.setReplay(a.replay, a.drops);
    const drops = c.list.querySelectorAll('li.console-drop');
    const logs = c.list.querySelectorAll('li.console-log');
    expect(drops).toHaveLength(100);
    expect(logs).toHaveLength(RULES.logLinesPerMatch);
    const notes = [...c.list.querySelectorAll('li.console-note')].map((n) => n.textContent);
    expect(notes).toEqual([LOG_CUT, DROPS_CUT]);
  }, 60_000);

  it('a stored replay holds no drops, and the console says nothing about them', async () => {
    const a = await replayWith(TICK3);
    const c = mk();
    c.setReplay(a.replay);
    expect(c.list.querySelectorAll('li.console-drop')).toHaveLength(0);
    expect(c.root.textContent).not.toMatch(/dropped/i);
    expect(c.root.querySelector('.console-empty')!.textContent).toBe(CONSOLE_EMPTY);
    c.setReplay(a.replay, { list: [], cut: [false, false] });
    expect(c.root.querySelector('.console-empty')!.textContent).toBe(CONSOLE_EMPTY_RUN);
    c.setReplay(null, a.drops);
    expect(c.list.children).toHaveLength(0);
    expect(c.root.querySelector('.console-empty')!.textContent).toBe(CONSOLE_EMPTY);
  }, 60_000);
});

describe('AC-95: the table has a sentence for each reason it holds', () => {
  it('every key is a reason the engine can give', () => {
    const keys = Object.keys(DROP_SENTENCES) as ShownDropReason[];
    expect(keys).toHaveLength(12);
    for (const k of keys) expect(typeof DROP_SENTENCES[k]).toBe('function');
  });
});
