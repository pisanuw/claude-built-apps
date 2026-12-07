/**
 * A thread entry for the runner's tests (CR-17, D-92): it speaks the real thread's clock protocol (protocol.ts) but
 * plays no match. Side A's one tick, chosen by the match's `mapId`: 'wait' waits 400 ms with no CPU (`Atomics.wait`, as
 * a paused container does), 'wait5' the same for 5 s, 'spin' spins on the CPU until the host stops it (R3b.F1-3: no
 * wall-time limit), and 'still' first plays a tick of 100 ms whose counter reading does not move (R3b.F1-2: a counter
 * that does not count), then waits 5 s ('still-answer': the same, then answers at once; R3b.F3-3). Never shipped.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { ownThreadCpu, threadId } from '../src/cpu.ts';
import { CLOCK, counterStill, type ThreadRequest } from '../src/protocol.ts';

const req = workerData as Extract<ThreadRequest, { kind: 'match' }>;
const clock = new Float64Array(req.clock);
const cpu = ownThreadCpu();
const tid = cpu === null ? -1 : threadId();
clock[CLOCK.tid] = tid;
const now = () => performance.timeOrigin + performance.now();
const cpuNow = () => cpu?.read() ?? 0;
const call = (side: 0 | 1, kind: 0 | 1, body: () => void, stuck = false) => {
  clock[CLOCK.kind] = kind;
  clock[CLOCK.cpuStart] = cpuNow();
  clock[CLOCK.start] = now();
  clock[CLOCK.side] = side;
  body();
  const ms = now() - clock[CLOCK.start];
  const cpuMs = stuck ? 0 : cpuNow() - clock[CLOCK.cpuStart];
  if (counterStill(tid, ms, cpuMs)) clock[CLOCK.cpuStill] = 1;
  clock[side === 0 ? CLOCK.sum0 : CLOCK.sum1] += ms;
  if (kind === 1) {
    if (ms > clock[side === 0 ? CLOCK.longest0 : CLOCK.longest1]) clock[side === 0 ? CLOCK.longest0 : CLOCK.longest1] = ms;
    if (cpuMs > clock[side === 0 ? CLOCK.longestCpu0 : CLOCK.longestCpu1]) clock[side === 0 ? CLOCK.longestCpu0 : CLOCK.longestCpu1] = cpuMs;
  }
  clock[CLOCK.side] = -1;
};
const wait = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const spin = (): never => { for (;;) Math.sqrt(2); };
const mode = req.match.mapId;
call(0, 0, () => {});
call(1, 0, () => {});
if (mode === 'still' || mode === 'still-answer') call(0, 1, () => wait(100), true);
call(0, 1, () => (mode === 'spin' ? spin() : mode === 'still-answer' ? undefined : wait(mode === 'wait' ? 400 : 5_000)));
call(1, 1, () => {});
parentPort!.postMessage({ ok: true, out: { kind: 'replay', replay: { result: { winner: 'draw', reason: 'cap' } } } });
