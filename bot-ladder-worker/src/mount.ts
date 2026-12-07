/**
 * Bot Ladder's mount, as backend-hub loads it (backend-hub/src/bot-ladder.ts): `startBotLadder(env, { basePath,
 * heavy })` returns the handler for the routes below /bot-ladder and the runner, which tests and M4's round routes
 * call in-process.
 *
 * - Routes (AC-44): only `GET /api/health` (and its CORS preflight). No route runs a submitted source; M4 adds the
 *   round routes of AC-53, which reach the runner through `askRound`.
 * - Health (AC-43): the stored result of a self-test, a one-tick match in a worker thread, run at start and then at
 *   most every 10 minutes; the route never runs a match. While the self-test fails, `sandbox` is false and the
 *   runner takes no round; the hub's other mounts are not affected.
 * - CORS (AC-47): for `https://bot-ladder.hintwise.org` only, and `http://localhost:4173` only when
 *   `BOT_LADDER_DEV_ORIGIN` is set; any other origin gets no CORS header.
 * - The runner (AC-45, AC-46, AC-87): one round at a time through the queue, one match at a time under the hub's
 *   heavy-job lock, each in a worker thread with the wall-clock rules.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MatchLock, REAL_CLOCK, type Clock, type HeavyLockLike } from './lock.ts';
import { RoundQueue, type Asked } from './queue.ts';
import { runRound, type RoundMatch, type RoundOutcome } from './round.ts';
import { runThread, threadPlayer, type Player } from './runner.ts';
import type { SelfTestOutcome } from './selftest-match.ts';
import { TIME_RULES } from './limits.ts';

export const APP_ORIGIN = 'https://bot-ladder.hintwise.org';
export const DEV_ORIGIN = 'http://localhost:4173';
export const SELF_TEST_EVERY_MS = 10 * 60_000;

export interface HealthView {
  ok: true;
  sandbox: boolean;
  /** When the stored self-test ran (ISO 8601), or null before the first. */
  checkedAt: string | null;
}

export interface BotLadderOptions {
  basePath?: string;
  heavy: HeavyLockLike;
  /** For tests. */
  selfTest?: () => Promise<SelfTestOutcome>;
  play?: Player;
  clock?: Clock;
  selfTestEveryMs?: number;
  log?: (line: string) => void;
}

export interface BotLadder {
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  /** Resolves with the health after the first self-test. */
  ready: Promise<HealthView>;
  health: () => HealthView;
  /** Asks for a round (AC-45); 'unavailable' while the self-test fails (AC-43). */
  askRound: (ladderId: string, matches: RoundMatch[], done?: (out: RoundOutcome) => void) => Asked | 'unavailable';
  queue: RoundQueue;
  stop: () => void;
}

/** The thread's self-test, with the same backstop as a match. */
export async function threadSelfTest(): Promise<SelfTestOutcome> {
  try {
    const r = await runThread((clock) => ({ kind: 'self-test', clock }), { rules: TIME_RULES });
    if ('stop' in r) return { ok: false, detail: `stopped: ${r.stop.reason}` };
    // R3b.F1-2 (D-93): the stored result says which clock the time bound reads on this host.
    return { ...(r.answer as SelfTestOutcome), clock: r.threadClock };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}

/** A request's path, or null when its address cannot be read (TR3b-1, D-99). */
export function pathOf(url: string | undefined): string | null {
  try {
    return new URL(url ?? '/', 'http://hub').pathname;
  } catch {
    return null;
  }
}

/** The CORS headers for a request's origin: the app's, the dev origin when allowed, otherwise none. */
export function corsFor(origin: string | undefined, devAllowed: boolean): Record<string, string> {
  const ok = origin === APP_ORIGIN || (devAllowed && origin === DEV_ORIGIN);
  return ok ? { 'access-control-allow-origin': origin as string, vary: 'Origin' } : { vary: 'Origin' };
}

export async function startBotLadder(env: Record<string, string | undefined>, opts: BotLadderOptions): Promise<BotLadder> {
  const devAllowed = Boolean(env.DEV_ORIGIN);
  const selfTest = opts.selfTest ?? threadSelfTest;
  const clock = opts.clock ?? REAL_CLOCK;
  const log = opts.log ?? ((line: string) => console.log(line));
  const play = opts.play ?? threadPlayer();
  const lock = new MatchLock(opts.heavy, clock);
  const queue = new RoundQueue((e) => log(`bot-ladder: a round failed (${e instanceof Error ? e.message : String(e)})`));
  let health: HealthView = { ok: true, sandbox: false, checkedAt: null };

  // The self-test running now, if any: a round waits for it before its first match, so a self-test and a match never
  // run at once (AC-45, R3b.1-4 (1)), and reads its answer (AC-43, R3b.1-4 (2)).
  let checking: Promise<HealthView> | null = null;
  let loggedClock: SelfTestOutcome['clock'] | undefined;
  const check = (): Promise<HealthView> => {
    const run = (async () => {
      const r = await selfTest();
      health = { ok: true, sandbox: r.ok, checkedAt: new Date(clock.now()).toISOString() };
      // Logged at the first pass, at a pass after a failure, and when the clock changes, not at every pass (R3b.F2-4,
      // D-143; R3b.F3-3, D-148).
      if (!r.ok) {
        loggedClock = undefined;
        log(`bot-ladder: the self-test failed (${r.detail}); the runner takes no round`);
      } else if (r.clock && r.clock !== loggedClock) {
        loggedClock = r.clock;
        log(`bot-ladder: the self-test passed; the time bound reads ${r.clock === 'cpu' ? "the thread's CPU time" : 'the wall clock'}`);
      }
      return health;
    })();
    checking = run;
    void run.finally(() => {
      if (checking === run) checking = null;
    });
    return run;
  };
  const ready = check();
  // One match at a time in the whole mount (AC-45): while a round runs, the stored result stands until the next turn.
  const timer = setInterval(() => {
    if (queue.state().running === null) void check();
  }, opts.selfTestEveryMs ?? SELF_TEST_EVERY_MS);
  timer.unref();

  // TR3b-1 (D-99; m4's D-113 brought down): no request ends the hub. Every route runs inside a try, and a failure is
  // answered 500 and logged; the hub catches a rejection too.
  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      await route(req, res);
    } catch (e) {
      log(`bot-ladder: a request failed (${e instanceof Error ? `${e.name}: ${e.message}` : String(e)})`.slice(0, 300));
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsFor(req.headers.origin, devAllowed) });
        res.end(JSON.stringify({ error: 'Something went wrong on the hub.' }));
      } else if (!res.writableEnded) res.end();
    }
  };

  const route = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const cors = corsFor(req.headers.origin, devAllowed);
    const json = (status: number, body: unknown, extra: Record<string, string> = {}) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors, ...extra });
      res.end(JSON.stringify(body));
    };
    // An address that cannot be read (`//`, which names no host) is no route: 404 (TR3b-1).
    const pathname = pathOf(req.url);
    if (pathname === null) return json(404, { error: 'Not found.' });
    if (pathname === '/api/health' && req.method === 'OPTIONS') {
      // The preflight's own headers only for an origin CORS allows: any other origin gets no CORS header (AC-47).
      const allowed = 'access-control-allow-origin' in cors;
      res.writeHead(204, allowed ? { ...cors, 'access-control-allow-methods': 'GET', 'access-control-max-age': '600' } : cors);
      res.end();
      return;
    }
    if (pathname === '/api/health' && (req.method === 'GET' || req.method === 'HEAD')) return json(200, health);
    json(404, { error: 'Not found.' });
  };

  const askRound = (ladderId: string, matches: RoundMatch[], done?: (out: RoundOutcome) => void): Asked | 'unavailable' => {
    if (!health.sandbox) return 'unavailable';
    return queue.ask(ladderId, async () => {
      if (checking) await checking;
      // A round asked for before the self-test failed takes no match: it ends as stopped, which M4 reads as failed.
      if (!health.sandbox) {
        log(`bot-ladder: round of ${ladderId} not run: the self-test failed`);
        done?.({ ends: [], rejected: new Map(), stopped: true });
        return;
      }
      const out = await runRound(matches, { play, beforeMatch: () => lock.take(), afterMatch: () => lock.free(), log });
      if (out.stopped) log(`bot-ladder: round of ${ladderId} stopped: the heavy-job lock was not had for 8 minutes`);
      done?.(out);
    });
  };

  return { handle, ready, health: () => health, askRound, queue, stop: () => clearInterval(timer) };
}
