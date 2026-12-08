/**
 * Bot Ladder's mount in the hub (AC-43, AC-44, AC-47, AC-48) and its use of the lock for heavy jobs (AC-87). The
 * lock tests run on a clock of their own: the runner's waits (2 minutes after a start, 6 seconds after a match, 65
 * seconds after a busy answer to Tagging Doctor) are read from it, never slept for real.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Service } from 'mult-streak';
import { createHub, HeavyJobs, jobsPath } from '../src/hub.js';
import { BOT_LADDER_ORIGIN, botLadderEnv, loadBotLadder, type BotLadderMount } from '../src/bot-ladder.js';
import type { CheckerMount } from '../src/checker.js';
import type { CaptureMount } from '../src/capture.js';
import { AFTER_BUSY_MS, AFTER_MATCH_MS, AFTER_START_MS, GIVE_UP_MS, MatchLock } from '../../bot-ladder-worker/src/lock.ts';

function fakeMultStreak(): Service {
  const app = express();
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  return { app, config: {} as Service['config'], emailer: { enabled: false } as Service['emailer'], startSweep: vi.fn() };
}

/** A checker that takes every POST at once and records it. */
function fakeChecker() {
  const reached: number[] = [];
  let now = () => 0;
  const handle = vi.fn(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.url === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', queue: { running: 0, waiting: 0, uploading: 0 } }));
      return;
    }
    reached.push(now());
    res.writeHead(202, { 'content-type': 'application/json' });
    res.end('{"id":"job"}');
  });
  return { checker: { handle } as CheckerMount, reached, setNow: (f: () => number) => (now = f) };
}

/** A clock that moves only when someone sleeps on it. */
function virtualClock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
}

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function listen(app: express.Express): Promise<string> {
  const server = createServer(app);
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('Bot Ladder\'s mount in the hub', () => {
  it('AC-43: without the mount the stand-in answers health 200 with sandbox: false, and the other mounts still answer 200', async () => {
    const base = await listen(createHub({ multStreak: fakeMultStreak() }).app);
    const h = await fetch(`${base}/bot-ladder/api/health`);
    expect(h.status).toBe(200);
    expect(await h.json()).toEqual({ ok: true, sandbox: false, checkedAt: null });
    expect((await fetch(`${base}/mult-streak/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/tagging-doctor/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/heard-as-check/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('AC-44 and AC-47: the stand-in has no other route, and CORS only for the app\'s origin', async () => {
    const base = await listen(createHub({ multStreak: fakeMultStreak() }).app);
    for (const [method, p] of [['POST', '/bot-ladder/api/run'], ['GET', '/bot-ladder/api/round'], ['POST', '/bot-ladder/api/health']]) {
      expect((await fetch(`${base}${p}`, { method })).status, `${method} ${p}`).toBe(404);
    }
    const ok = await fetch(`${base}/bot-ladder/api/health`, { headers: { origin: BOT_LADDER_ORIGIN } });
    expect(ok.headers.get('access-control-allow-origin')).toBe(BOT_LADDER_ORIGIN);
    const other = await fetch(`${base}/bot-ladder/api/health`, { headers: { origin: 'https://evil.example' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    // A preflight from another origin gets no CORS header at all (Bot Ladder AC-47, R3b.1-8).
    const pre = await fetch(`${base}/bot-ladder/api/health`, { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
    expect([...pre.headers.keys()].filter((k) => k.startsWith('access-control-'))).toEqual([]);
    expect([...other.headers.keys()].filter((k) => k.startsWith('access-control-'))).toEqual([]);
  });

  it('the mount, when it runs, takes every request under /bot-ladder with the prefix taken off', async () => {
    const seen: string[] = [];
    const botLadder: BotLadderMount = {
      handle: async (req, res) => {
        seen.push(`${req.method} ${req.url}`);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true,"sandbox":true}');
      },
    };
    const base = await listen(createHub({ multStreak: fakeMultStreak(), botLadder }).app);
    expect(await (await fetch(`${base}/bot-ladder/api/health`)).json()).toEqual({ ok: true, sandbox: true });
    expect(seen).toEqual(['GET /api/health']);
  });

  it('R4.1-2: a mount whose handler rejects is answered 500 and the hub goes on serving every app; one that rejects after answering is left as it is', async () => {
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a));
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => void unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      const botLadder: BotLadderMount = {
        handle: async (req, res) => {
          await Promise.resolve();
          if (req.url === '/after') {
            res.writeHead(202, { 'content-type': 'application/json' });
            res.end('{}');
          }
          throw new URIError('URI malformed');
        },
      };
      const base = await listen(createHub({ multStreak: fakeMultStreak(), botLadder }).app);
      const r = await fetch(`${base}/bot-ladder/api/round/%E0`);
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: 'Something went wrong on the hub.' });
      expect((await fetch(`${base}/bot-ladder/after`)).status).toBe(202);
      expect((await fetch(`${base}/mult-streak/api/health`)).status).toBe(200);
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
      expect(unhandled).toEqual([]);
      expect(errors.length).toBe(2);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      spy.mockRestore();
    }
  });

  it('TR3b-1: GET /bot-ladder/// (an address that names no host) to a mount that rejects on it, as bc26a5a\'s did, is answered 500 and the hub still answers /mult-streak/; the stand-in answers it 404', async () => {
    // bc26a5a's handler: the address parsed outside any try, in an async function (bot-ladder-worker's own test sends
    // the same request to the real mount, which now answers 404).
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const old: BotLadderMount = { handle: async (req, res) => { new URL(req.url ?? '/', 'http://hub'); res.writeHead(200); res.end('{}'); } };
    const sendRaw = (base: string, path: string) => new Promise<number>((resolve, reject) => {
      // fetch would normalize the path; the request is sent as written, as curl --path-as-is does.
      const u = new URL(base);
      import('node:http').then(({ request }) => {
        const r = request({ host: u.hostname, port: u.port, path, method: 'GET' }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
        r.on('error', reject);
        r.end();
      }, reject);
    });
    for (const [botLadder, want] of [[old, 500], [undefined, 404]] as const) {
      const base = await listen(createHub({ multStreak: fakeMultStreak(), botLadder }).app);
      for (const path of ['/bot-ladder///', '/bot-ladder///[']) expect(await sendRaw(base, path), path).toBe(want);
      expect((await fetch(`${base}/mult-streak/api/health`)).status).toBe(200);
      expect((await fetch(`${base}/bot-ladder/api/health`)).status).toBe(200);
    }
    err.mockRestore();
  });
  it('TR3b-1: a mount whose handler rejects is answered 500 and logged, and the hub goes on', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const botLadder: BotLadderMount = { handle: async () => { throw new Error('boom from what a visitor sent'); } };
    const base = await listen(createHub({ multStreak: fakeMultStreak(), botLadder }).app);
    // D-136: the hub's guard answers with the mount's own 500 and its CORS for the app's origin.
    const r = await fetch(`${base}/bot-ladder/api/health`, { headers: { origin: 'https://bot-ladder.hintwise.org' } });
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: 'Something went wrong on the hub.' });
    expect(r.headers.get('access-control-allow-origin')).toBe('https://bot-ladder.hintwise.org');
    // Another origin gets no CORS header.
    expect((await fetch(`${base}/bot-ladder/api/health`, { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin')).toBeNull();
    expect((await fetch(`${base}/mult-streak/api/health`)).status).toBe(200);
    // One line with the error's kind only: never its message, which can carry what a visitor sent.
    expect(err.mock.calls[0][0]).toMatch(/^bot-ladder: a request failed \(Error( at [^)]*)?\); the hub answered 500$/);
    expect(err.mock.calls.flat().join('\n')).not.toContain('visitor sent');
    err.mockRestore();
  });

  it('loadBotLadder: no BOT_LADDER_MOUNT, a module that fails or has no startBotLadder: the stand-in, with one line', async () => {
    const heavy = new HeavyJobs();
    const warn = vi.fn();
    expect(await loadBotLadder({}, heavy, async () => ({}), warn)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(await loadBotLadder({ BOT_LADDER_MOUNT: '/x/mount.ts' }, heavy, async () => ({}), warn)).toBeNull();
    expect(warn.mock.calls[0][0]).toMatch(/^bot-ladder: the mount did not start \(Error: the module has no startBotLadder\)/);
    expect(await loadBotLadder({ BOT_LADDER_MOUNT: '/x/mount.ts' }, heavy, async () => Promise.reject(new Error('no file')), warn)).toBeNull();
    expect(warn.mock.calls[1][0]).toMatch(/no file/);
  });

  it('loadBotLadder starts the mount with its own settings only, the prefix and the hub\'s lock', async () => {
    const heavy = new HeavyJobs();
    const startBotLadder = vi.fn(async () => ({ handle: async () => {} }));
    const mount = await loadBotLadder({ BOT_LADDER_MOUNT: '/x/mount.ts', BOT_LADDER_DEV_ORIGIN: '1', COOKIE_SECRET: 's', BOT_LADDER_: 'x' }, heavy, async () => ({ startBotLadder }));
    expect(mount).not.toBeNull();
    expect(startBotLadder).toHaveBeenCalledWith({ MOUNT: '/x/mount.ts', DEV_ORIGIN: '1' }, { basePath: '/bot-ladder', heavy });
    expect(botLadderEnv({ BOT_LADDER_X: 'y', OTHER: 'z' })).toEqual({ X: 'y' });
  });
});

describe('AC-87: a round takes the heavy-job lock for one match at a time, with room for the other mounts', () => {
  it('a Tagging Doctor POST answered busy during a match, sent again after its Retry-After, reaches the checker before the next match starts', async () => {
    const clock = virtualClock();
    const { checker, reached, setNow } = fakeChecker();
    setNow(clock.now);
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    const base = await listen(createHub({ multStreak: fakeMultStreak(), checker, heavy }).app);
    const lock = new MatchLock(heavy, clock);
    clock.advance(AFTER_START_MS);
    expect(await lock.take()).toBe(true);
    expect(heavy.holder()).toBe('bot-ladder');
    // During the match: the hub answers busy, as it does for a capture, and records when.
    const busy = await fetch(`${base}/tagging-doctor/api/jobs`, { method: 'POST', body: 'zip' });
    expect(busy.status).toBe(503);
    expect(busy.headers.get('retry-after')).toBe('60');
    const busyAt = heavy.checkerBusyAt();
    expect(busyAt).toBe(clock.now());
    clock.advance(3_000);
    lock.free();
    // The client's retry after its Retry-After: the lock is free, so it reaches the checker.
    clock.advance(60_000 - 3_000);
    expect((await fetch(`${base}/tagging-doctor/api/jobs`, { method: 'POST', body: 'zip' })).status).toBe(202);
    expect(reached).toEqual([busyAt! + 60_000]);
    // The next match waits until 65 seconds after the busy answer.
    expect(await lock.take()).toBe(true);
    expect(clock.now()).toBeGreaterThanOrEqual(busyAt! + AFTER_BUSY_MS);
    expect(reached[0]).toBeLessThan(clock.now());
    lock.free();
  });

  it('CR-23 (S3-3): a Heard-As Check capture answered busy during a match, sent again after its Retry-After, gets the lock before the next match starts', async () => {
    const clock = virtualClock();
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    // The capture as heard-as-check-worker answers: busy (503, Retry-After 60) while anything holds the lock, else it
    // takes the lock for its job.
    const got: number[] = [];
    const capture: CaptureMount = {
      handle: async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method === 'POST' && heavy.holder() === null) {
          const a = await heavy.acquire('capture');
          if (a.ok) {
            got.push(clock.now());
            a.release();
            res.writeHead(202, { 'content-type': 'application/json' });
            return void res.end('{}');
          }
        }
        if (req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'application/json' });
          return void res.end(JSON.stringify({ busy: heavy.holder() !== null }));
        }
        res.writeHead(503, { 'retry-after': '60', connection: 'close' });
        res.end('{"error":"The checker is busy, try again in a minute.","reason":"busy"}');
      },
    };
    const base = await listen(createHub({ multStreak: fakeMultStreak(), capture, heavy }).app);
    const lock = new MatchLock(heavy, clock);
    clock.advance(AFTER_START_MS);
    expect(await lock.take()).toBe(true);
    // The nearest case: the capture's health (a GET) during the match reads the lock and makes no round rest.
    expect((await fetch(`${base}/heard-as-check/api/health`)).status).toBe(200);
    expect(heavy.checkerBusyAt()).toBeNull();
    // A capture, and a CI check (another POST path), during the match: busy, recorded when.
    for (const path of ['/heard-as-check/api/jobs', '/heard-as-check/api/ci/check']) {
      const busy = await fetch(`${base}${path}`, { method: 'POST', body: 'pdf' });
      expect(busy.status, path).toBe(503);
      expect(busy.headers.get('retry-after')).toBe('60');
    }
    await vi.waitFor(() => expect(heavy.checkerBusyAt()).toBe(clock.now()));
    const busyAt = heavy.checkerBusyAt()!;
    clock.advance(3_000);
    lock.free();
    // Its retry 60 s later finds the lock free and takes it.
    clock.advance(60_000 - 3_000);
    expect((await fetch(`${base}/heard-as-check/api/jobs`, { method: 'POST', body: 'pdf' })).status).toBe(202);
    expect(got).toEqual([busyAt + 60_000]);
    // The next match starts 65 s after the busy answer, after the capture.
    expect(await lock.take()).toBe(true);
    expect(clock.now()).toBeGreaterThanOrEqual(busyAt + AFTER_BUSY_MS);
    lock.free();
  });

  it('CR-23, the nearest case: a capture\'s 503 when no match holds the lock (its own queue, or the self-test\'s) makes no round rest', async () => {
    const clock = virtualClock();
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    const capture: CaptureMount = {
      handle: async (_req: IncomingMessage, res: ServerResponse) => {
        res.writeHead(503, { 'retry-after': '60', connection: 'close' });
        res.end('{}');
      },
    };
    const base = await listen(createHub({ multStreak: fakeMultStreak(), capture, heavy }).app);
    expect((await fetch(`${base}/heard-as-check/api/jobs`, { method: 'POST', body: 'pdf' })).status).toBe(503);
    const a = await heavy.acquire('capture');
    expect((await fetch(`${base}/heard-as-check/api/jobs`, { method: 'POST', body: 'pdf' })).status).toBe(503);
    if (a.ok) a.release();
    expect(heavy.checkerBusyAt()).toBeNull();
  });

  it('the checker\'s own busy answer (its queue full: 429, Retry-After 60, as tagging-doctor-worker answers it) counts the same (TR3b-3)', async () => {
    const clock = virtualClock();
    const checker = {
      handle: async (_req: IncomingMessage, res: ServerResponse) => {
        res.writeHead(429, { 'retry-after': '60', connection: 'close' });
        res.end('{"error":"The checker is busy.","reason":"busy"}');
      },
    } as CheckerMount;
    // Its queue full: a job running and the waiting places taken (R3b.F2-2: the 429 counts only with the queue busy).
    const heavy = new HeavyJobs(async () => ({ running: 1, waiting: 3, uploading: 0 }), clock.now);
    const base = await listen(createHub({ multStreak: fakeMultStreak(), checker, heavy }).app);
    expect((await fetch(`${base}/tagging-doctor/api/jobs?mainFile=main.tex`, { method: 'POST', body: 'zip' })).status).toBe(429);
    await vi.waitFor(() => expect(heavy.checkerBusyAt()).toBe(clock.now()));
    const lock = new MatchLock(heavy, clock);
    expect(lock.notBefore()).toBe(Math.max(heavy.startedAt + AFTER_START_MS, clock.now() + AFTER_BUSY_MS));
  });

  it('R3b.F2-2 (D-141): the checker\'s 429 for a person\'s own hourly limit, with its queue idle, sets no rest: one such request a minute for 9 minutes, and the runner still gets the lock', async () => {
    const clock = virtualClock();
    const checker = {
      handle: async (_req: IncomingMessage, res: ServerResponse) => {
        // tagging-doctor-worker's answer for reason "hourly-limit" (src/server.ts, jobs.ts): 429 and a long Retry-After.
        res.writeHead(429, { 'retry-after': '1740', connection: 'close' });
        res.end('{"error":"You have used this hour\'s checks.","reason":"hourly-limit"}');
      },
    } as CheckerMount;
    const counts = vi.fn(async () => ({ running: 0, waiting: 0, uploading: 0 }));
    const heavy = new HeavyJobs(counts, clock.now);
    const base = await listen(createHub({ multStreak: fakeMultStreak(), checker, heavy }).app);
    clock.advance(AFTER_START_MS);
    for (let i = 0; i < 9; i++) {
      expect((await fetch(`${base}/tagging-doctor/api/jobs?mainFile=main.tex`, { method: 'POST', body: 'zip' })).status).toBe(429);
      clock.advance(60_000);
    }
    await vi.waitFor(() => expect(counts.mock.calls.length).toBeGreaterThanOrEqual(9));
    expect(heavy.checkerBusyAt()).toBeNull();
    const lock = new MatchLock(heavy, clock);
    expect(await lock.take()).toBe(true);
    lock.free();
    // The same 429 while the checker holds a job: a rest (its queue is busy).
    counts.mockResolvedValue({ running: 1, waiting: 0, uploading: 0 });
    expect((await fetch(`${base}/tagging-doctor/api/jobs`, { method: 'POST', body: 'zip' })).status).toBe(429);
    await vi.waitFor(() => expect(heavy.checkerBusyAt()).toBe(clock.now()));
    // And a parsed path the checker routes as a job request counts the same (R3b.F2-4).
    expect(jobsPath('/api/./jobs?x=1')).toBe(true);
    expect(jobsPath('/api/jobsx')).toBe(false);
    expect(jobsPath('//')).toBe(false);
  });

  it('TR3b-3: the nearest cases: a 503 from the checker (its sign-in check unavailable) and a POST to another path, during a match or not, make no round rest', async () => {
    const clock = virtualClock();
    const checker = {
      handle: async (_req: IncomingMessage, res: ServerResponse) => {
        res.writeHead(503, {});
        res.end('{}');
      },
    } as CheckerMount;
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    const base = await listen(createHub({ multStreak: fakeMultStreak(), checker, heavy }).app);
    expect((await fetch(`${base}/tagging-doctor/api/jobs`, { method: 'POST', body: 'zip' })).status).toBe(503);
    expect((await fetch(`${base}/tagging-doctor/api/anything`, { method: 'POST', body: 'x' })).status).toBe(503);
    const lock = new MatchLock(heavy, clock);
    clock.advance(AFTER_START_MS);
    expect(await lock.take()).toBe(true);
    // During a match: the hub answers busy itself; only a job request is counted.
    expect((await fetch(`${base}/tagging-doctor/anything`, { method: 'POST', body: 'x' })).status).toBe(503);
    expect(heavy.checkerBusyAt()).toBeNull();
    expect((await fetch(`${base}/tagging-doctor/api/jobs?mainFile=main.tex`, { method: 'POST', body: 'zip' })).status).toBe(503);
    expect(heavy.checkerBusyAt()).toBe(clock.now());
    lock.free();
  });

  it('a capture asked for again within 6 seconds of a match\'s end gets the lock; the next match waits the 6 seconds', async () => {
    const clock = virtualClock();
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    clock.advance(AFTER_START_MS);
    const lock = new MatchLock(heavy, clock);
    expect(await lock.take()).toBe(true);
    // A capture during the match is refused (Heard-As Check retries after 5 seconds).
    expect((await heavy.acquire('capture')).ok).toBe(false);
    lock.free();
    const end = clock.now();
    clock.advance(5_000);
    const capture = await heavy.acquire('capture');
    expect(capture.ok).toBe(true);
    if (capture.ok) capture.release();
    expect(await lock.take()).toBe(true);
    expect(clock.now()).toBeGreaterThanOrEqual(end + AFTER_MATCH_MS);
    lock.free();
  });

  it('after a hub start no match starts for 2 minutes, so the capture\'s self-test gets the lock while a round is due', async () => {
    const clock = virtualClock();
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    const lock = new MatchLock(heavy, clock);
    expect(lock.notBefore()).toBe(heavy.startedAt + AFTER_START_MS);
    clock.advance(1_000);
    const selfTest = await heavy.acquire('self-test');
    expect(selfTest.ok).toBe(true);
    if (selfTest.ok) selfTest.release();
    expect(await lock.take()).toBe(true);
    expect(clock.now()).toBeGreaterThanOrEqual(heavy.startedAt + AFTER_START_MS);
    lock.free();
  });

  it('when the lock cannot be had for 8 minutes, the round\'s next match is not started', async () => {
    const clock = virtualClock();
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    clock.advance(AFTER_START_MS);
    const held = await heavy.acquire('capture');
    expect(held.ok).toBe(true);
    const lock = new MatchLock(heavy, clock);
    const t0 = clock.now();
    expect(await lock.take()).toBe(false);
    expect(clock.now() - t0).toBe(GIVE_UP_MS);
    expect(heavy.holder()).toBe('capture');
  });

  it('R4.2-2: after a match (its 6 s rest pending), a free lock is taken however old the heartbeat; a held one is given up 8 minutes after the heartbeat, or once the rest is over', async () => {
    const clock = virtualClock();
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    clock.advance(AFTER_START_MS);
    const lock = new MatchLock(heavy, clock);
    // The real sequence: a match, free(), then the next take with a heartbeat 8.5 minutes old.
    expect(await lock.take()).toBe(true);
    lock.free();
    const t0 = clock.now();
    expect(await lock.take(t0 - 8.5 * 60_000)).toBe(true);
    expect(clock.now() - t0).toBe(AFTER_MATCH_MS);
    lock.free();
    // The nearest case the old code got right: a heartbeat 7.9 minutes old, the lock taken after the rest.
    const t1 = clock.now();
    expect(await lock.take(t1 - 7.9 * 60_000)).toBe(true);
    expect(clock.now() - t1).toBe(AFTER_MATCH_MS);
    lock.free();
    // Another form: the lock held by a capture. With an old heartbeat it is asked for once the rest is over, and given up then.
    const held = await heavy.acquire('capture');
    if (!held.ok) throw new Error('not held');
    const t2 = clock.now();
    expect(await lock.take(t2 - 9 * 60_000)).toBe(false);
    expect(clock.now() - t2).toBe(AFTER_MATCH_MS);
    // With a fresh heartbeat it is given up 8 minutes after the heartbeat.
    lock.free();
    const t3 = clock.now();
    expect(await lock.take(t3 - 60_000)).toBe(false);
    expect(clock.now() - t3).toBe(GIVE_UP_MS - 60_000);
    expect(heavy.holder()).toBe('capture');
    held.release();
  });

  it('R4.1-7: the 8 minutes count from the round\'s last heartbeat when given (S3-7), from the wait\'s start when not; a free lock is taken however old the heartbeat', async () => {
    const clock = virtualClock();
    const heavy = new HeavyJobs(async () => ({ running: 0, waiting: 0, uploading: 0 }), clock.now);
    clock.advance(AFTER_START_MS);
    const held = await heavy.acquire('capture');
    if (!held.ok) throw new Error('not held');
    const lock = new MatchLock(heavy, clock);
    // The heartbeat was 3 minutes ago (a void match and a wait since): the round gives up 5 minutes from now.
    const beat = clock.now() - 3 * 60_000;
    const t0 = clock.now();
    expect(await lock.take(beat)).toBe(false);
    expect(clock.now() - t0).toBe(GIVE_UP_MS - 3 * 60_000);
    expect(clock.now() - beat).toBe(GIVE_UP_MS);
    // The nearest case the old code got right: no heartbeat given, the full 8 minutes from now.
    const t1 = clock.now();
    expect(await lock.take()).toBe(false);
    expect(clock.now() - t1).toBe(GIVE_UP_MS);
    // A heartbeat more than 8 minutes old: the lock, once free, is still taken at once.
    held.release();
    expect(await lock.take(clock.now() - 9 * 60_000)).toBe(true);
    expect(heavy.holder()).toBe('bot-ladder');
    lock.free();
  });
});
