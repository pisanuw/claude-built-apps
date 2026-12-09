/**
 * CR-28 (AC-95): the page's practice-only hook MatchOptions.onDrop is never passed by the hub's runner, so the hub
 * does the same work as before and its output carries no drops. Three guards: no file of the runner names the hook;
 * a match spec cannot carry one into a thread (a function is not structured-cloneable); and a match the runner plays
 * in its thread gives the same replay, byte for byte, as playMatch with no hook (AC-42 holds every other case).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { houseBot, playMatch, sha256 } from '../../bot-ladder/src/core/index.ts';
import { hubSandboxes } from '../src/interpreter.ts';
import { threadPlayer } from '../src/runner.ts';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

describe('CR-28: the hub\'s runner passes no onDrop', () => {
  it('no file of the runner names the hook', () => {
    const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect(fs.readFileSync(path.join(SRC, f), 'utf8'), f).not.toMatch(/onDrop/);
  });

  it('a spec with a hook cannot reach a thread', () => {
    expect(() => structuredClone({ mapId: 'open-field', onDrop: () => {} })).toThrow();
  });

  it('a match with dropped commands, played in the runner\'s thread, gives the replay playMatch gives with no hook', async () => {
    const bad = 'function onTick(view, api) { api.move(999999, 1, 1); if (view.tick === 3) api.train(view.buildings[0].id, "brute"); }';
    const idle = houseBot('idle')!;
    const spec = { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: 'A bot', source: bad, house: null }, b: { name: idle.name, source: idle.source, house: idle.key } };
    const r = await threadPlayer()(spec);
    expect(r.kind).toBe('done');
    if (r.kind !== 'done' || r.outcome.kind !== 'replay') throw new Error('no replay');
    const plain = await playMatch(hubSandboxes(), spec);
    if (plain.kind !== 'replay') throw new Error('no replay');
    expect(sha256(JSON.stringify(r.outcome.replay))).toBe(sha256(JSON.stringify(plain.replay)));
  }, 60_000);
});
