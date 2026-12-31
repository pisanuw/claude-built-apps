/** Shared test helpers: the Node interpreter, a match between house bots, and a seeded random source. */
import { houseBot, playMatch, type BotSpec, type MatchOptions, type MatchOutcome, type Replay } from '../src/core/index.ts';
import { quickjsForNode } from '../src/worker/quickjs-node.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';

export const factory = quickjsForNode();

export function house(key: string): BotSpec {
  const b = houseBot(key);
  if (!b) throw new Error(`no house bot ${key}`);
  return { name: b.name, source: b.source, house: b.key };
}

export const bot = (source: string, name = 'Test bot'): BotSpec => ({ name, source, house: null });

export async function play(a: BotSpec, b: BotSpec, mapId = 'open-field', seed = 1, extra: Partial<MatchOptions> = {}): Promise<MatchOutcome> {
  return playMatch(factory, { mapId, seed, a, b, keepLogs: true, ...extra });
}

/**
 * A turn of the event loop. A match, or a tick of a sandbox, runs without yielding, and awaiting it yields only to
 * microtasks; a test of many in a row would otherwise keep vitest's worker from answering its runner for minutes on a
 * loaded CI host ("Timeout calling onTaskUpdate", D-120).
 */
export const turn = () => new Promise<void>((r) => setImmediate(r));

export async function replayOf(a: BotSpec, b: BotSpec, mapId = 'open-field', seed = 1, extra: Partial<MatchOptions> = {}): Promise<Replay> {
  await turn();
  const o = await play(a, b, mapId, seed, extra);
  if (o.kind !== 'replay') throw new Error(`no replay: ${JSON.stringify(o)}`);
  return o.replay;
}

/** mulberry32: a seeded random source for property tests. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The starter bot as it was at 1708872, whose replays test/fixtures/*-1708872.json hold (Manager's m3 evidence). Only
 * its third line, a comment, has changed since (m6a round 2, Manager's minor (d)); the source hash in a replay is of
 * the bytes, so these tests keep the old line and the fixtures stay as Manager recorded them.
 */
export const STARTER_NOW_LINE = '// The Docs page (/docs) has the rules and the whole API; each api call is also explained below.\n';
export const STARTER_1708872_LINE = '// The rules page, /docs, comes in a later version; each api call is explained below.\n';
export const STARTER_1708872 = (() => {
  if (STARTER_BOT.split(STARTER_NOW_LINE).length !== 2) throw new Error('the starter changed again: compare it with 1708872');
  return STARTER_BOT.replace(STARTER_NOW_LINE, STARTER_1708872_LINE);
})();
