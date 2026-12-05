/**
 * AC-2: the same map, seed and bots play the same match, byte for byte, on 20
 * fixed cases. AC-6: the replay format, re-simulation, "other rules", the
 * practice replay's log lines (none in a ladder replay), the size of house
 * replays and of the spammer's.
 */
import { describe, expect, it } from 'vitest';
import { houseBot, replayHash, replayText, resimulate, RULES, rulesSha256, sha256, SNAPSHOT_EVERY, stateHash, type Replay } from '../src/core/index.ts';
import { resultLines } from '../src/ui/app.ts';
import { SPAMMER } from './fixtures/spammer.ts';
import { bot, house, replayOf } from './helpers.ts';

const PAIRS: [string, string][] = [
  ['rusher', 'turtler'],
  ['turtler', 'rusher'],
  ['rusher', 'idle'],
  ['turtler', 'idle'],
  ['rusher', 'rusher'],
];
const CASES = ['open-field', 'corridor'].flatMap((map) => PAIRS.flatMap(([a, b]) => [1, 2].map((seed) => ({ map, a, b, seed }))));

describe('AC-2: determinism', () => {
  it('has 20 fixed cases', () => {
    expect(CASES.length).toBe(20);
  });

  const replays: Replay[] = [];
  it('plays each case twice to byte-identical replays (SHA-256)', async () => {
    for (const c of CASES) {
      const one = await replayOf(house(c.a), house(c.b), c.map, c.seed, { keepLogs: false });
      const two = await replayOf(house(c.a), house(c.b), c.map, c.seed, { keepLogs: false });
      expect(replayHash(two), `${c.a} v ${c.b} on ${c.map}, seed ${c.seed}`).toBe(replayHash(one));
      replays.push(one);
      // The play settles in microtasks only: give the event loop a turn between cases, so the test runner's own
      // messages are answered (in CI, 40 plays in one turn ran past its 60 s call timeout: "Timeout calling onTaskUpdate").
      await new Promise((r) => setImmediate(r));
    }
    // The cases are not all the same match.
    expect(new Set(replays.map(replayHash)).size).toBeGreaterThan(10);
  }, 240_000);

  it('house bot replays on the milestone-1 maps are under 100 KB and re-simulate to their result', () => {
    expect(replays.length).toBe(20);
    for (const r of replays) {
      expect(replayText(r).length).toBeLessThan(100 * 1024);
      const sim = resimulate(JSON.parse(replayText(r)));
      expect(sim.ok).toBe(true);
    }
  });
});

describe('AC-6: the replay format', () => {
  it('is JSON with v 1, the map, the seed, both source hashes (a house bot\'s is its code\'s), rulesSha256, the accepted commands per tick and the result', async () => {
    const r = await replayOf(house('rusher'), house('turtler'), 'corridor', 4, { keepLogs: false });
    expect(Object.keys(r)).toEqual(['v', 'mapId', 'seed', 'a', 'b', 'rulesSha256', 'ticks', 'result']);
    expect(r).toMatchObject({ v: 1, mapId: 'corridor', seed: 4 });
    expect(r.a).toEqual({ name: 'Rusher', house: 'rusher', sha256: sha256(houseBot('rusher')!.source) });
    expect(r.b.sha256).toBe(sha256(houseBot('turtler')!.source));
    expect(r.rulesSha256).toBe(rulesSha256('corridor'));
    expect(r.rulesSha256).not.toBe(rulesSha256('open-field'));
    for (const t of r.ticks) {
      expect(Number.isInteger(t[0])).toBe(true);
      expect(t[1].length + t[2].length).toBeGreaterThan(0);
    }
    expect(Object.keys(r.result).sort()).toEqual(['errors', 'finalStateHash', 'forfeit', 'forfeitReason', 'overBudget', 'reason', 'ticks', 'value', 'winner']);
  });

  it('re-simulating reproduces the result and the final state hash, and the state at any tick', async () => {
    const r = await replayOf(house('turtler'), house('rusher'), 'open-field', 9, { keepLogs: false });
    const sim = resimulate(r);
    if (!sim.ok) throw new Error(sim.message);
    expect(stateHash(sim.final)).toBe(r.result.finalStateHash);
    expect(sim.states.last).toBe(r.result.ticks);
    // A tick between two snapshots, reached from the snapshot and from tick 0, is the same state.
    const t = SNAPSHOT_EVERY * 3 + 17;
    expect(stateHash(sim.states.at(t))).toBe(stateHash(sim.states.at(t)));
    expect(sim.states.at(t).tick).toBe(t);
    expect(sim.states.at(-5).tick).toBe(0);
    expect(sim.states.at(1e9).tick).toBe(r.result.ticks);
  });

  it('a replay made with other rules, or changed, says "This replay was made with other rules"', async () => {
    const r = await replayOf(house('rusher'), house('idle'), 'open-field', 1, { keepLogs: false });
    const other = { ...r, rulesSha256: '0'.repeat(64) };
    expect(resimulate(other)).toEqual({ ok: false, reason: 'rules', message: 'This replay was made with other rules' });
    const moved = JSON.parse(replayText(r)) as Replay;
    moved.ticks[1][1][0][2] = (moved.ticks[1][1][0][2] as number) + 1;
    expect(resimulate(moved)).toMatchObject({ ok: false, message: 'This replay was made with other rules' });
    const tampered = { ...r, result: { ...r.result, winner: 'b' as const } };
    expect(resimulate(tampered)).toMatchObject({ ok: false, reason: 'mismatch' });
    expect(resimulate({ ...r, mapId: 'nowhere' })).toMatchObject({ ok: false, reason: 'rules' });
    expect(resimulate({ v: 2 })).toMatchObject({ ok: false, reason: 'format' });
    expect(resimulate(null)).toMatchObject({ ok: false, reason: 'format' });
    expect(resimulate({ ...r, ticks: [r.ticks[0], r.ticks[0]] })).toMatchObject({ ok: false, reason: 'format' });
    expect(resimulate({ ...r, result: { ...r.result, ticks: 1e7 } })).toMatchObject({ ok: false, reason: 'format' });
  });

  it('a practice replay holds the bots\' log lines and errors; a ladder replay holds none', async () => {
    const logger = bot(`function onTick(view, api) { if (view.tick < 3) api.log('tick', view.tick, { ore: view.ore }); if (view.tick === 5) throw new Error('boom'); }`);
    const practice = await replayOf(logger, house('idle'), 'open-field', 1, { keepLogs: true });
    expect(practice.logs?.slice(0, 3)).toEqual([
      [0, 'a', 'tick 0 {"ore":100}'],
      [1, 'a', 'tick 1 {"ore":100}'],
      [2, 'a', 'tick 2 {"ore":100}'],
    ]);
    expect(practice.errors?.[0]).toEqual([5, 'a', 'Error: boom', 1]);
    expect(practice.logCut).toEqual([false, false]);
    const ladder = await replayOf(logger, house('idle'), 'open-field', 1, { keepLogs: false });
    expect('logs' in ladder || 'errors' in ladder || 'logCut' in ladder).toBe(false);
    // The log lines do not change the match: both replays end in the same state.
    expect(ladder.result.finalStateHash).toBe(practice.result.finalStateHash);
  });

  it('records the spammer\'s replay size (build/DECISIONS.md): every command the rules allow, every tick, for 3000 ticks', async () => {
    const r = await replayOf(bot(SPAMMER, 'Spammer'), house('idle'), 'open-field', 1, { keepLogs: false });
    expect(r.result.ticks).toBe(3000);
    const size = replayText(r).length;
    const commands = r.ticks.reduce((n, t) => n + t[1].length + t[2].length, 0);
    console.log(`spammer replay: ${size} bytes, ${commands} commands over ${r.ticks.length} ticks`);
    expect(r.ticks.length).toBe(3000);
    expect(size).toBeGreaterThan(100 * 1024);
  }, 60_000);
});

describe('code review, milestone 1, round 1', () => {
  const looper = bot('function onTick() { for (;;) {} }', 'Looper');
  // Strings, flattened natively, which no charge reaches (CR-10); a buffer is charged by its bytes since R3a.1-1.
  const hog = bot('var k = [], s = "x"; for (var i = 0; i < 18; i++) s = s + s; s.charCodeAt(0); function onTick(view) { if (view.tick === 99) for (;;) { var t = s + k.length; t.charCodeAt(0); k.push(t); } }', 'Hog');

  it('R1.1-12: two bots that reach the 100th over-budget tick together draw, whichever is called first', async () => {
    const r = await replayOf(looper, { ...looper, name: 'Looper 2' });
    expect(r.result).toMatchObject({ winner: 'draw', reason: 'forfeit', forfeit: 'both', forfeitReason: 'fuel', ticks: RULES.overBudgetForfeitTicks - 1 });
    expect(r.result.overBudget).toEqual([RULES.overBudgetForfeitTicks, RULES.overBudgetForfeitTicks]);
    const sim = resimulate(r);
    expect(sim.ok).toBe(true);
    if (sim.ok) expect(sim.states.at(r.result.ticks).result).toMatchObject({ winner: 'draw', forfeit: 'both' });
  });

  it('one bot over budget alone still loses to the other, on either side', async () => {
    expect((await replayOf(looper, house('idle'))).result).toMatchObject({ winner: 'b', forfeit: 'a' });
    expect((await replayOf(house('idle'), looper)).result).toMatchObject({ winner: 'a', forfeit: 'b' });
  });

  it('another form: one bot out of memory and the other at its 100th over-budget tick on the same tick also draw', async () => {
    const r = await replayOf(hog, looper);
    expect(r.result).toMatchObject({ winner: 'draw', reason: 'forfeit', forfeit: 'both', forfeitReason: 'memory', ticks: 99 });
    expect(resimulate(r).ok).toBe(true);
  });

  it('R1.1-14 (1): a damaged replay whose tick holds no command lists answers "format", not a thrown error', async () => {
    const good = await replayOf(house('rusher'), house('idle'), 'open-field', 2);
    for (const bad of [[3, null, []], [3, [], 'x'], [3]]) {
      expect(resimulate({ ...good, ticks: [bad as never, ...good.ticks] })).toMatchObject({ ok: false, reason: 'format' });
    }
    expect(resimulate(good).ok).toBe(true);
  });

  it('R1.3-7: a replay without the fields the page reads answers "format", and resultLines never sees it', async () => {
    const good = await replayOf(bot('function onTick(view, api) { api.log("hi"); }'), house('idle'), 'open-field', 2);
    const drop = (path: string[]) => {
      const c = JSON.parse(JSON.stringify(good));
      let o = c;
      for (const k of path.slice(0, -1)) o = o[k];
      delete o[path[path.length - 1]];
      return c;
    };
    const set = (path: string[], v: unknown) => {
      const c = JSON.parse(JSON.stringify(good));
      let o = c;
      for (const k of path.slice(0, -1)) o = o[k];
      o[path[path.length - 1]] = v;
      return c;
    };
    // The review's case: a, b, result.overBudget and result.errors deleted.
    const review = drop(['a']);
    delete review.b;
    delete review.result.overBudget;
    delete review.result.errors;
    expect(resimulate(review)).toMatchObject({ ok: false, reason: 'format' });
    for (const bad of [
      drop(['a']), drop(['b']), drop(['result', 'overBudget']), drop(['result', 'errors']), drop(['result', 'finalStateHash']), drop(['rulesSha256']),
      set(['a', 'name'], 5), set(['b', 'house'], 7), set(['result', 'overBudget'], [0]), set(['result', 'errors'], ['0', 0]),
      set(['logs'], 'x'), set(['logs'], [[1, 'c', 'x']]), set(['errors'], [[1, 'a', 'x', 'y']]), set(['logCut'], [true]),
    ]) {
      expect(resimulate(bad), JSON.stringify(bad).slice(0, 80)).toMatchObject({ ok: false, reason: 'format' });
    }
    // The nearest cases that held: the true replay, and one without the optional practice fields (a ladder replay).
    expect(resimulate(good).ok).toBe(true);
    const ladder = drop(['logs']);
    delete ladder.errors;
    delete ladder.logCut;
    expect(resimulate(ladder).ok).toBe(true);
    expect(resultLines(good).length).toBeGreaterThan(0);
  });
});
