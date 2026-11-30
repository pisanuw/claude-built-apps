/**
 * Milestone 5 on the hub's image (Docker; SECCOMP and HUB_IMAGE as in
 * heard-as-check-worker/test/image/harness.ts, loaded by path and not
 * changed):
 * - AC-55: the control fixtures captured freshly generate the committed
 *   src/core/data/quirks.json (`npm run samples` writes it);
 * - AC-53: the fixtures' verdicts with the image's own veraPDF;
 * - AC-54: veraPDF and Chromium never run at the same time (the process list
 *   sampled through a stress.pdf job), and a job whose veraPDF cannot run
 *   still ends, within 90 seconds, with "The validator did not run; reading
 *   shown".
 *   SECCOMP=<profile> npx vitest run --config vitest.image.config.ts test/image/milestone5.image.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findFaults } from '../../src/core/faults';
import { checkPayload, type Payload } from '../../src/core/payload';
import { CANDIDATES, generateQuirks, QUIRKS } from '../../src/core/quirks';
import { buildResult } from '../../src/core/report';
import { buildTranscript } from '../../src/core/transcript';
import { PINNED_VIEWER } from '../../src/core/viewer';
import { generateAll, OUT_DIR } from '../fixtures/generate';
import { harness, type Harness, type ImageHub } from '../samples/hub';

let h: Harness;
let hub: ImageHub | null = null;

async function capture(name: string): Promise<Payload> {
  const r = await (hub as ImageHub).run(h.fixture(name));
  expect(r.job.status, `${name}: ${JSON.stringify(r.job.failure)}`).toBe('done');
  const p = checkPayload(r.result);
  expect(p.viewer).toEqual(PINNED_VIEWER);
  return p;
}

const CONTROLS = [...new Set(CANDIDATES.map((c) => c.control))];
const AC53 = ['rtl-reversed', 'lang-missing', 'repeated-title', 'no-alt', 'untagged-text', 'stress'];

beforeAll(async () => {
  generateAll(OUT_DIR, [...CONTROLS, ...AC53]);
  h = await harness();
  hub = await h.Hub.start();
});
afterAll(async () => {
  await hub?.stop();
});

describe('AC-55: quirks.json from the controls, captured freshly', () => {
  it('equals the committed file', async () => {
    const controls = new Map<string, { payload: Payload; findings: ReturnType<typeof findFaults> }>();
    for (const name of CONTROLS) {
      const payload = await capture(name);
      controls.set(name, { payload, findings: findFaults(payload) });
    }
    expect(generateQuirks(PINNED_VIEWER, controls)).toEqual(QUIRKS);
  });
});

describe('AC-53: the verdicts with the image\'s veraPDF', () => {
  it('the three veraPDF passes read as intended with their warnings; the two PDF/UA rejects fail both', async () => {
    const verdict = async (n: string) => {
      const p = await capture(n);
      return buildResult(p, buildTranscript(p), `${n}.pdf`).verdict;
    };
    for (const n of ['rtl-reversed', 'lang-missing', 'repeated-title']) expect(await verdict(n), n).toBe('Passes the validator, reads as intended');
    for (const n of ['no-alt', 'untagged-text']) expect(await verdict(n), n).toBe('Fails the validator and the reading');
  });
});

describe('AC-54: veraPDF beside Chromium, and a veraPDF that cannot run', () => {
  it('the process list never shows Chromium and veraPDF of the job user at once during a stress.pdf job', async () => {
    const running = (hub as ImageHub).run(h.fixture('stress'));
    let done = false;
    void running.finally(() => (done = true));
    let both = 0;
    let sawChrome = 0;
    let sawJava = 0;
    while (!done) {
      const ps = (hub as ImageHub).exec(['sh', '-c', 'ps -eo uid,args | grep -E "^ *10002 " | grep -v grep || true'], 'root');
      const chrome = /chrome-headless-shell/.test(ps);
      const java = /\bjava\b/.test(ps);
      if (chrome) sawChrome++;
      if (java) sawJava++;
      if (chrome && java) both++;
      await new Promise((r) => setImmediate(r));
    }
    const r = await running;
    expect(r.job.status).toBe('done');
    expect(sawChrome).toBeGreaterThan(0);
    expect(sawJava).toBeGreaterThan(0);
    expect(both).toBe(0);
  });

  it('with veraPDF taken away after the self-test, the job still ends within 90 seconds, and the verdict says the validator did not run', async () => {
    (hub as ImageHub).exec(['mv', '/opt/verapdf', '/opt/verapdf.off'], 'root');
    try {
      const t0 = performance.now();
      const r = await (hub as ImageHub).run(h.fixture('rtl-reversed'));
      const took = performance.now() - t0;
      expect(r.job.status).toBe('done');
      const p = checkPayload(r.result);
      expect(p.verapdf).toBeNull();
      expect(p.verapdfError).toBe('failed');
      expect(buildResult(p, buildTranscript(p), 'rtl-reversed.pdf').verdict).toBe('The validator did not run; reading shown');
      expect(took).toBeLessThan(90_000);
    } finally {
      (hub as ImageHub).exec(['mv', '/opt/verapdf.off', '/opt/verapdf'], 'root');
    }
  });
});
