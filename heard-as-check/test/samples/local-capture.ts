/**
 * A capture outside the hub's image, for recording (DECISIONS.md D-61): the
 * mount's own capture page, capture code and output assembly
 * (heard-as-check-worker/src, static/, read and never changed), run against a
 * local Chrome for Testing headless shell of the pinned version and the
 * pinned pdf.js from the worker's node_modules, with veraPDF 1.30.4 when
 * VERAPDF_HOME names an install. Chromium runs without its sandbox here (a
 * session's root cannot start it otherwise); the sandbox does not change the
 * accessibility tree. The image test (test/image/transcripts.image.ts) is the
 * record that counts (AC-28, AC-32).
 *
 *   CHROME=<chrome-headless-shell> [VERAPDF_HOME=<veraPDF install>] npm run samples -- --local
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Cdp } from '../../../heard-as-check-worker/src/cdp.ts';
import { capture } from '../../../heard-as-check-worker/src/capture.ts';
import { chromeArgs, staticServer } from '../../../heard-as-check-worker/src/driver.ts';
import { assemble } from '../../../heard-as-check-worker/src/output.ts';
import { parseReport, verapdfArgs, type Validation } from '../../../heard-as-check-worker/src/verapdf.ts';

const WORKER = fileURLToPath(new URL('../../../heard-as-check-worker/', import.meta.url));
const LIMITS = { outputCap: 20 * 1024 * 1024, nodeCap: 24_700, maxPages: 60, jobMs: 90_000 };

/** One capture of `pdf` with the local Chromium; returns the job's output as the mount would (payloadVersion 1). */
export async function captureLocally(pdf: Buffer, chrome: string, verapdfHome?: string): Promise<Record<string, unknown>> {
  const pdfjsDir = path.join(WORKER, 'node_modules', 'pdfjs-dist');
  if (!fs.existsSync(pdfjsDir)) throw new Error('run npm ci in heard-as-check-worker/ first (the pinned pdf.js)');
  const job = fs.mkdtempSync(path.join(os.tmpdir(), 'hac-local-'));
  const server = await staticServer(pdf, path.join(WORKER, 'static'), pdfjsDir);
  const proc = spawn(chrome, ['--no-sandbox', ...chromeArgs(path.join(job, 'profile'))], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const exited = new Promise<void>((r) => proc.once('exit', () => r()));
  try {
    const cdp = new Cdp(proc.stdio[3] as Writable, proc.stdio[4] as Readable, LIMITS.outputCap);
    const captured = await capture(cdp, { base: server.base, outputCap: LIMITS.outputCap, nodeCap: LIMITS.nodeCap, maxPages: LIMITS.maxPages, deadline: Date.now() + LIMITS.jobMs });
    await cdp.send('Browser.close').catch(() => undefined);
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5_000))]);
    let v: Validation | null = null;
    let err: 'failed' | null = null;
    if (verapdfHome) {
      const file = path.join(job, 'in.pdf');
      fs.writeFileSync(file, pdf);
      fs.mkdirSync(path.join(job, 'tmp'));
      const [cmd, ...args] = verapdfArgs(file, path.join(job, 'tmp'), job, verapdfHome, captured.opened.declaredUa);
      let out = '';
      try {
        out = execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: job, LANG: 'C.UTF-8' } });
      } catch (e) {
        out = (e as { stdout?: string }).stdout ?? '';
      }
      v = parseReport(out, captured.opened.declaredUa);
      err = v ? null : 'failed';
    }
    const bytes = assemble(captured, { bytes: pdf.length, sha256: createHash('sha256').update(pdf).digest('hex') }, v, verapdfHome ? err : 'failed');
    return JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  } finally {
    server.close();
    proc.kill('SIGKILL');
    await exited;
    fs.rmSync(job, { recursive: true, force: true });
  }
}
