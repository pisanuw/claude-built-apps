/**
 * AC-97 with AC-46 (iii) (CR-10, CR-13), on real bots: work no built-in wrapper charges makes a tick run past
 * `tickBoundMs`; the host stops the play at that tick, the match is void, played again at the end of the round,
 * void again, and the bot is rejected. Here in Node at full CPU, where the same work takes about half the time it
 * takes at the hub's 0.5 CPU, so the bound is half the hub's too (50 ms; the load's in proportion); the hub's own
 * 100 ms at 0.5 CPU is the image test's (HANDOFF.md). A tick of the rope bot takes 500 to 800 ms here at full CPU.
 */
import { describe, expect, it } from 'vitest';
import { houseBot, sha256, type BotSpec } from '../../bot-ladder/src/core/index.ts';
import { runRequest } from '../../bot-ladder/src/worker/run-match.ts';
import { hubSandboxes } from '../src/interpreter.ts';
import { TIME_LIMIT_REASON, TIME_RULES } from '../src/limits.ts';
import { runRound } from '../src/round.ts';
import { threadPlayer, type Player } from '../src/runner.ts';
import type { Stop } from '../src/watch.ts';

/** The hub's rules, at full CPU: the bounds halved. */
const FULL_CPU = { ...TIME_RULES, tickBoundMs: TIME_RULES.tickBoundMs / 2, loadBoundMs: TIME_RULES.loadBoundMs / 2 };
const idle = houseBot('idle')!;
const IDLE: BotSpec = { name: idle.name, source: idle.source, house: 'idle' };
const mine = (source: string): BotSpec => ({ name: 'Your bot', source, house: null });

async function rejectedTwice(source: string, play: Player = threadPlayer({ rules: FULL_CPU })) {
  const t0 = Date.now();
  const out = await runRound([{ id: 'm', entries: ['mine', 'idle'], match: { mapId: 'open-field', seed: 1, keepLogs: false, a: mine(source), b: IDLE } }], { play });
  const end = out.ends[0];
  expect(end.kind, JSON.stringify(end).slice(0, 300)).toBe('void');
  const stops = (end as { stops: Stop[] }).stops;
  expect(stops).toHaveLength(2);
  for (const s of stops) {
    expect(s).toMatchObject({ reason: 'tick-bound', running: 0, counted: [{ bound: true }, { bound: false }] });
    // Stopped at the bound: within tickBoundMs plus 2 seconds of the tick's start, not at the backstop.
    expect(s.runningMs).toBeLessThan(FULL_CPU.tickBoundMs + 2_000);
    expect(s.wallMs).toBeLessThan(TIME_RULES.backstopMs);
  }
  expect([...out.rejected]).toEqual([['mine', TIME_LIMIT_REASON]]);
  return Date.now() - t0;
}

describe('AC-97 and AC-46 (iii): unpriced work ends in a rejection after two voids, each play stopped at the bound', () => {
  it('a rope of 4 MB compared 300 times a tick (`big + "y" < big`, read whole)', async () => {
    // `charCodeAt(5)` reads a rope's first piece only (about 100 ms a tick, under CI's bound some runs); `<` walks it all.
    await rejectedTwice('var n = 0, big = "a"; for (var k = 0; k < 22; k++) big = big + big; big.charCodeAt(0);\nfunction onTick() { for (var i = 0; i < 300; i++) { var y = big + "y"; if (y < big) n++; } }');
  }, 60_000);

  it('`for (k in o)` over an object of 60,000 keys, again and again in a tick', async () => {
    await rejectedTwice('var o = {}; for (var i = 0; i < 60000; i++) o["k" + i] = i;\nfunction onTick() { for (var j = 0; j < 200; j++) { for (var k in o) { break; } } }');
  }, 60_000);

  it('Reviewer\'s `try { null.x } catch` inside a 300-deep stack', async () => {
    await rejectedTwice('function deep(n) { if (n === 0) { for (var i = 0; i < 2000; i++) { try { null.x; } catch (e) {} } return 0; } return deep(n - 1) + 1; }\nfunction onTick() { deep(300); }');
  }, 60_000);

  it('a built-in route with its charge turned off in a test build (a text\'s characters): the rule holds for a built-in no charge sees', async () => {
    const source = 'function onTick() { for (var i = 0; i < 300; i++) "x".repeat(4000000).charCodeAt(1); }';
    await rejectedTwice(source, threadPlayer({ rules: FULL_CPU, threadUrl: new URL('./thread-uncharged.ts', import.meta.url) }));
    // The same bot with the charge on forfeits by the fuel, with no void: the charge prices it.
    const r = await threadPlayer()({ mapId: 'open-field', seed: 1, keepLogs: false, a: mine(source), b: IDLE });
    expect(r.kind).toBe('done');
    if (r.kind === 'done' && r.outcome.kind === 'replay') expect(r.outcome.replay.result).toMatchObject({ forfeit: 'a', forfeitReason: 'fuel' });
  }, 60_000);

  // AC-97's "where a bot of these kinds finishes inside 12 seconds" is the condition for comparing, not a time to
  // assert: the replay is compared whenever the play ends in one (R3b.2-3 (1), D-86).
  it('AC-97: a bot of these kinds that finishes (the 600-deep throw, priced by the fuel) gives the page\'s replay, byte for byte (R3b.1-6 (2))', async () => {
    const source = 'function deep(n) { if (n === 0) throw new Error("x"); return deep(n - 1) + 1; }\nfunction onTick() { for (var i = 0; i < 200; i++) { try { deep(600); } catch (e) {} } }';
    const hub = await threadPlayer()({ mapId: 'open-field', seed: 1, keepLogs: true, a: mine(source), b: IDLE });
    expect(hub.kind).toBe('done');
    if (hub.kind !== 'done' || hub.outcome.kind !== 'replay') throw new Error(JSON.stringify(hub).slice(0, 300));
    // The page's path (run-match.ts, as the page's worker runs it), on the same pinned build.
    const page = await runRequest(hubSandboxes(), { source, opponent: 'idle', mapId: 'open-field', seed: 1 } as never);
    expect(page.type).toBe('replay');
    expect(sha256(JSON.stringify({ type: 'replay', replay: hub.outcome.replay }))).toBe(sha256(JSON.stringify(page)));
  }, 60_000);

  it('the three house bots are not rejected: their matches end in results', async () => {
    const H = ['rusher', 'turtler'].map((k) => houseBot(k)!);
    const out = await runRound([{ id: 'h', entries: ['rusher', 'turtler'], match: { mapId: 'corridor', seed: 1, keepLogs: false, a: { name: H[0].name, source: H[0].source, house: H[0].key }, b: { name: H[1].name, source: H[1].source, house: H[1].key } } }, { id: 'i', entries: ['idle', 'rusher'], match: { mapId: 'open-field', seed: 1, keepLogs: false, a: IDLE, b: { name: H[0].name, source: H[0].source, house: H[0].key } } }], { play: threadPlayer() });
    expect(out.ends.map((e) => e.kind)).toEqual(['result', 'result']);
    expect(out.rejected.size).toBe(0);
  }, 60_000);
});
