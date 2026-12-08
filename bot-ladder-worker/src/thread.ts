/**
 * One play in a worker thread (AC-46): the host can terminate the thread at any moment, which is the only way to
 * stop work the interpreter does not poll. The thread writes each call's start and end into shared memory, so the
 * host reads the running call's time while the call runs; it posts only the outcome.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { BotSandbox, newGame, playMatch, RULE_LIMITS, startInfo, type MatchOptions } from '../../bot-ladder/src/core/index.ts';
import { hubSandboxes } from './interpreter.ts';
import { selfTestMatch } from './selftest-match.ts';
import { CLOCK, counterStill, type LoadAnswer, type ThreadRequest } from './protocol.ts';
import { ownThreadCpu, threadId, usable } from './cpu.ts';

const now = () => performance.timeOrigin + performance.now();

async function main(req: ThreadRequest): Promise<unknown> {
  const clock = new Float64Array(req.clock);
  clock[CLOCK.side] = -1;
  // CR-17 (D-92): this thread's kernel id, so the host reads its CPU time while a call runs; -1 when it cannot be
  // read, and the host then bounds a tick on the wall clock. Written before any call starts. R3b.F1-2 (D-93): by now
  // the thread has loaded its modules, so a counter that counts is above 0; one that reads 0 is no clock.
  const cpu = usable(ownThreadCpu());
  const tid = cpu === null ? -1 : threadId();
  clock[CLOCK.tid] = tid;
  if (req.kind === 'self-test') return selfTestMatch(hubSandboxes());
  // A failed reading is NaN, which passes no bound and sets no longest tick (never a stop it did not earn).
  const cpuNow = () => (tid > 0 ? (cpu!.read() ?? Number.NaN) : 0);
  const callClock: NonNullable<MatchOptions['callClock']> = {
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
      // CR-19 (D-94): the bot's own calls in its thread's CPU time, for AC-46 (iv). A failed reading adds nothing.
      if (cpuMs >= 0) clock[side === 0 ? CLOCK.cpuSum0 : CLOCK.cpuSum1] += cpuMs;
      // R3b.F1-2 (D-93): a long call with not a nanosecond on the counter: the counter does not count.
      if (counterStill(tid, ms, cpuMs)) clock[CLOCK.cpuStill] = 1;
      if (clock[CLOCK.kind] === 1) {
        const longest = side === 0 ? CLOCK.longest0 : CLOCK.longest1;
        if (ms > clock[longest]) clock[longest] = ms;
        const longestCpu = side === 0 ? CLOCK.longestCpu0 : CLOCK.longestCpu1;
        if (cpuMs > clock[longestCpu]) clock[longestCpu] = cpuMs;
      }
      clock[CLOCK.side] = -1;
    },
  };
  if (req.kind === 'load') {
    // One bot's load alone, as playMatchWith runs it for that side: the same state, seed, info and limits (R4.2-3).
    const m = req.match;
    const qjs = await hubSandboxes()();
    const state = newGame(m.mapId, m.seed);
    callClock.start(req.side, 'load');
    const loaded = BotSandbox.load(qjs, (req.side === 0 ? m.a : m.b).source, { seed: m.seed, side: req.side, info: startInfo(state, req.side), limits: m.limits ?? RULE_LIMITS });
    callClock.end(req.side);
    if (!loaded.ok) return { ok: false, status: loaded.status } satisfies LoadAnswer;
    loaded.sandbox.dispose();
    return { ok: true } satisfies LoadAnswer;
  }
  const opts: MatchOptions = { ...req.match, callClock };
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
