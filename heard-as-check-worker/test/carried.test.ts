/**
 * Findings carried to milestone 6 on the hub's side: R2.F-1 (the reason a
 * failed-closed runner gives), R3.F-2 (a result fetched once can be fetched
 * again for a minute) and acceptance/m2.md's AC-64 condition (no result is
 * handed out more than 10 minutes after its job ended).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FETCHED_GRACE_MS, Jobs } from '../src/jobs.ts';
import { createLogger } from '../src/log.ts';
import { DriverRunner } from '../src/runner.ts';
import { closeAll, PDF, StandInRunner, summary, testMount } from './harness.ts';
import { writeFileSync } from 'node:fs';

afterEach(closeAll);

describe('R2.F-1: health gives the true reason when the runner fails closed', () => {
  const cfg = { jobUid: 10002, jobGid: 10002, chrome: '/c', verapdfHome: '/v', pdfjsDir: '/p', sweepDirs: [], cgroupDir: '/nonexistent', jobMs: 90_000 };
  it('a helper that never proved the uid empty, with nothing of it seen alive, is kill-helper-failed; a live process is job-user-alive', async () => {
    const lines: string[] = [];
    const helper = new DriverRunner({ cfg, staticDir: '/s', driverPath: '/d', log: createLogger((l) => lines.push(l)), cleanup: () => ({ killed: 0, removed: 0, clear: false, alive: false }) });
    expect(await helper.prepare('a'.repeat(32))).toBe(false);
    expect(helper.unsafe()).toBe(true);
    expect(helper.unsafeReason()).toBe('kill-helper-failed');
    expect(lines.some((l) => l.includes('"event":"job-user-alive"') && l.includes('"reason":"kill-helper-failed"'))).toBe(true);
    const alive = new DriverRunner({ cfg, staticDir: '/s', driverPath: '/d', log: createLogger(() => undefined), cleanup: () => ({ killed: 2, removed: 0, clear: false, alive: true }) });
    await alive.prepare('b'.repeat(32));
    expect(alive.unsafeReason()).toBe('job-user-alive');
    // The first cause stays: a later pass does not rewrite it.
    const later = new DriverRunner({ cfg, staticDir: '/s', driverPath: '/d', log: createLogger(() => undefined), cleanup: (() => { let n = 0; return () => ({ killed: 0, removed: 0, clear: false, alive: n++ > 0 }); })() });
    await later.prepare('c'.repeat(32));
    await later.cleanup();
    expect(later.unsafeReason()).toBe('kill-helper-failed');
    // A runner that never failed closed keeps the old default.
    expect(new DriverRunner({ cfg, staticDir: '/s', driverPath: '/d', log: createLogger(() => undefined) }).unsafeReason()).toBe('job-user-alive');
  });

  it('the mount\'s health and its refusals carry that reason', async () => {
    class Closed extends StandInRunner {
      closed = false;
      unsafe() {
        return this.closed;
      }
      unsafeReason() {
        return 'kill-helper-failed' as const;
      }
    }
    const runner = new Closed();
    const m = await testMount({ runner });
    runner.closed = true;
    const h = (await (await m.call('/api/health')).json()) as { capture: boolean; selfTest: { reason: string } };
    expect(h.capture).toBe(false);
    expect(h.selfTest.reason).toBe('kill-helper-failed');
  });
});

describe('R3.F-2 and AC-64: how long a result is handed out', () => {
  const roots: string[] = [];
  const lines: string[] = [];
  afterEach(() => {
    for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  });
  async function finished(now: { t: number }) {
    const root = mkdtempSync(path.join(tmpdir(), 'hac-age-'));
    roots.push(root);
    const runner = new StandInRunner();
    runner.auto = () => ({ ok: true, output: Buffer.from('{"result":1}'), summary: summary() });
    const jobs = new Jobs({ root, runner, log: createLogger((l) => lines.push(l)), jobUid: null, jobGid: null, keepMs: 600_000, heldBytes: 40 * 2 ** 20, now: () => now.t });
    const up = path.join(root, 'upload.part');
    writeFileSync(up, PDF);
    const job = jobs.start('owner', up, () => undefined);
    await jobs.idle();
    return { jobs, job };
  }

  it('a result sent once is there again within the minute, gone after it (find, result and the sweep)', async () => {
    const now = { t: 1_000_000 };
    const { jobs, job } = await finished(now);
    const r = jobs.result('owner', job.id)!;
    r.fetched();
    now.t += FETCHED_GRACE_MS - 1;
    expect(jobs.result('owner', job.id)?.bytes.toString()).toBe('{"result":1}');
    // A second send does not move the minute.
    jobs.result('owner', job.id)!.fetched();
    now.t += 1;
    expect(jobs.find('owner', job.id)).toBeNull();
    expect(jobs.heldBytes()).toBe(0);
    // Logged as the sweep logs it: its minute after the fetch ended, not its 10 minutes (R6.1-7).
    expect(lines.at(-1)).toContain('"reason":"fetched"');
    // The sweep drops a fetched result too, before its 10 minutes.
    const s = await finished(now);
    s.jobs.result('owner', s.job.id)!.fetched();
    now.t += FETCHED_GRACE_MS;
    expect(s.jobs.sweep()).toBeGreaterThanOrEqual(1);
    expect(s.jobs.heldBytes()).toBe(0);
  });

  it('no result is handed out 10 minutes after its job ended, even before the sweep', async () => {
    const now = { t: 5_000_000 };
    const { jobs, job } = await finished(now);
    now.t += 600_000 - 1;
    expect(jobs.result('owner', job.id)).not.toBeNull();
    now.t += 1;
    expect(jobs.result('owner', job.id)).toBeNull();
    expect(jobs.find('owner', job.id)).toBeNull();
    expect(jobs.heldBytes()).toBe(0);
  });
});
