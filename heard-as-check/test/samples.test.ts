/**
 * AC-28 (the half that runs in CI) and the recorded examples of AC-27: each
 * sample's recorded pdf.js and Chromium versions equal the pinned ones, the
 * pinned pair is the one the worker and the hub's image pin, each sample is
 * the committed capture of its fixture, and its transcript equals its
 * committed golden file. The image test captures the three PDFs freshly
 * (test/image/transcripts.image.ts).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPayload } from '../src/core/payload';
import { buildTranscript, transcriptText } from '../src/core/transcript';
import { PINNED_VIEWER } from '../src/core/viewer';
import { loadSample, SAMPLES, type Sample } from '../src/samples';

const read = (name: string) => JSON.parse(fs.readFileSync(`src/samples/${name}.json`, 'utf8')) as Sample;

describe('AC-28: the committed samples', () => {
  it('are the three of AC-27, in order', () => {
    expect(SAMPLES.map((s) => s.name)).toEqual(['good-table', 'rtl-reversed', 'no-alt']);
  });

  it('each was recorded with the pinned pdf.js and Chromium', () => {
    for (const s of SAMPLES) {
      const sample = read(s.name);
      expect(sample.name).toBe(s.name);
      expect(sample.fileName).toBe(`${s.name}.pdf`);
      expect(sample.recordedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(checkPayload(sample.payload).viewer, s.name).toEqual(PINNED_VIEWER);
    }
  });

  it('the pinned pair is the worker\'s pdf.js and the hub image\'s Chromium (when this package sits in the repository)', () => {
    const worker = '../heard-as-check-worker/package.json';
    const dockerfile = '../backend-hub/Dockerfile';
    if (!fs.existsSync(worker) || !fs.existsSync(dockerfile)) return; // a mirror of this folder alone
    expect((JSON.parse(fs.readFileSync(worker, 'utf8')) as { dependencies: Record<string, string> }).dependencies['pdfjs-dist']).toBe(PINNED_VIEWER.pdfjs);
    expect(fs.readFileSync(dockerfile, 'utf8')).toContain(`chrome-for-testing-public/${PINNED_VIEWER.chromium}/`);
  });

  it('each sample is its fixture\'s committed capture, and its transcript equals the committed one', () => {
    for (const s of SAMPLES) {
      const sample = read(s.name);
      const capture = JSON.parse(fs.readFileSync(`test/captures/${s.name}.json`, 'utf8'));
      expect(sample.payload, s.name).toEqual(capture);
      expect(transcriptText(buildTranscript(checkPayload(sample.payload)).lines), s.name).toBe(fs.readFileSync(`test/golden/${s.name}.transcript.txt`, 'utf8'));
    }
  });

  it('every committed capture is of the pinned pair', () => {
    for (const f of fs.readdirSync('test/captures')) expect(checkPayload(JSON.parse(fs.readFileSync(`test/captures/${f}`, 'utf8'))).viewer, f).toEqual(PINNED_VIEWER);
  });

  it('the page loads a sample by its name, and refuses an unknown one', async () => {
    const s = await loadSample('no-alt');
    expect(s.name).toBe('no-alt');
    await expect(loadSample('nope')).rejects.toThrow(/no sample/);
  });
});

describe('AC-27 and AC-50: what the samples say', () => {
  it('each sample needs the note (no tag heard with its text), and none says pdf.js reads a line backwards', () => {
    for (const s of SAMPLES) {
      const t = buildTranscript(checkPayload(read(s.name).payload));
      expect(t.noTagText, s.name).toBe(true);
      expect(`${s.title} ${transcriptText(t.lines)}`).not.toMatch(/backwards|reversed|wrong order/i);
    }
  });

  it('rtl-reversed is heard in logical order on this pair (D-19), and no-alt\'s figure as "figure, no description"', () => {
    expect(transcriptText(buildTranscript(checkPayload(read('rtl-reversed').payload)).lines)).toContain('שלום עולם');
    expect(transcriptText(buildTranscript(checkPayload(read('no-alt').payload)).lines)).toContain('figure, no description');
  });
});
