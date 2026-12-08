/**
 * AC-42, the hub's half: each of the 22 cases played by the hub's runner, in its worker thread with the hub's own
 * sandboxes, gives the answer whose SHA-256 bot-ladder/test/fixtures/ac42-hashes.json holds, which the page's worker
 * gives in a browser too (bot-ladder/e2e/hosts-replays.spec.ts). Every forfeit the hub records is the page's.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { houseBot, sha256 } from '../../bot-ladder/src/core/index.ts';
import { AC42_CASES } from '../../bot-ladder/test/ac42-cases.ts';
import { threadPlayer } from '../src/runner.ts';

const HASHES = JSON.parse(fs.readFileSync(new URL('../../bot-ladder/test/fixtures/ac42-hashes.json', import.meta.url), 'utf8')) as Record<string, { hash: string; result: string }>;

describe('AC-42: the hub\'s runner gives the page\'s answer in each of the 22 cases', () => {
  const play = threadPlayer();
  for (const c of AC42_CASES) {
    it(`${c.name} (${HASHES[c.name].result})`, async () => {
      const opp = houseBot(c.opponent)!;
      // The match as the page's worker names it (src/worker/run-match.ts): the visitor is "Your bot", logs kept.
      const r = await play({ mapId: c.mapId, seed: c.seed, keepLogs: true, a: { name: 'Your bot', source: c.source, house: null }, b: { name: opp.name, source: opp.source, house: opp.key } });
      expect(r.kind).toBe('done');
      if (r.kind !== 'done') return;
      const o = r.outcome;
      const answer = o.kind === 'load-error' ? { type: 'load-error', side: o.side === 0 ? 'a' : 'b', status: o.status, error: o.error } : { type: 'replay', replay: o.replay };
      expect(sha256(JSON.stringify(answer))).toBe(HASHES[c.name].hash);
    }, 30_000);
  }
});
