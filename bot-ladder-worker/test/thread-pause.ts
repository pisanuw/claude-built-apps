/**
 * A thread entry for the runner's tests (CR-17, D-92): it speaks the real thread's clock protocol (protocol.ts) but
 * plays no match. Side A's one tick either waits 400 ms with no CPU (`Atomics.wait`, as a paused container does) or
 * spins 400 ms on the CPU, chosen by the match's `mapId` ('wait' or 'spin'). Never shipped.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { ownThreadCpu, threadId } from '../src/cpu.ts';
import { CLOCK, type ThreadRequest } from '../src/protocol.ts';

const req = workerData as Extract<ThreadRequest, { kind: 'match' }>;
const clock = new Float64Array(req.clock);
const cpu = ownThreadCpu();
const tid = cpu === null ? -1 : threadId();
clock[CLOCK.tid] = tid;
const now = () => performance.timeOrigin + performance.now();
const cpuNow = () => cpu?.read() ?? 0;
const call = (side: 0 | 1, kind: 0 | 1, body: () => void) => {
  clock[CLOCK.kind] = kind;
  clock[CLOCK.cpuStart] = cpuNow();
  clock[CLOCK.start] = now();
  clock[CLOCK.side] = side;
  body();
  const ms = now() - clock[CLOCK.start];
  const cpuMs = cpuNow() - clock[CLOCK.cpuStart];
  clock[side === 0 ? CLOCK.sum0 : CLOCK.sum1] += ms;
  if (kind === 1) {
    if (ms > clock[side === 0 ? CLOCK.longest0 : CLOCK.longest1]) clock[side === 0 ? CLOCK.longest0 : CLOCK.longest1] = ms;
    if (cpuMs > clock[side === 0 ? CLOCK.longestCpu0 : CLOCK.longestCpu1]) clock[side === 0 ? CLOCK.longestCpu0 : CLOCK.longestCpu1] = cpuMs;
  }
  clock[CLOCK.side] = -1;
};
const wait = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const spin = (ms: number) => { const end = now() + ms; let x = 0; while (now() < end) x++; return x; };
call(0, 0, () => {});
call(1, 0, () => {});
call(0, 1, () => (req.match.mapId === 'spin' ? spin(400) : wait(400)));
call(1, 1, () => {});
parentPort!.postMessage({ ok: true, out: { kind: 'replay', replay: { result: { winner: 'draw', reason: 'cap' } } } });
