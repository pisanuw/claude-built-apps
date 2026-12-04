/**
 * AC-42: the fixture of the 22 cases' answers is what the page's own `runRequest` gives in Node today. The hub's
 * runner (bot-ladder-worker/test/ac42.test.ts) and the page's worker in a browser (e2e/hosts-replays.spec.ts) are
 * each held to the same hashes, so the page and the hub give byte-identical replays (and forfeits).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../src/core/sha256.ts';
import { runRequest } from '../src/worker/run-match.ts';
import { AC42_CASES } from './ac42-cases.ts';
import { factory } from './helpers.ts';

const HASHES = JSON.parse(fs.readFileSync('test/fixtures/ac42-hashes.json', 'utf8')) as Record<string, { hash: string; type: string; result: string }>;

describe('AC-42: 22 fixed cases, one answer each', () => {
  it('22 cases with the kinds the criterion names, each in the fixture once', () => {
    expect(AC42_CASES).toHaveLength(22);
    expect(new Set(AC42_CASES.map((c) => c.name)).size).toBe(22);
    expect(Object.keys(HASHES).sort()).toEqual(AC42_CASES.map((c) => c.name).sort());
    const results = Object.values(HASHES).map((h) => h.result);
    for (const kind of [/ cap tick 3000$/, / forfeit fuel tick 99$/, / forfeit fuel tick 0$/, / forfeit memory /]) expect(results.some((r) => kind.test(r)), String(kind)).toBe(true);
    expect(AC42_CASES.filter((c) => /split\(\/,\/\)|\/\(\\d\)\\1\/\.test\(JSON\.stringify\(view\)\)/.test(c.source))).toHaveLength(2);
  });
  for (const c of AC42_CASES) {
    it(`${c.name}: the page's runRequest in Node gives the fixture's answer (${HASHES[c.name]?.result})`, async () => {
      const a = await runRequest(factory, { type: 'run', mapId: c.mapId, seed: c.seed, source: c.source, opponent: c.opponent });
      expect(sha256(JSON.stringify(a)), 'out of date: run test/ac42-hashes.ts if the change is meant').toBe(HASHES[c.name].hash);
    });
  }
});
