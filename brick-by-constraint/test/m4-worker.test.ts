/**
 * The search as its Web Worker runs it (AC-49): progress at least every
 * 1,000 moves, "Cancel" between runs keeping the best layout so far, the same
 * result as `improve` whatever the pauses, and an error message for a start
 * it cannot read. The worker's own file only wires this runner to a real
 * Worker (Playwright runs it: e2e/m4.spec.ts).
 */
import { describe, expect, it } from 'vitest';
import { improve } from '../src/core/improve';
import { LIMITS } from '../src/core/limits';
import { parseLayerText } from '../src/core/layer-text';
import type { Model } from '../src/core/model';
import { brickText, readBrickText, tileGreedy } from '../src/core/tiling';
import { sampleNamed } from '../src/samples';
import type { DoneMessage, FromWorker, StartMessage } from '../src/worker/protocol';
import { createRunner } from '../src/worker/runner';

const model = (name: string): Model => {
  const r = parseLayerText(sampleNamed(name)!.text);
  if (!r.ok) throw new Error(name);
  return r.model;
};
const start = (m: Model, seed = 1, effort: StartMessage['effort'] = 'normal'): StartMessage => ({ type: 'start', w: m.w, d: m.d, h: m.h, cells: m.cells, bricks: brickText(tileGreedy(m)), seed, effort });

describe('AC-49: the worker reports progress, hears "Cancel" and sends the best layout', () => {
  it('sends progress at least every 1,000 moves, then the same layout `improve` finds', async () => {
    expect(LIMITS.progressEvery).toBe(1000);
    const m = model('Arch');
    const sent: FromWorker[] = [];
    let pauses = 0;
    const runner = createRunner(
      (x) => sent.push(x),
      async () => {
        pauses += 1;
      },
    );
    await runner.onMessage(start(m));
    const progress = sent.filter((x) => x.type === 'progress');
    const done = sent.at(-1) as DoneMessage;
    expect(done.type).toBe('done');
    expect(progress[0]).toEqual({ type: 'progress', done: 0, total: done.total });
    for (let i = 1; i < progress.length; i += 1) {
      const p = progress[i];
      if (p.type !== 'progress') continue;
      const before = progress[i - 1];
      if (before.type === 'progress') expect(p.done - before.done).toBeLessThanOrEqual(1000);
    }
    expect(progress.at(-1)).toEqual({ type: 'progress', done: done.total, total: done.total });
    expect(pauses).toBe(Math.ceil(done.total / 1000) - 1);
    expect(done.stopped).toBe(false);
    const expected = improve(m, tileGreedy(m), 1, 'normal');
    expect(done.bricks).toBe(brickText(expected.bricks));
    expect(done.best).toEqual(expected.best);
    expect(done.start).toEqual(expected.start);
  });

  it('the pause does not change the result: every 7 moves or every 1,000 gives the same bricks', async () => {
    const m = model('Mushroom');
    const outs: string[] = [];
    for (const every of [7, 1000]) {
      const sent: FromWorker[] = [];
      await createRunner((x) => sent.push(x), async () => undefined, every).onMessage(start(m, 4, 'quick'));
      outs.push((sent.at(-1) as DoneMessage).bricks);
    }
    expect(outs[0]).toBe(outs[1]);
  });

  it('"cancel" between runs stops it and sends the best layout found so far, a valid tiling marked stopped', async () => {
    const m = model('Pyramid');
    const sent: FromWorker[] = [];
    let release: () => void = () => undefined;
    const runner = createRunner(
      (x) => sent.push(x),
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    const running = runner.onMessage(start(m, 2, 'thorough'));
    // One run of 1,000 moves is made; the worker pauses, the page says "cancel".
    await runner.onMessage({ type: 'cancel' });
    release();
    await running;
    const done = sent.at(-1) as DoneMessage;
    expect(done.type).toBe('done');
    expect(done.stopped).toBe(true);
    expect(done.moves).toBe(1000);
    expect(done.total).toBeGreaterThan(1000);
    expect(readBrickText(done.bricks, m).ok).toBe(true);
  });

  it('a start it cannot read is an error message, never a throw', async () => {
    const m = model('Arch');
    for (const bad of [
      { ...start(m), bricks: 'nonsense' },
      { ...start(m), bricks: brickText(tileGreedy(m).slice(1)) },
      { ...start(m), cells: new Uint8Array(3) },
      { ...start(m), cells: [1, 2, 3] as unknown as Uint8Array },
    ]) {
      const sent: FromWorker[] = [];
      await createRunner((x) => sent.push(x), async () => undefined).onMessage(bad);
      expect(sent).toEqual([{ type: 'error' }]);
    }
    // A message of another type is ignored.
    const sent: FromWorker[] = [];
    await createRunner((x) => sent.push(x), async () => undefined).onMessage({ type: 'other' } as never);
    expect(sent).toEqual([]);
  });

  it('an error during the run is an error message too', async () => {
    const m = model('Arch');
    const sent: FromWorker[] = [];
    let calls = 0;
    const post = (x: FromWorker) => {
      calls += 1;
      if (calls === 2) throw new Error('the page went away');
      sent.push(x);
    };
    await createRunner(post, async () => undefined).onMessage(start(m));
    expect(sent.at(-1)).toEqual({ type: 'error' });
  });
});
