/**
 * One play in a worker thread (AC-46): the host can terminate the thread at any moment, which is the only way to
 * stop work the interpreter does not poll. The thread writes each call's start and end into shared memory, so the
 * host reads the running call's time while the call runs; it posts only the outcome.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { playMatch, type MatchOptions } from '../../bot-ladder/src/core/index.ts';
import { hubSandboxes } from './interpreter.ts';
import { selfTestMatch } from './selftest-match.ts';
import { CLOCK, type ThreadRequest } from './protocol.ts';

const now = () => performance.timeOrigin + performance.now();

async function main(req: ThreadRequest): Promise<unknown> {
  const clock = new Float64Array(req.clock);
  clock[CLOCK.side] = -1;
  if (req.kind === 'self-test') return selfTestMatch(hubSandboxes());
  const opts: MatchOptions = {
    ...req.match,
    callClock: {
      start(side, kind) {
        clock[CLOCK.kind] = kind === 'load' ? 0 : 1;
        clock[CLOCK.start] = now();
        clock[CLOCK.side] = side;
      },
      end(side) {
        const ms = now() - clock[CLOCK.start];
        clock[side === 0 ? CLOCK.sum0 : CLOCK.sum1] += ms;
        const longest = side === 0 ? CLOCK.longest0 : CLOCK.longest1;
        if (clock[CLOCK.kind] === 1 && ms > clock[longest]) clock[longest] = ms;
        clock[CLOCK.side] = -1;
      },
    },
  };
  return playMatch(hubSandboxes(), opts);
}

// Only in a thread the runner started (the build's load check imports it too).
const port = parentPort;
if (port && workerData) {
  main(workerData as ThreadRequest).then(
    (out) => port.postMessage({ ok: true, out }),
    (e: unknown) => port.postMessage({ ok: false, message: e instanceof Error ? e.message : String(e) }),
  );
}
