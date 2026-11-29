/**
 * AC-28 and AC-32 on the hub's image (Docker; SECCOMP and HUB_IMAGE as in
 * heard-as-check-worker/test/image/harness.ts, which this file loads by path
 * and does not change):
 * - AC-28: the three recorded examples captured freshly give the committed
 *   transcripts (`npm run samples` records them again);
 * - AC-32: the five fixtures captured twice, once after a mount restart (a
 *   new container), give the same sha256 for each pair, and equal their
 *   golden files.
 *   SECCOMP=<profile> npm run test:image
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkPayload } from '../../src/core/payload';
import { buildTranscript, transcriptText } from '../../src/core/transcript';
import { PINNED_VIEWER } from '../../src/core/viewer';
import { generateAll, OUT_DIR } from '../fixtures/generate';
import { harness, type Harness, type ImageHub } from '../samples/hub';
import { RECORDED, SAMPLE_NAMES, TWICE } from '../samples/names';

let h: Harness;
let hub: ImageHub | null = null;

async function transcriptOf(name: string): Promise<string> {
  const r = await (hub as ImageHub).run(h.fixture(name));
  expect(r.job.status, `${name}: ${JSON.stringify(r.job.failure)}`).toBe('done');
  const payload = checkPayload(r.result);
  expect(payload.viewer).toEqual(PINNED_VIEWER);
  return transcriptText(buildTranscript(payload).lines);
}
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const golden = (name: string) => fs.readFileSync(`test/golden/${name}.transcript.txt`, 'utf8');

beforeAll(async () => {
  generateAll(OUT_DIR, [...RECORDED]);
  h = await harness();
  hub = await h.Hub.start();
});
afterAll(async () => {
  await hub?.stop();
});

describe('AC-28: the recorded examples, captured freshly', () => {
  it('each fresh transcript equals the committed one', async () => {
    for (const name of SAMPLE_NAMES) expect(await transcriptOf(name), name).toBe(golden(name));
  });
});

describe('AC-32: five fixtures captured twice, once after a mount restart', () => {
  it('give five pairs of transcripts with the same sha256', async () => {
    const first = new Map<string, string>();
    for (const name of TWICE) first.set(name, sha(await transcriptOf(name)));
    await (hub as ImageHub).stop();
    hub = await h.Hub.start();
    for (const name of TWICE) {
      const again = await transcriptOf(name);
      expect(sha(again), name).toBe(first.get(name));
      expect(again, name).toBe(golden(name));
    }
  });
});
