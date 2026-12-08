/**
 * A job's folder or file that cannot be removed: when the job ends (the pump's finally), at its expiry, at a
 * DELETE, and the upload slot's file. The job still ends, the next one runs, later jobs still expire, and what
 * could not be removed goes at the next expiry once it can be.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync as realRm, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../src/log.ts';

const failing: { dir: string; match: ((p: string) => boolean) | null } = { dir: '', match: null };
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    rmSync: (p: string, o?: Parameters<typeof fs.rmSync>[1]) => {
      if ((failing.dir && p === failing.dir) || failing.match?.(p)) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      return fs.rmSync(p, o);
    },
  };
});

const { Jobs, resetRoot } = await import('../src/jobs.ts');
const { createLogger } = await import('../src/log.ts');
const { inspectUpload } = await import('../src/zip.ts');
const { makeZip } = await import('./zipmaker.ts');

const ZIP = makeZip([{ name: 'main.tex', data: '\\documentclass{article}\\begin{document}x\\end{document}' }]);
const ENTRIES = inspectUpload(ZIP, 'main.tex');
const root = mkdtempSync(path.join(tmpdir(), 'tdw-cleanup-'));
afterEach(() => {
  failing.dir = '';
  failing.match = null;
  realRm(root, { recursive: true, force: true });
});

const MIN = 60_000;
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 50 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
};

/** Jobs whose runner writes a file in the job's folder and a PDF, with a clock the test moves. */
function makeJobs(
  logs: string[],
  clock: { t: number },
  log?: (e: string, f?: Record<string, unknown>) => void,
  logger?: Logger,
) {
  resetRoot(root);
  return new Jobs({
    cfg: { jobsRoot: root, texCacheSource: '', jobLimitMs: 120_000, retentionMs: 30 * MIN, maxWaiting: 3, perUserPerHour: 5 },
    runner: {
      run: async ({ folder }) => {
        mkdirSync(path.join(folder.dir, 'x'), { recursive: true });
        writeFileSync(path.join(folder.dir, 'x', 'f'), 'x');
        const pdf = path.join(folder.src, 'main.pdf');
        writeFileSync(pdf, '%PDF-1.7');
        return { ok: true, result: null, failure: null, logTail: [], pdf };
      },
    },
    log: logger ?? { log: log ?? ((e, f) => logs.push(`${e} ${JSON.stringify(f ?? {})}`)) },
    user: null,
    afterJob: () => {},
    now: () => clock.t,
  });
}

describe('the pump when a job folder cannot be removed', () => {
  it('logs one error, ends the job, and runs the next', async () => {
    resetRoot(root);
    const logs: string[] = [];
    const jobs = new Jobs({
      cfg: { jobsRoot: root, texCacheSource: '', jobLimitMs: 120_000, retentionMs: 30 * 60_000, maxWaiting: 3, perUserPerHour: 5 },
      runner: {
        run: async ({ folder }) => {
          if (!failing.dir) failing.dir = folder.dir;
          mkdirSync(path.join(folder.dir, 'x'), { recursive: true });
          writeFileSync(path.join(folder.dir, 'x', 'f'), 'x');
          return { ok: false, result: null, failure: { kind: 'compile-error', message: 'm', error: null }, logTail: [], pdf: null };
        },
      },
      log: { log: (e, f) => logs.push(`${e} ${JSON.stringify(f ?? {})}`) },
      user: null,
      afterJob: () => {},
      now: () => 1,
    });
    const a = jobs.submit('u1', ZIP, 'main.tex', ENTRIES);
    const b = jobs.submit('u2', ZIP, 'main.tex', ENTRIES);
    for (let i = 0; i < 50 && b.finishedAt === null; i++) await new Promise((r) => setTimeout(r, 0));
    expect(a.finishedAt).toBe(1);
    expect(b.finishedAt).toBe(1);
    expect(logs).toContain(`error {"job":"${a.id}","reason":"internal"}`);
    expect(logs.filter((l) => l.startsWith('job-finished'))).toHaveLength(2);
  });
});

describe('a job whose files cannot be removed', () => {
  it('does not stop later jobs from expiring; its record goes, and its folder at the expiry after it can', async () => {
    const logs: string[] = [];
    const clock = { t: 1 };
    const jobs = makeJobs(logs, clock);
    const a = jobs.submit('u1', ZIP, 'main.tex', ENTRIES);
    const b = jobs.submit('u2', ZIP, 'main.tex', ENTRIES);
    await settle(() => b.finishedAt !== null);
    const aDir = path.join(root, a.id);
    const bPdf = jobs.pdfFile(b) as string;
    expect(existsSync(bPdf)).toBe(true);
    // From now on none of A's paths can be removed (its zip, its folder, its PDF's folder), as on a busy disk.
    failing.match = (p) => p.startsWith(path.join(root, a.id));
    mkdirSync(aDir);
    clock.t += 31 * MIN;
    for (let round = 0; round < 3; round++) expect(() => jobs.expire()).not.toThrow();
    expect(jobs.find('u1', a.id)).toBeNull();
    expect(jobs.find('u2', b.id)).toBeNull();
    expect(existsSync(bPdf)).toBe(false);
    expect(existsSync(aDir)).toBe(true);
    // One error line for each path that stayed, not one each round.
    expect(logs.filter((l) => l === `error {"job":"${a.id}","reason":"internal"}`)).toHaveLength(3);
    failing.match = null;
    jobs.expire();
    expect(existsSync(aDir)).toBe(false);
    expect(existsSync(path.join(root, `${a.id}.out`))).toBe(false);
  });

  it('a DELETE of it answers true and the files go at an expiry', async () => {
    const logs: string[] = [];
    const clock = { t: 1 };
    const jobs = makeJobs(logs, clock);
    const a = jobs.submit('u1', ZIP, 'main.tex', ENTRIES);
    await settle(() => a.finishedAt !== null);
    failing.match = (p) => p === path.join(root, `${a.id}.out`);
    expect(jobs.remove('u1', a.id)).toBe(true);
    expect(jobs.find('u1', a.id)).toBeNull();
    expect(existsSync(path.join(root, `${a.id}.out`))).toBe(true);
    failing.match = null;
    expect(jobs.expire()).toBe(0);
    expect(existsSync(path.join(root, `${a.id}.out`))).toBe(false);
  });

  it('a log line that throws after the folder could not be removed still ends the job, and the next one runs', async () => {
    const clock = { t: 1 };
    let first = '';
    const jobs = makeJobs([], clock, (e) => {
      if (e === 'error') throw new Error('log');
    });
    failing.match = (p) => p === path.join(root, first);
    const a = jobs.submit('u1', ZIP, 'main.tex', ENTRIES);
    first = a.id;
    const b = jobs.submit('u2', ZIP, 'main.tex', ENTRIES);
    await settle(() => b.finishedAt !== null);
    expect(a.status).toBe('done');
    expect(b.status).toBe('done');
    expect(jobs.counts()).toEqual({ running: 0, waiting: 0 });
  });

  it("an upload slot's file that cannot be removed frees the place, also from the backstop's timer", async () => {
    const logs: string[] = [];
    const jobs = makeJobs(logs, { t: 1 });
    failing.match = (p) => p.endsWith('.part');
    const slot = jobs.reserve('u1', 10);
    if (!slot.ok) throw new Error('no slot');
    writeFileSync(slot.file, 'x');
    expect(jobs.uploadsInFlight).toBe(1);
    // The backstop runs release in its timer: a throw there would be an uncaught exception.
    await new Promise((r) => setTimeout(r, 40));
    expect(jobs.uploadsInFlight).toBe(0);
    expect(jobs.admit('u1')).toEqual({ ok: true });
    expect(() => slot.release()).not.toThrow();
    expect(logs).toEqual(['error {"reason":"internal"}']);
    expect(existsSync(slot.file)).toBe(true);
    failing.match = null;
    jobs.expire();
    expect(existsSync(slot.file)).toBe(false);
  });

  it('the logger cannot throw: a write that fails when a job is queued or finished leaves nothing held', async () => {
    const write = (l: string) => {
      if (l.includes('"event":"job-queued"') || l.includes('"event":"job-finished"')) throw new Error('stdout closed');
    };
    const jobs = makeJobs([], { t: 1 }, undefined, createLogger(write));
    const a = jobs.submit('u1', ZIP, 'main.tex', ENTRIES);
    // Deleted while it runs: it is forgotten once it ends, after its job-finished line.
    expect(jobs.remove('u1', a.id)).toBe(true);
    const b = jobs.submit('u2', ZIP, 'main.tex', ENTRIES);
    await settle(() => b.finishedAt !== null);
    expect(b.status).toBe('done');
    expect(jobs.counts()).toEqual({ running: 0, waiting: 0 });
    expect(existsSync(path.join(root, `${a.id}.out`))).toBe(false);
    expect(existsSync(path.join(root, `${b.id}.out`))).toBe(true);
  });
});
