/**
 * The image test's data (test/image/ac10-checks.ts) checked in Node: its list of globals is AC-10's own, from
 * bot-ladder/test/sandbox.test.ts, and every check passes on the hub's factory here, so a failure in the image is the
 * image's (Bot Ladder CR-16, AC-41).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BotSandbox } from '../../bot-ladder/src/core/index.ts';
import { hubSandboxes } from '../src/interpreter.ts';
import { AC10_CHECKS, AC10_LOADS, ALLOWED } from './image/ac10-checks.ts';

describe('the image test\'s AC-10 checks', () => {
  it('list the same globals as AC-10\'s test in bot-ladder', () => {
    const text = readFileSync(new URL('../../bot-ladder/test/sandbox.test.ts', import.meta.url), 'utf8');
    const block = /const ALLOWED = \[([\s\S]*?)\];/.exec(text);
    expect(block).not.toBeNull();
    const theirs = [...block![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(ALLOWED).toEqual(theirs);
  });

  it('pass in Node on the hub\'s own factory', async () => {
    const factory = hubSandboxes();
    for (const [expr, want] of AC10_CHECKS) {
      const l = BotSandbox.load(await factory(), 'function onTick(view, api) {}', { seed: 1, side: 0, info: {} });
      if (!l.ok) throw new Error(JSON.stringify(l));
      const r = l.sandbox.evalForTest(expr);
      l.sandbox.dispose();
      expect(r.ok ? JSON.parse(r.json) : r, expr).toEqual(want);
    }
    for (const [source, status] of AC10_LOADS) {
      const l = BotSandbox.load(await factory(), source, { seed: 1, side: 0, info: {} });
      expect(l.ok ? 'loaded' : l.status, source).toBe(status);
    }
  });
});
