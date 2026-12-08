/**
 * R6b.1-5 (4): a throw while putting the drops into words keeps the finished match; only the drops are left out.
 * dropSentence is made to throw here, in a file of its own, so the other tests keep the real table.
 */
import { describe, expect, it, vi } from 'vitest';
import { runRequest } from '../src/worker/run-match.ts';
import { factory } from './helpers.ts';

vi.mock('../src/core/engine.ts', async (real) => ({
  ...(await real<typeof import('../src/core/engine.ts')>()),
  dropSentence: () => {
    throw new Error('a sentence that throws');
  },
}));

const TICK3 = `function onTick(view, api) { if (view.tick === 3) api.move(999999, 1, 1); }`;

describe('R6b.1-5 (4): the drops cannot lose a finished match', () => {
  it('the replay comes back, the same as without drops, and the drops are absent', async () => {
    const req = { type: 'run' as const, mapId: 'open-field', seed: 1, source: TICK3, opponent: 'idle' };
    const plain = await runRequest(factory, req);
    const asked = await runRequest(factory, { ...req, drops: true });
    if (plain.type !== 'replay' || asked.type !== 'replay') throw new Error(JSON.stringify(asked).slice(0, 200));
    expect(Object.keys(asked)).not.toContain('drops');
    expect(JSON.stringify(asked.replay)).toBe(JSON.stringify(plain.replay));
  }, 60_000);
});
