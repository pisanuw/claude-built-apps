/**
 * `npm run samples` (AC-28): captures the recorded fixtures again and writes
 * - test/captures/<name>.json: the job's output (payloadVersion 1) for each
 *   fixture the transcript tests read;
 * - src/samples/<name>.json: the three recorded examples a visitor opens
 *   (good-table, rtl-reversed, no-alt), with the date they were recorded;
 * and reports each transcript that differs from its committed golden file.
 * Fixture names after the options capture only those fixtures.
 * Golden files are the grammar and change only by a change request (AC-29):
 * they are rewritten only with --write-goldens.
 * Then it writes src/core/data/quirks.json from the controls' captures
 * (AC-55; src/core/quirks.ts, generateQuirks): the controls captured in this
 * run, else their committed captures. --quirks-only captures nothing and
 * writes quirks.json from the committed captures.
 *
 * By default it captures with the hub's image, as the image test does
 * (Docker, backend-hub:dev or HUB_IMAGE, and SECCOMP: see
 * heard-as-check-worker/test/image/harness.ts). With --local it uses a local
 * Chrome for Testing headless shell of the pinned version (CHROME) and
 * veraPDF 1.30.4 (VERAPDF_HOME), DECISIONS.md D-61.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findFaults } from '../../src/core/faults.ts';
import { checkPayload, type Payload } from '../../src/core/payload.ts';
import { CANDIDATES, generateQuirks } from '../../src/core/quirks.ts';
import { buildTranscript, transcriptText } from '../../src/core/transcript.ts';
import { PINNED_VIEWER } from '../../src/core/viewer.ts';
import { generateAll, OUT_DIR } from '../fixtures/generate.ts';
import { harness } from './hub.ts';
import { RECORDED, SAMPLE_NAMES } from './names.ts';

const APP = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const local = args.includes('--local');
const writeGoldens = args.includes('--write-goldens');
const quirksOnly = args.includes('--quirks-only');
/** Names given on the command line capture only those fixtures (each must be in RECORDED). */
const named = args.filter((a) => !a.startsWith('--'));
for (const n of named) if (!(RECORDED as readonly string[]).includes(n)) throw new Error(`${n} is not a recorded fixture (test/samples/names.ts)`);

async function captureAll(): Promise<Map<string, Record<string, unknown>>> {
  const made = generateAll(OUT_DIR, named.length ? named : [...RECORDED]);
  const out = new Map<string, Record<string, unknown>>();
  if (local) {
    const { captureLocally } = await import('./local-capture.ts');
    const chrome = process.env.CHROME;
    if (!chrome) throw new Error('CHROME must name a Chrome for Testing headless shell of the pinned version');
    for (const m of made) out.set(m.name, await captureLocally(fs.readFileSync(m.file), chrome, process.env.VERAPDF_HOME));
    return out;
  }
  const { Hub, fixture } = await harness();
  const hub = await Hub.start();
  try {
    for (const m of made) {
      const r = await hub.run(fixture(m.name));
      if (!r.result) throw new Error(`${m.name}: ${JSON.stringify(r.job.failure)}`);
      out.set(m.name, r.result);
    }
  } finally {
    await hub.stop();
  }
  return out;
}

const captures = quirksOnly ? new Map<string, Record<string, unknown>>() : await captureAll();
const today = new Date().toISOString().slice(0, 10);
let differs = 0;
for (const [name, result] of captures) {
  const payload = checkPayload(result);
  if (payload.viewer.pdfjs !== PINNED_VIEWER.pdfjs || payload.viewer.chromium !== PINNED_VIEWER.chromium) throw new Error(`${name}: captured with ${JSON.stringify(payload.viewer)}, not the pinned pair`);
  fs.writeFileSync(path.join(APP, 'test/captures', `${name}.json`), `${JSON.stringify(result)}\n`);
  if (SAMPLE_NAMES.includes(name)) {
    fs.writeFileSync(path.join(APP, 'src/samples', `${name}.json`), `${JSON.stringify({ name, fileName: `${name}.pdf`, recordedAt: today, payload: result })}\n`);
  }
  const text = transcriptText(buildTranscript(payload).lines);
  const golden = path.join(APP, 'test/golden', `${name}.transcript.txt`);
  const old = fs.existsSync(golden) ? fs.readFileSync(golden, 'utf8') : null;
  if (old !== text) {
    differs++;
    console.log(`${name}: the transcript ${old === null ? 'has no golden file' : 'differs from its golden file'}`);
    if (writeGoldens || old === null) fs.writeFileSync(golden, text);
  } else console.log(`${name}: the transcript equals its golden file`);
}
if (differs && !writeGoldens) process.exitCode = 1;

// quirks.json (AC-55): from the controls, as captured now or as committed.
const controls = new Map<string, { payload: Payload; findings: ReturnType<typeof findFaults> }>();
for (const name of new Set(CANDIDATES.map((c) => c.control))) {
  const raw = captures.get(name) ?? JSON.parse(fs.readFileSync(path.join(APP, 'test/captures', `${name}.json`), 'utf8'));
  const payload = checkPayload(raw);
  controls.set(name, { payload, findings: findFaults(payload) });
}
// The controls' own pair labels the file, and it must be the pinned one (R5.1-4).
const read = [...controls.values()][0].payload.viewer;
if (read.pdfjs !== PINNED_VIEWER.pdfjs || read.chromium !== PINNED_VIEWER.chromium) throw new Error(`quirks.json: the controls were read by ${JSON.stringify(read)}, not the pinned pair`);
const quirks = generateQuirks(read, controls);
fs.writeFileSync(path.join(APP, 'src/core/data/quirks.json'), `${JSON.stringify(quirks, null, 2)}\n`);
console.log(`quirks.json: ${quirks.entries.map((e) => e.id).join(', ') || 'no entry'}`);
