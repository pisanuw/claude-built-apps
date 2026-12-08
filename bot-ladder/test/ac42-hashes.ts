/**
 * Writes test/fixtures/ac42-hashes.json: the SHA-256 of `JSON.stringify` of each AC-42 case's answer, as the page's
 * own `runRequest` gives it in Node. Run from bot-ladder/ with `node --experimental-strip-types test/ac42-hashes.ts` after a change
 * that is meant to change a replay; test/ac42.test.ts says when the file is out of date.
 */
import fs from 'node:fs';
import { sha256 } from '../src/core/sha256.ts';
import { runRequest } from '../src/worker/run-match.ts';
import { quickjsForNode } from '../src/worker/quickjs-node.ts';
import { AC42_CASES } from './ac42-cases.ts';

const out: Record<string, { hash: string; type: string; result: string }> = {};
for (const c of AC42_CASES) {
  const a = await runRequest(quickjsForNode(), { type: 'run', mapId: c.mapId, seed: c.seed, source: c.source, opponent: c.opponent });
  const r = a.type === 'replay' ? `${a.replay.result.winner} ${a.replay.result.reason} ${a.replay.result.forfeitReason ?? ''} tick ${a.replay.result.ticks}`.replace(/\s+/g, ' ') : a.type === 'load-error' ? `load-error ${a.status}` : a.type;
  out[c.name] = { hash: sha256(JSON.stringify(a)), type: a.type, result: r };
  console.log(`${c.name}: ${r}`);
}
fs.writeFileSync('test/fixtures/ac42-hashes.json', JSON.stringify(out, null, 1) + '\n');
