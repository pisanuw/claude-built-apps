/**
 * A throw in the mount's own background work (a job's last steps, a clean-up,
 * the engine's start, a timer, a 'finish' listener) never becomes a rejection
 * nobody holds or an uncaught exception, either of which ends the hub; and a
 * job still ends and releases the hub's lock.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Jobs } from '../src/jobs.ts';
import { createLogger, type Logger } from '../src/log.ts';
import { Monitor } from '../src/memory.ts';
import { DriverRunner } from '../src/runner.ts';
import { fetchedSafely } from '../src/server.ts';
import { closeAll, PDF, StandInRunner, summary, testMount } from './harness.ts';

const cfg = { jobUid: 10002, jobGid: 10002, chrome: '/c', verapdfHome: '/v', pdfjsDir: '/p', sweepDirs: [], cgroupDir: '/nonexistent', jobMs: 90_000 };
const unhandled: unknown[] = [];
const onUnhandled = (e: unknown) => unhandled.push(e);
const roots: string[] = [];
beforeEach(() => {
  unhandled.length = 0;
  process.on('unhandledRejection', onUnhandled);
});
afterEach(async () => {
  process.off('unhandledRejection', onUnhandled);
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  await closeAll();
});
const turn = () => new Promise((r) => setImmediate(r));
async function until(f: () => boolean) {
  for (let i = 0; i < 2_000 && !f(); i++) await turn();
}

/** A logger that throws when `write` does (createLogger never does), for the guards at each call. */
const rawLogger = (write: (l: string) => void): Logger => ({ log: (event, fields = {}) => write(JSON.stringify({ event, ...fields })) });

function jobsWith(runner: StandInRunner, write: (l: string) => void, log: Logger = rawLogger(write)) {
  const root = mkdtempSync(path.join(tmpdir(), 'hac-hard-'));
  roots.push(root);
  const jobs = new Jobs({ root, runner, log, jobUid: null, jobGid: null, keepMs: 600_000, heldBytes: 40 * 2 ** 20 });
  const up = path.join(root, 'upload.part');
  writeFileSync(up, PDF);
  return { jobs, up };
}

describe("a job's last steps (jobs.ts)", () => {
  it('a throw while its folder is removed: the job ends, the lock is released, one error line', async () => {
    const runner = new StandInRunner();
    runner.auto = () => ({ ok: true, output: Buffer.from('{}'), summary: summary() });
    // The check that guards the folder's removal throws when the job ends.
    (runner as StandInRunner & { unsafe: () => boolean }).unsafe = () => {
      throw new Error('unsafe failed');
    };
    const lines: string[] = [];
    const { jobs, up } = jobsWith(runner, (l) => lines.push(l));
    const release = vi.fn();
    const job = jobs.start('owner', up, release);
    await until(() => job.finishedAt !== null);
    expect(job.status).toBe('done');
    expect(release).toHaveBeenCalledTimes(1);
    expect(lines.some((l) => l.includes('"event":"error"') && l.includes('"reason":"internal"'))).toBe(true);
    expect(lines.some((l) => l.includes('"event":"job-finished"'))).toBe(true);
    await turn();
    expect(unhandled).toEqual([]);
  });

  it('a throw while its folder is removed, and a log that throws for it: the lock is still released', async () => {
    const runner = new StandInRunner();
    runner.auto = () => ({ ok: true, output: Buffer.from('{}'), summary: summary() });
    (runner as StandInRunner & { unsafe: () => boolean }).unsafe = () => {
      throw new Error('unsafe failed');
    };
    const { jobs, up } = jobsWith(runner, (l) => {
      if (l.includes('"event":"error"')) throw new Error('log failed');
    });
    const release = vi.fn();
    const job = jobs.start('owner', up, release);
    await until(() => job.finishedAt !== null);
    for (let i = 0; i < 5; i++) await turn();
    expect(job.status).toBe('done');
    expect(release).toHaveBeenCalledTimes(1);
    await jobs.idle();
    expect(unhandled).toEqual([]);
  });

  it("the logger cannot throw: a write that fails at the job's start still releases the lock", async () => {
    const runner = new StandInRunner();
    runner.auto = () => ({ ok: true, output: Buffer.from('{}'), summary: summary() });
    const write = (l: string) => {
      if (l.includes('"event":"job-started"')) throw new Error('stdout closed');
    };
    const { jobs, up } = jobsWith(runner, write, createLogger(write));
    const release = vi.fn();
    const job = jobs.start('owner', up, release);
    await until(() => release.mock.calls.length > 0);
    expect(job.status).toBe('done');
    expect(release).toHaveBeenCalledTimes(1);
    expect(() => createLogger(() => { throw new Error('x'); }).log('error', { reason: 'internal' })).not.toThrow();
    await turn();
    expect(unhandled).toEqual([]);
  });

  it('a log that throws at the end: the lock is still released, and nothing is unhandled', async () => {
    const runner = new StandInRunner();
    runner.auto = () => ({ ok: true, output: Buffer.from('{}'), summary: summary() });
    const { jobs, up } = jobsWith(runner, (l) => {
      if (l.includes('"event":"job-finished"')) throw new Error('log failed');
    });
    const release = vi.fn();
    const job = jobs.start('owner', up, release);
    await until(() => release.mock.calls.length > 0);
    for (let i = 0; i < 5; i++) await turn();
    expect(job.finishedAt).not.toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
  });
});

describe('the runner (runner.ts)', () => {
  const driver = (body: string) => () =>
    spawn(process.execPath, ['-e', `const send=(m)=>new Promise(r=>process.send(m,r)); (async()=>{${body}})().then(()=>process.exit(0));`], { stdio: ['ignore', 'pipe', 'ignore', 'ipc'], detached: true });

  it('a clean-up after the job that rejects: the job ends, as not clean, and nothing is unhandled', async () => {
    let n = 0;
    const r = new DriverRunner({
      cfg,
      staticDir: '/s',
      driverPath: '/d',
      log: createLogger(() => undefined),
      spawnDriver: driver(`await send({type:'fail',reason:'unreadable'});`),
      read: { job: () => 0, container: () => null },
      cleanup: () => {
        if (n++ === 0) return { killed: 0, removed: 0 };
        throw new Error('clean-up failed');
      },
      limits: { windDownMs: 0 },
    });
    expect(await r.run({ id: 'a'.repeat(32), file: '/f', jobDir: '/j', verapdf: true })).toMatchObject({ ok: false, reason: 'unreadable', clean: false });
    await turn();
    expect(unhandled).toEqual([]);
    // It proves nothing about the job user's processes: the runner fails closed, so the sweep deletes nothing as
    // root and no job runs again in this process, as when the in-uid kill proved nothing (R2.1-2, R2.F-1).
    expect(r.unsafe()).toBe(true);
    expect(r.unsafeReason()).toBe('kill-helper-failed');
    expect(await r.prepare('d'.repeat(32))).toBe(false);
    // The nearest case: a clean-up that answers ends the job clean, as before.
    const ok = new DriverRunner({
      cfg,
      staticDir: '/s',
      driverPath: '/d',
      log: createLogger(() => undefined),
      spawnDriver: driver(`await send({type:'fail',reason:'unreadable'});`),
      read: { job: () => 0, container: () => null },
      cleanup: () => ({ killed: 0, removed: 0 }),
      limits: { windDownMs: 0 },
    });
    expect(await ok.run({ id: 'b'.repeat(32), file: '/f', jobDir: '/j', verapdf: true })).toMatchObject({ ok: false, reason: 'unreadable', clean: true });
    expect(ok.unsafe()).toBe(false);
  });

  it('a log line that throws when the job is over its memory: the job is still killed', async () => {
    let reads = 0;
    const r = new DriverRunner({
      cfg,
      staticDir: '/s',
      driverPath: '/d',
      log: rawLogger((l) => {
        if (l.includes('"event":"job-killed"')) throw new Error('log failed');
      }),
      // A driver that runs until it is killed.
      spawnDriver: driver(`await new Promise(()=>{ setInterval(()=>{}, 1000); });`),
      read: { job: () => (++reads > 1 ? 301 * 2 ** 20 : 0), container: () => null },
      cleanup: () => ({ killed: 0, removed: 0 }),
      limits: { windDownMs: 0, sampleMs: 1 },
    });
    expect(await r.run({ id: 'f'.repeat(32), file: '/f', jobDir: '/j', verapdf: true })).toMatchObject({ ok: false, reason: 'memory' });
    await turn();
    expect(unhandled).toEqual([]);
  });

  it('an engine that cannot be started: the CI job fails as engine-failed, and nothing is unhandled', async () => {
    const r = new DriverRunner({
      cfg,
      staticDir: '/s',
      driverPath: '/d',
      log: createLogger(() => undefined),
      spawnDriver: driver(`await send({type:'done',bytes:0,summary:{}});`),
      read: { job: () => 0, container: () => null },
      cleanup: () => ({ killed: 0, removed: 0 }),
      engine: { enginePath: '/e', coreDir: '/c' },
      spawnEngine: (() => {
        throw new Error('spawn failed');
      }) as unknown as typeof spawn,
      limits: { windDownMs: 0 },
    });
    expect(await r.run({ id: 'c'.repeat(32), file: '/f', jobDir: '/j', verapdf: true, ci: { input: '{}' } })).toMatchObject({ ok: false, reason: 'engine-failed' });
    await turn();
    expect(unhandled).toEqual([]);
  });
});

describe('timers and listeners', () => {
  it("the memory monitor's timer skips a sample that throws, and goes on sampling", async () => {
    let reads = 0;
    const m = new Monitor({
      uid: 10002,
      jobLimit: 10,
      containerLimit: 10,
      periodMs: 1,
      cgroup: null,
      onKill: () => undefined,
      read: {
        job: () => {
          reads++;
          if (reads === 2) throw new Error('/proc unreadable');
          return 0;
        },
        container: () => 0,
      },
    });
    m.start();
    await until(() => reads >= 4);
    m.stop();
    expect(reads).toBeGreaterThanOrEqual(4);
  });

  it('a first sample that throws does not fail the start; the timer samples on', async () => {
    let reads = 0;
    const m = new Monitor({
      uid: 10002,
      jobLimit: 10,
      containerLimit: 10,
      periodMs: 1,
      cgroup: null,
      onKill: () => undefined,
      read: {
        job: () => {
          if (++reads === 1) throw new Error('/proc unreadable');
          return 0;
        },
        container: () => 0,
      },
    });
    expect(() => m.start()).not.toThrow();
    await until(() => reads >= 3);
    m.stop();
    expect(m.samples).toBeGreaterThanOrEqual(2);
  });

  it('a kill that throws is tried again at the next sample, not lost', () => {
    const onKill = vi.fn((): void => {
      if (onKill.mock.calls.length === 1) throw new Error('kill failed');
    });
    const m = new Monitor({ uid: 10002, jobLimit: 10, containerLimit: 10 ** 15, periodMs: 100, cgroup: null, onKill, read: { job: () => 11, container: () => null } });
    expect(() => m.tick(0)).toThrow('kill failed');
    expect(m.killed).toBeNull();
    m.tick(100);
    expect(onKill).toHaveBeenCalledTimes(2);
    expect(m.killed).toBe('memory');
    m.tick(200);
    expect(onKill).toHaveBeenCalledTimes(2);
  });

  it("the sweep's timer: a throw is one error line, and the next round runs", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const sweep = vi.spyOn(Jobs.prototype, 'sweep').mockImplementationOnce(() => {
      throw new Error('sweep failed');
    });
    try {
      const { cap, lines } = await testMount();
      expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
      expect(lines.filter((l) => l.includes('"event":"error"') && l.includes('"reason":"internal"'))).toHaveLength(1);
      vi.advanceTimersByTime(60_000);
      expect(sweep).toHaveBeenCalledTimes(2);
      cap.stop();
    } finally {
      sweep.mockRestore();
      vi.useRealTimers();
    }
  });

  it("a result's 'finish' listener: a mark that throws is dropped, one that works runs", () => {
    expect(() =>
      fetchedSafely(() => {
        throw new Error('mark failed');
      }),
    ).not.toThrow();
    const mark = vi.fn();
    fetchedSafely(mark);
    expect(mark).toHaveBeenCalledTimes(1);
  });
});
