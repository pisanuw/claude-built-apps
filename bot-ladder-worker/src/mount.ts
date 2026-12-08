/**
 * Bot Ladder's mount, as backend-hub loads it (backend-hub/src/bot-ladder.ts): `startBotLadder(env, { basePath,
 * heavy })` returns the handler for the routes below /bot-ladder and the runner, which tests call in-process.
 *
 * - Routes (AC-44, AC-53): `GET /api/health`; the admin's round routes `POST /api/round`, `GET /api/round/<id>` and
 *   `GET /api/runner-key-hash`; and their CORS preflights. No route runs a submitted source: a round plays the
 *   entries the database gives the runner key (`start_round_with_key`), never a request's body.
 * - Health (AC-43): the stored result of a self-test, a one-tick match in a worker thread, run at start and then at
 *   most every 10 minutes; the route never runs a match. While the self-test fails, `sandbox` is false and the
 *   runner takes no round; the hub's other mounts are not affected.
 * - The admin's routes ask the database `is_admin()` with the caller's own token (403 otherwise); a round runs on the
 *   hub's runner key (`BOT_LADDER_RUNNER_KEY`, generated on the Render service by the deploy).
 * - The scheduler (AC-57, AC-86) and the admin's route ask the same queue (AC-101): one round at a time, at most 5
 *   waiting, each ladder once; a sixth is answered 503 with `Retry-After`.
 * - CORS (AC-47): for `https://bot-ladder.hintwise.org` only, and `http://localhost:4173` only when
 *   `BOT_LADDER_DEV_ORIGIN` is set; any other origin gets no CORS header.
 * - The runner (AC-45, AC-46, AC-87): one round at a time through the queue, one match at a time under the hub's
 *   heavy-job lock, each in a worker thread with the wall-clock rules.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MatchLock, REAL_CLOCK, type Clock, type HeavyLockLike } from './lock.ts';
import { RoundQueue, type Asked } from './queue.ts';
import { runRound, type RoundMatch, type RoundOutcome } from './round.ts';
import { runThread, threadLoader, threadPlayer, type Loader, type Player } from './runner.ts';
import type { SelfTestOutcome } from './selftest-match.ts';
import { TIME_RULES } from './limits.ts';
import { createDb, type Db } from './db.ts';
import { runLadderRound, type RoundProgress } from './ladder.ts';
import { MAX_QUEUED, RETRY_AFTER_S } from './queue.ts';
import { PlayCount, Scheduler, SCHEDULE_EVERY_MS, SCHEDULE_FIRST_MS } from './scheduler.ts';
import { sha256 } from '../../bot-ladder/src/core/index.ts';

export const APP_ORIGIN = 'https://bot-ladder.hintwise.org';
export const DEV_ORIGIN = 'http://localhost:4173';
export const SELF_TEST_EVERY_MS = 10 * 60_000;
/** The largest request body read (`{ "ladderId": "<uuid>" }` is about 50 bytes). */
export const MAX_BODY_BYTES = 1024;
/** How long `POST /api/round` waits for a round it started to get its id before it answers 202 without it. */
export const START_WAIT_MS = 10_000;
/** The rounds the progress route remembers. */
export const KEEP_ROUNDS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  /** Loads one bot alone (D-123); the runner's thread loader when not given. */
  loads?: Loader;
  clock?: Clock;
  selfTestEveryMs?: number;
  log?: (line: string) => void;
  /** For tests: the database (otherwise made from SUPABASE_URL and SUPABASE_ANON_KEY), or its fetch. */
  db?: Db | null;
  fetch?: typeof fetch;
  /** For tests: the scheduler's first look and its period; 0 turns its timer off (tests call `scheduler.tick`). */
  scheduleFirstMs?: number;
  scheduleEveryMs?: number;
}

export interface BotLadder {
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  /** Resolves with the health after the first self-test. */
  ready: Promise<HealthView>;
  health: () => HealthView;
  /** Asks for a round of given matches (AC-45; m3b's runner, kept for tests); 'unavailable' while the self-test fails (AC-43). */
  askRound: (ladderId: string, matches: RoundMatch[], done?: (out: RoundOutcome) => void) => Asked | 'unavailable';
  /** Asks for a ladder's round, as the admin's route and the scheduler do (AC-101). */
  askLadder: (ladderId: string, by: RoundProgress['by'], expected?: number) => { answer: Asked | 'unavailable'; progress: RoundProgress | null };
  /** The rounds asked for, by the hub's id. */
  rounds: () => RoundProgress[];
  scheduler: Scheduler;
  queue: RoundQueue;
  /** The plays the mount started in this UTC day (TR4-1), which the scheduler's budget counts. */
  playedToday: () => number;
  /** The rounds whose start an admin's request may still wait for (TR4-6 (4)): none once each has ended. */
  waiting: () => number;
  stop: () => void;
}

/**
 * Reads a request's body, refusing one over `max` bytes before it is parsed. Never rejects: a body that does not
 * arrive whole (the client closed the connection, R4.1-2) gives null, like one over the cap.
 */
export function readBody(req: IncomingMessage, max: number = MAX_BODY_BYTES): Promise<string | null> {
  return new Promise((resolve) => {
    // A client that went away while is_admin was asked: its close has passed, so no event would come (TR4-6 (2)).
    if (req.destroyed) return resolve(null);
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > max) {
      req.resume();
      return resolve(null);
    }
    const parts: Buffer[] = [];
    let n = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      if (over) return;
      n += c.length;
      if (n > max) {
        over = true;
        parts.length = 0;
        return;
      }
      parts.push(c);
    });
    req.on('end', () => resolve(over ? null : Buffer.concat(parts).toString('utf8')));
    req.on('error', () => resolve(null));
    req.on('aborted', () => resolve(null));
    req.on('close', () => {
      if (!req.complete) resolve(null);
    });
  });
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

/** The admin's routes: the preflight allows what the admin panel sends (its token and a JSON body). */
const ADMIN_ROUTE = /^\/api\/(round|round\/[^/]+|runner-key-hash)$/;
/** A round's id in the progress route: a hub id (`hub-...`) or a round's uuid, read as is, never decoded (R4.1-2). */
const ROUND_ID = /^[a-z0-9-]{1,64}$/;

export async function startBotLadder(env: Record<string, string | undefined>, opts: BotLadderOptions): Promise<BotLadder> {
  const devAllowed = Boolean(env.DEV_ORIGIN);
  const selfTest = opts.selfTest ?? threadSelfTest;
  const clock = opts.clock ?? REAL_CLOCK;
  const log = opts.log ?? ((line: string) => console.log(line));
  // Every play the mount starts, first plays and the replays of voids, counts against the day's budget (TR4-1, TR4-4).
  const played = new PlayCount(() => clock.now());
  const playOne = opts.play ?? threadPlayer();
  const play: Player = (spec) => {
    played.add();
    return playOne(spec);
  };
  const loads = opts.loads ?? threadLoader();
  const lock = new MatchLock(opts.heavy, clock);
  const queue = new RoundQueue((e) => log(`bot-ladder: a round failed (${e instanceof Error ? e.message : String(e)})`));
  let health: HealthView = { ok: true, sandbox: false, checkedAt: null };
  const key = env.RUNNER_KEY && env.RUNNER_KEY.length >= 16 ? env.RUNNER_KEY : null;
  const db: Db | null = opts.db !== undefined ? opts.db : env.SUPABASE_URL && env.SUPABASE_ANON_KEY ? createDb({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, fetch: opts.fetch, log }) : null;
  const progress = new Map<string, RoundProgress>();
  let serial = 0;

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
      // A client that went away gets nothing written (R4.1-2).
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors, ...extra });
      res.end(JSON.stringify(body));
    };
    // An address that cannot be read (`//`, which names no host) is no route: 404 (TR3b-1).
    const pathname = pathOf(req.url);
    if (pathname === null) return json(404, { error: 'Not found.' });
    const allowed = 'access-control-allow-origin' in cors;
    if (pathname === '/api/health' && req.method === 'OPTIONS') {
      // The preflight's own headers only for an origin CORS allows: any other origin gets no CORS header (AC-47).
      res.writeHead(204, allowed ? { ...cors, 'access-control-allow-methods': 'GET', 'access-control-max-age': '600' } : cors);
      res.end();
      return;
    }
    if (pathname === '/api/health' && (req.method === 'GET' || req.method === 'HEAD')) return json(200, health);
    if (!ADMIN_ROUTE.test(pathname)) return json(404, { error: 'Not found.' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, allowed ? { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' } : cors);
      res.end();
      return;
    }
    const isPost = pathname === '/api/round';
    if (isPost ? req.method !== 'POST' : req.method !== 'GET') return json(405, { error: 'Method not allowed.' }, { allow: isPost ? 'POST, OPTIONS' : 'GET, OPTIONS' });
    // Admins only (AC-53): the database's is_admin(), asked with the caller's own token.
    if (!db) return json(503, { error: 'The runner has no database settings.' });
    const token = /^Bearer ([A-Za-z0-9._~+/=-]{1,4096})$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
    if (!token) return json(403, { error: 'Admins only.' });
    try {
      if (!(await db.isAdmin(token))) return json(403, { error: 'Admins only.' });
    } catch (e) {
      log(`bot-ladder: is_admin failed (${e instanceof Error ? e.message : String(e)})`);
      return json(502, { error: 'The database could not say who you are. Try again.' });
    }
    if (pathname === '/api/runner-key-hash') {
      if (!key) return json(503, { error: 'The hub has no runner key.' });
      return json(200, { sha256: sha256(key) });
    }
    if (!isPost) {
      const id = pathname.slice('/api/round/'.length);
      if (!ROUND_ID.test(id)) return json(404, { error: 'No such round.' });
      const p = progress.get(id) ?? [...progress.values()].find((x) => x.roundId === id);
      return p ? json(200, view(p)) : json(404, { error: 'No such round.' });
    }
    const body = await readBody(req);
    if (body === null) return json(413, { error: 'The request is too large.' });
    let ladderId: unknown;
    try {
      ladderId = (JSON.parse(body) as { ladderId?: unknown }).ladderId;
    } catch {
      return json(400, { error: 'Send { "ladderId": "<id>" } as JSON.' });
    }
    if (typeof ladderId !== 'string' || !UUID.test(ladderId)) return json(400, { error: 'Send { "ladderId": "<id>" } as JSON.' });
    if (!key) return json(503, { error: 'The hub has no runner key.' });
    const { answer, progress: p } = askLadder(ladderId, 'admin');
    if (answer === 'unavailable') return json(503, { error: 'The runner is not available: its self-test failed.' }, { 'retry-after': String(RETRY_AFTER_S) });
    if (answer === 'full') return json(503, { error: `The queue is full (${MAX_QUEUED} ladders wait). Try again later.` }, { 'retry-after': String(RETRY_AFTER_S) });
    if (answer === 'already' && (p === null || p.status === 'running')) return json(409, { error: 'A round is running for this ladder.', ...(p ? view(p) : {}) });
    const q = p as RoundProgress;
    if (answer === 'already') return json(202, view(q));
    if (answer === 'started') await waitStarted(q);
    if (q.status === 'refused' && q.note === 'A round is running for this ladder.') return json(409, { error: q.note, ...view(q) });
    if (q.status === 'refused' || q.status === 'failed') return json(q.note === 'No such ladder.' ? 404 : 502, { error: q.note, ...view(q) });
    return json(202, view(q));
  };

  const view = (p: RoundProgress) => ({ id: p.id, roundId: p.roundId, ladderId: p.ladderId, by: p.by, status: p.status, done: p.done, total: p.total, note: p.note });
  const startedSignals = new Map<RoundProgress, Promise<void>>();
  const waitStarted = async (p: RoundProgress) => {
    const signal = startedSignals.get(p);
    if (!signal) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([signal, new Promise<void>((r) => (t = setTimeout(r, START_WAIT_MS)))]);
    clearTimeout(t);
  };

  const askLadder = (ladderId: string, by: RoundProgress['by'], expected = 0): { answer: Asked | 'unavailable'; progress: RoundProgress | null } => {
    const current = () => [...progress.values()].reverse().find((x) => x.ladderId === ladderId && (x.status === 'queued' || x.status === 'running')) ?? null;
    if (!health.sandbox) return { answer: 'unavailable', progress: null };
    if (!db || !key) return { answer: 'unavailable', progress: null };
    const p: RoundProgress = { id: `hub-${Date.now().toString(36)}-${(++serial).toString(36)}`, ladderId, by, status: 'queued', roundId: null, done: 0, total: expected, note: null };
    let notify = () => {};
    startedSignals.set(p, new Promise<void>((r) => (notify = r)));
    const answer = queue.ask(ladderId, async () => {
      // The signal goes however the round ends, the self-test's failure included (TR4-6 (4)).
      try {
        if (checking) await checking;
        if (!health.sandbox) {
          p.status = 'failed';
          p.note = 'the self-test failed; the round took no match';
          log(`bot-ladder: round of ${ladderId} not run: the self-test failed`);
          return;
        }
        await runLadderRound(p, { db, key, play, loads, beforeMatch: (beat) => lock.take(beat), afterMatch: () => lock.free(), log, onStarted: notify, now: () => clock.now() });
      } finally {
        notify();
        startedSignals.delete(p);
      }
    });
    if (answer === 'already' || answer === 'full') {
      startedSignals.delete(p);
      return { answer, progress: answer === 'already' ? current() : null };
    }
    progress.set(p.id, p);
    // Only the newest rounds are remembered; one that is queued or running is never dropped.
    for (const [id, x] of progress) {
      if (progress.size <= KEEP_ROUNDS) break;
      if (x.status !== 'queued' && x.status !== 'running') progress.delete(id);
    }
    return { answer, progress: p };
  };

  const scheduler = new Scheduler({
    db,
    key,
    now: () => clock.now(),
    ask: (ladderId, size) => askLadder(ladderId, 'scheduler', size).answer,
    // Each queued or running round's matches not yet played; a round whose size the hub does not know yet (an admin's,
    // until its plan is made) as null: the scheduler counts it at its ladder's round size (R4.1-1).
    pending: () => [...progress.values()].filter((x) => x.status === 'queued' || x.status === 'running').map((x) => ({ ladderId: x.ladderId, left: x.total === 0 ? null : Math.max(0, x.total - x.done) + (x.replays ?? 0) })),
    busy: () => new Set([...progress.values()].filter((x) => x.status === 'queued' || x.status === 'running').map((x) => x.ladderId)),
    playedToday: () => played.today(),
    log,
  });
  const look = () => void scheduler.tick().catch((e: unknown) => log(`bot-ladder: the scheduler failed (${e instanceof Error ? e.message : String(e)})`));
  const first = opts.scheduleFirstMs ?? SCHEDULE_FIRST_MS;
  const every = opts.scheduleEveryMs ?? SCHEDULE_EVERY_MS;
  const firstTimer = first > 0 ? setTimeout(look, first) : null;
  const schedTimer = every > 0 ? setInterval(look, every) : null;
  firstTimer?.unref();
  schedTimer?.unref();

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

  return {
    handle,
    ready,
    health: () => health,
    askRound,
    askLadder,
    rounds: () => [...progress.values()],
    scheduler,
    queue,
    playedToday: () => played.today(),
    waiting: () => startedSignals.size,
    stop: () => {
      clearInterval(timer);
      if (firstTimer) clearTimeout(firstTimer);
      if (schedTimer) clearInterval(schedTimer);
    },
  };
}
