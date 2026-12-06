/**
 * The runner's thread for AC-39 (e)'s worst legal match (AC-59, R3b.1-6 (3)): thread.ts's clock protocol, the same
 * shared slots, so the runner's own watch and TIME_RULES judge it as any match, playing `playWorst` from the 40-unit
 * start. Its answer has the shape of a match's outcome (kind 'replay', replay.result) for the round. Mounted with
 * probe.ts; never in the image.
 */
import { parentPort, workerData } from 'node:worker_threads';
import type * as Interp from '../../src/interpreter.ts';
import type * as Cpu from '../../src/cpu.ts';
import type * as Protocol from '../../src/protocol.ts';
import { playWorst } from './worst.ts';

const ROOT = process.env.BL_ROOT ?? '/app';
const { hubSandboxes } = (await import(`${ROOT}/bot-ladder-worker/src/interpreter.ts`)) as typeof Interp;
const { ownThreadCpu, threadId } = (await import(`${ROOT}/bot-ladder-worker/src/cpu.ts`)) as typeof Cpu;
const { CLOCK } = (await import(`${ROOT}/bot-ladder-worker/src/protocol.ts`)) as typeof Protocol;

const req = workerData as { match: { mapId: string; seed: number; a: { source: string }; b: { source: string } }; clock: SharedArrayBuffer };
const clock = new Float64Array(req.clock);
clock[CLOCK.side] = -1;
const cpu = ownThreadCpu();
const tid = cpu === null ? -1 : threadId();
clock[CLOCK.tid] = tid;
const cpuNow = () => (tid > 0 ? (cpu!.read() ?? Number.NaN) : 0);
const now = () => performance.timeOrigin + performance.now();
try {
  const res = await playWorst(hubSandboxes(), [req.match.a.source, req.match.b.source], req.match.mapId, req.match.seed, 3000, {
    start(side, kind) {
      clock[CLOCK.kind] = kind === 'load' ? 0 : 1;
      clock[CLOCK.cpuStart] = cpuNow();
      clock[CLOCK.start] = now();
      clock[CLOCK.side] = side;
    },
    end(side) {
      const ms = now() - clock[CLOCK.start];
      const cpuMs = cpuNow() - clock[CLOCK.cpuStart];
      clock[side === 0 ? CLOCK.sum0 : CLOCK.sum1] += ms;
      if (clock[CLOCK.kind] === 1) {
        const l = side === 0 ? CLOCK.longest0 : CLOCK.longest1;
        if (ms > clock[l]) clock[l] = ms;
        const lc = side === 0 ? CLOCK.longestCpu0 : CLOCK.longestCpu1;
        if (cpuMs > clock[lc]) clock[lc] = cpuMs;
      }
      clock[CLOCK.side] = -1;
    },
  });
  parentPort!.postMessage({ ok: true, out: { kind: 'replay', replay: { result: { winner: res.winner, reason: res.reason, ticks: res.ticks, overBudget: res.over } }, worst: res } });
} catch (e) {
  parentPort!.postMessage({ ok: false, message: e instanceof Error ? e.message : String(e) });
}
