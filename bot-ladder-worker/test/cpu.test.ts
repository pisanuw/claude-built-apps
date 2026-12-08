/** cpu.ts (CR-17, D-92): a thread's CPU time from /proc, and null wherever it cannot be read. Linux only, as the hub. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { cpuReader, ownThreadCpu, threadCpu, threadId, usable } from '../src/cpu.ts';
import { counterStill } from '../src/protocol.ts';

describe('cpu.ts: a thread\'s CPU time', () => {
  it('reads this thread\'s own CPU time, which grows with work and not with waiting', () => {
    expect(threadId()).toBeGreaterThan(0);
    const r = ownThreadCpu()!;
    expect(r).not.toBeNull();
    const a = r.read()!;
    // Spin until the counter has moved 20 ms, not for a wall time: a busy host gives this thread less than a CPU (the
    // two older wall-clock forms failed under load, HANDOFF.md). The 10 s are only a stop for a counter that never moves.
    const end = performance.now() + 10_000;
    while (r.read()! - a <= 20 && performance.now() < end) { /* spin */ }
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
  it('R3b.F1-2: a counter is the clock only if it has counted: one that reads 0 (or fails) is closed and gives no reader', () => {
    let closed = 0;
    const stub = (v: number | null) => ({ read: () => v, close: () => void closed++ });
    expect(usable(stub(0))).toBeNull();
    expect(usable(stub(null))).toBeNull();
    expect(closed).toBe(2);
    const live = stub(0.4);
    expect(usable(live)).toBe(live);
    expect(usable(null)).toBeNull();
    expect(closed).toBe(2);
    // This thread has run code, so its own counter is usable here.
    const own = usable(ownThreadCpu());
    expect(own).not.toBeNull();
    own!.close();
  });
  it('R3b.F1-2: a finished call over 50 ms of wall time with not a nanosecond of CPU shows a counter that does not count; the nearest cases do not', () => {
    expect(counterStill(12, 51, 0)).toBe(true);
    expect(counterStill(12, 50, 0)).toBe(false);
    expect(counterStill(12, 400, 0.001)).toBe(false);
    expect(counterStill(-1, 400, 0)).toBe(false);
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
