/**
 * AC-99 (g), the hub's test of the floor: two bots that each spend about 97% of their fuel on every tick on the row
 * with the highest ratio of native time to charge (`split(/,/)`, 8.5 in D-67's measure) play the tick cap on the
 * hub's runner. The match ends with a result inside the 20-second backstop, and neither bot's own calls reach AC-46
 * (ii)'s 12 seconds. Here at full CPU; the time is written to build/DECISIONS.md beside AC-59's sample, and the same
 * at the hub's 0.5 CPU is the image test's.
 */
import { describe, expect, it } from 'vitest';
import { TIME_RULES } from '../src/limits.ts';
import { threadPlayer } from '../src/runner.ts';

const UNIT = '{"id":12,"type":"worker","x":31,"y":17,"hp":40,"order":{"type":"mine","node":3}},';
/** View-like JSON of L characters, as AC-99's threshold rows make it. */
const text = (L: number) => JSON.stringify(UNIT.repeat(Math.ceil(L / UNIT.length)).slice(0, L).replace(/11|22|33|44|55|66|77|88|99|00/g, '12'));
/**
 * Two splits of 2,150 characters a tick: 2,196 is the longest text with no over-budget tick in a whole match and
 * 2,219 has 9, so at 2,150 a tick spends about 97% of its fuel (a fuel count, the same on every run).
 */
export const G_BOT = `var t = ${text(2150)}; t.charCodeAt(0);\nfunction onTick(view, api) { var n = 0; for (var i = 0; i < 2; i++) n += t.split(/,/).length; if (n < 0) api.log(n); }`;

describe('AC-99 (g) on the hub\'s runner', () => {
  it('two bots at about 97% of their fuel on split(/,/) every tick play 3,000 ticks to a result inside the backstop, neither near AC-46 (ii)', async () => {
    const r = await threadPlayer()({ mapId: 'open-field', seed: 1, keepLogs: false, a: { name: 'A', source: G_BOT, house: null }, b: { name: 'B', source: G_BOT, house: null } });
    expect(r.kind).toBe('done');
    if (r.kind !== 'done' || r.outcome.kind !== 'replay') return;
    expect(r.outcome.replay.result).toMatchObject({ reason: 'cap', ticks: 3000, overBudget: [0, 0] });
    expect(r.wallMs).toBeLessThan(TIME_RULES.backstopMs);
    for (const ms of r.callMs) expect(ms).toBeLessThan(TIME_RULES.sumMs);
    console.log(`AC-99 (g) pair at full CPU: ${Math.round(r.wallMs)} ms in all, calls ${r.callMs.map((m) => Math.round(m)).join(' and ')} ms, longest tick ${r.longestTickMs.map((m) => m.toFixed(1)).join(' and ')} ms`);
  }, 60_000);
});
