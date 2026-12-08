/** A job folder that cannot be removed when the job ends (the pump's finally): the job still ends, the next one runs. */
import { mkdirSync, mkdtempSync, rmSync as realRm, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const failing = { dir: '' };
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    rmSync: (p: string, o?: Parameters<typeof fs.rmSync>[1]) => {
      if (failing.dir && p === failing.dir) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      return fs.rmSync(p, o);
    },
  };
});

const { Jobs, resetRoot } = await import('../src/jobs.ts');
const { inspectUpload } = await import('../src/zip.ts');
const { makeZip } = await import('./zipmaker.ts');

const ZIP = makeZip([{ name: 'main.tex', data: '\\documentclass{article}\\begin{document}x\\end{document}' }]);
const ENTRIES = inspectUpload(ZIP, 'main.tex');
const root = mkdtempSync(path.join(tmpdir(), 'tdw-cleanup-'));
afterEach(() => {
  failing.dir = '';
  realRm(root, { recursive: true, force: true });
});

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
