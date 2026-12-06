/** cpu.ts (CR-17, D-92): a thread's CPU time from /proc, and null wherever it cannot be read. Linux only, as the hub. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { cpuReader, ownThreadCpu, threadCpu, threadId } from '../src/cpu.ts';

describe('cpu.ts: a thread\'s CPU time', () => {
  it('reads this thread\'s own CPU time, which grows with work and not with waiting', () => {
    expect(threadId()).toBeGreaterThan(0);
    const r = ownThreadCpu()!;
    expect(r).not.toBeNull();
    const a = r.read()!;
    const end = performance.now() + 30;
    while (performance.now() < end) { /* spin */ }
    const b = r.read()!;
    expect(b - a).toBeGreaterThan(20);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    expect(r.read()! - b).toBeLessThan(8);
    r.close();
    expect(r.read()).toBeNull();
    r.close();
  });
  it('reads another thread by its id while it runs, and gives null once it has exited (ESRCH)', async () => {
    const w = new Worker("const { parentPort } = require('node:worker_threads'); const fs = require('node:fs'); parentPort.postMessage(Number(fs.readlinkSync('/proc/thread-self').split('/').pop())); const end = Date.now() + 300; while (Date.now() < end) {}", { eval: true });
    const tid = await new Promise<number>((res) => w.once('message', res));
    const r = threadCpu(tid)!;
    expect(r).not.toBeNull();
    expect(r.read()).toBeGreaterThanOrEqual(0);
    await new Promise((res) => w.once('exit', res));
    expect(r.read()).toBeNull();
    r.close();
  });
  it('no reader where the file is missing, or holds no number', () => {
    expect(cpuReader('/proc/self/task/0/schedstat')).toBeNull();
    expect(threadCpu(2 ** 30)).toBeNull();
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cpu-')), 'schedstat');
    fs.writeFileSync(f, 'none of it');
    expect(cpuReader(f)).toBeNull();
    fs.writeFileSync(f, '');
    expect(cpuReader(f)).toBeNull();
    fs.writeFileSync(f, '12000000 5 6\n');
    expect(cpuReader(f)!.read()).toBe(12);
  });
});
