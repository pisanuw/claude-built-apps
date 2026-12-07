/**
 * The mount's routes, health and runner (AC-43, AC-44, AC-45, AC-47), with stub plays and a clock of its own; the
 * real thread's self-test is in runner.test.ts.
 */
import { createServer, IncomingMessage, type Server } from 'node:http';
import { connect, Socket, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AFTER_START_MS, type HeavyLockLike } from '../src/lock.ts';
import { APP_ORIGIN, corsFor, DEV_ORIGIN, readBody, startBotLadder, type BotLadder } from '../src/mount.ts';
import { MAX_QUEUED, RoundQueue } from '../src/queue.ts';
import type { RoundMatch, RoundOutcome } from '../src/round.ts';
import { scripted, ticks } from './stub.ts';

function lockFree(startedAt = 0): HeavyLockLike & { owners: string[] } {
  let owner: string | null = null;
  const owners: string[] = [];
  return {
    owners,
    startedAt,
    holder: () => owner,
    checkerBusyAt: () => null,
    acquire: async (o) => {
      if (owner) return { ok: false, reason: 'capture' };
      owner = o;
      owners.push(o);
      return { ok: true, release: () => (owner = null) };
    },
  };
}

function clock(start = AFTER_START_MS) {
  let t = start;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

const MATCH = (id: string, a = 'A', b = 'B'): RoundMatch => ({ id, entries: [a, b], match: { mapId: 'open-field', seed: 1, keepLogs: false, a: { name: a, source: '', house: null }, b: { name: b, source: '', house: null } } });

/** A response's header names (the DOM lib this package types against has no Headers.keys). */
function headerNames(h: Headers): string[] {
  const names: string[] = [];
  h.forEach((_v, k) => names.push(k));
  return names;
}

const mounts: BotLadder[] = [];
const servers: Server[] = [];
afterEach(() => {
  for (const m of mounts.splice(0)) m.stop();
  for (const s of servers.splice(0)) s.close();
});

async function serve(m: BotLadder): Promise<string> {
  const server = createServer((req, res) => void m.handle(req, res));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function start(env: Record<string, string> = {}, ok = true, extra: Partial<Parameters<typeof startBotLadder>[1]> = {}) {
  let runs = 0;
  const lines: string[] = [];
  const m = await startBotLadder(env, {
    heavy: lockFree(),
    clock: clock(),
    selfTest: async () => {
      runs++;
      return ok ? { ok: true, detail: 'one tick played' } : { ok: false, detail: 'tick memory' };
    },
    play: scripted([ticks(3, 1, 1)]),
    log: (l) => lines.push(l),
    ...extra,
  });
  mounts.push(m);
  await m.ready;
  return { m, runs: () => runs, lines };
}

describe('the mount', () => {
  it('TR3b-1 (D-99): an address that cannot be read (//, which names no host) is answered 404, and a route that throws is answered 500; neither rejects', async () => {
    const { m, lines } = await start();
    const base = await serve(m);
    const { request } = await import('node:http');
    const raw = (path: string) => new Promise<number>((resolve, reject) => {
      // Sent as written (fetch would normalize it), as curl --path-as-is sends it.
      const u = new URL(base);
      const r = request({ host: u.hostname, port: u.port, path, method: 'GET' }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      r.on('error', reject);
      r.end();
    });
    for (const path of ['//', '//[', '//x']) expect(await raw(path), path).toBe(404);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    // A route that throws (here the request's address cannot even be read): 500, logged, and the promise resolves.
    const req = { headers: {}, get url(): string { throw new Error('unreadable'); }, method: 'GET' } as unknown as Parameters<BotLadder['handle']>[0];
    const head: number[] = [];
    let body = '';
    const res = { headersSent: false, destroyed: false, writableEnded: false, writeHead: (st: number) => void head.push(st), end: (b: string) => void (body = b) } as unknown as Parameters<BotLadder['handle']>[1];
    await expect(m.handle(req, res)).resolves.toBeUndefined();
    expect(head).toEqual([500]);
    expect(JSON.parse(body)).toEqual({ error: 'Something went wrong on the hub.' });
    expect(lines.join('\n')).toMatch(/a request failed \(Error: unreadable\)/);
  });
  it('AC-43: health is the stored self-test, { ok: true, sandbox: true }; the route never runs one', async () => {
    const { m, runs } = await start();
    const base = await serve(m);
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${base}/api/health`);
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ ok: true, sandbox: true });
    }
    expect(runs()).toBe(1);
  });

  it('AC-43: a failed self-test says sandbox: false, and the runner takes no round', async () => {
    const { m, lines } = await start({}, false);
    const base = await serve(m);
    expect(await (await fetch(`${base}/api/health`)).json()).toMatchObject({ ok: true, sandbox: false });
    expect(m.askRound('ladder-1', [MATCH('m1')])).toBe('unavailable');
    expect(lines.join('\n')).toMatch(/self-test failed \(tick memory\)/);
  });

  it('R3b.F2-4 (D-143): the clock the self-test names is logged at its first pass and when it changes, not at every pass', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const clocks: ('cpu' | 'wall')[] = ['cpu', 'cpu', 'cpu', 'wall', 'wall'];
      let i = 0;
      const { lines } = await start({}, true, { selfTestEveryMs: 20, selfTest: async () => ({ ok: true, detail: 'one tick played', clock: clocks[Math.min(i++, clocks.length - 1)] }) });
      await vi.advanceTimersByTimeAsync(100);
      expect(i).toBeGreaterThanOrEqual(5);
      expect(lines.filter((l) => l.includes('the self-test passed'))).toEqual([
        "bot-ladder: the self-test passed; the time bound reads the thread's CPU time",
        'bot-ladder: the self-test passed; the time bound reads the wall clock',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('R3b.F3-3 (D-148): a pass after a failed self-test is logged, on the same clock too', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const outcomes = [true, false, true, true];
      let i = 0;
      const { lines } = await start({}, true, { selfTestEveryMs: 20, selfTest: async () => ({ ok: outcomes[Math.min(i++, outcomes.length - 1)], detail: 'one tick played', clock: 'cpu' as const }) });
      await vi.advanceTimersByTimeAsync(100);
      expect(i).toBeGreaterThanOrEqual(4);
      expect(lines.filter((l) => l.includes('the self-test'))).toEqual([
        "bot-ladder: the self-test passed; the time bound reads the thread's CPU time",
        'bot-ladder: the self-test failed (one tick played); the runner takes no round',
        "bot-ladder: the self-test passed; the time bound reads the thread's CPU time",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('AC-43: the self-test runs again at most every 10 minutes, and not while a round runs', async () => {
    // The mount's timer on vitest's clock, not the real one (R3b.1-6 (5)).
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const { m, runs } = await start({}, true, {
        selfTestEveryMs: 20,
        play: async (match) => {
          await gate;
          return scripted([ticks(1, 1, 1)])(match);
        },
      });
      expect(m.askRound('ladder-1', [MATCH('m1')])).toBe('started');
      const before = runs();
      await vi.advanceTimersByTimeAsync(100);
      expect(runs()).toBe(before);
      release();
      await m.queue.drained();
      await vi.advanceTimersByTimeAsync(20);
      expect(runs()).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('R3b.1-4 (1): a round asked for while a self-test runs waits for it before its first match', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const order: string[] = [];
      let release: (() => void) | null = null;
      let n = 0;
      const { m } = await start({}, true, {
        selfTestEveryMs: 20,
        selfTest: async () => {
          n++;
          if (n === 2) await new Promise<void>((r) => (release = r));
          order.push(`self-test ${n}`);
          return { ok: true, detail: 'one tick played' };
        },
        play: async (match) => {
          order.push('match');
          return scripted([ticks(1, 1, 1)])(match);
        },
      });
      await vi.advanceTimersByTimeAsync(20);
      expect(release).not.toBeNull();
      expect(m.askRound('ladder-1', [MATCH('m1')])).toBe('started');
      await Promise.resolve();
      expect(order).toEqual(['self-test 1']);
      release!();
      await m.queue.drained();
      expect(order).toEqual(['self-test 1', 'self-test 2', 'match']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('TR4-6 (4): a ladder\'s round asked for while a self-test runs, which then fails, ends as failed and leaves no signal waiting; one that runs leaves none either', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let release: (() => void) | null = null;
      let n = 0;
      const db = { isAdmin: async () => false, startRound: async () => ({ round_id: '00000000-0000-4000-b000-000000000001', entries: [] }), recordMatch: async () => 'stored', finishRound: async () => null, dueLadders: async () => [] };
      const { m } = await start({ RUNNER_KEY: 'k'.repeat(32) }, true, {
        db,
        selfTestEveryMs: 20,
        selfTest: async () => {
          n++;
          if (n !== 2) return { ok: true, detail: 'one tick played' };
          await new Promise<void>((r) => (release = r));
          return { ok: false, detail: 'tick memory' };
        },
      });
      // The nearest case: a round that runs (no entries, so no match) leaves no signal.
      expect(m.askLadder('00000000-0000-4000-a000-000000000001', 'admin').answer).toBe('started');
      await m.queue.drained();
      expect(m.waiting()).toBe(0);
      await vi.advanceTimersByTimeAsync(20);
      expect(release).not.toBeNull();
      const asked = m.askLadder('00000000-0000-4000-a000-000000000002', 'admin');
      expect(asked.answer).toBe('started');
      expect(m.waiting()).toBe(1);
      release!();
      await m.queue.drained();
      expect(m.rounds().find((r) => r.ladderId.endsWith('2'))).toMatchObject({ status: 'failed', note: 'the self-test failed; the round took no match' });
      expect(m.waiting()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('TR4-6 (2): readBody answers null at once for a request whose client has gone (its close has passed), and reads a live one', async () => {
    const gone = new IncomingMessage(new Socket());
    gone.destroy();
    expect(await readBody(gone)).toBeNull();
    // Another form: a real request whose client went away before the body was read.
    let seen: Promise<string | null> | null = null;
    let closed: () => void = () => {};
    const wasClosed = new Promise<void>((r) => (closed = r));
    const server = createServer((req) => {
      req.on('close', () => {
        seen = readBody(req);
        closed();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const sock = connect(port, '127.0.0.1', () => {
      sock.write('POST /api/round HTTP/1.1\r\nhost: h\r\ncontent-length: 40\r\n\r\n{"ladderId":');
      setTimeout(() => sock.destroy(), 20);
    });
    sock.on('error', () => {});
    await wasClosed;
    expect(await seen).toBeNull();
    // The nearest case: a live request's body is read.
    const live = createServer(async (req, res) => res.end(String(await readBody(req))));
    await new Promise<void>((r) => live.listen(0, '127.0.0.1', r));
    const got = await fetch(`http://127.0.0.1:${(live.address() as AddressInfo).port}/`, { method: 'POST', body: '{"ladderId":"x"}' });
    expect(await got.text()).toBe('{"ladderId":"x"}');
    server.close();
    live.close();
  });

  it('R3b.1-4 (2): rounds asked for while a self-test runs, which then fails, take no match and end as stopped', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let release: (() => void) | null = null;
      let n = 0;
      let played = 0;
      const { m, lines } = await start({}, true, {
        selfTestEveryMs: 20,
        selfTest: async () => {
          n++;
          if (n === 1) return { ok: true, detail: 'one tick played' };
          await new Promise<void>((r) => (release = r));
          return { ok: false, detail: 'tick memory' };
        },
        play: async (match) => {
          played++;
          return scripted([ticks(1, 1, 1)])(match);
        },
      });
      await vi.advanceTimersByTimeAsync(20);
      expect(release).not.toBeNull();
      const outs: (RoundOutcome | null)[] = [null, null];
      expect(m.askRound('ladder-1', [MATCH('m1')], (o) => (outs[0] = o))).toBe('started');
      expect(m.askRound('ladder-2', [MATCH('m2')], (o) => (outs[1] = o))).toBe('queued');
      release!();
      await m.queue.drained();
      expect(played).toBe(0);
      expect(outs).toEqual([{ ends: [], rejected: new Map(), stopped: true }, { ends: [], rejected: new Map(), stopped: true }]);
      expect(lines.join('\n')).toMatch(/round of ladder-2 not run: the self-test failed/);
      expect(m.askRound('ladder-3', [MATCH('m3')])).toBe('unavailable');
    } finally {
      vi.useRealTimers();
    }
  });

  it('AC-46: after a void and a rejection the mount answers the next request normally (R3b.1-6 (1))', async () => {
    const noBound = { ...(await import('../src/limits.ts')).TIME_RULES, tickBoundMs: Infinity, loadBoundMs: Infinity };
    const hang = [[0, 'load', 5], [1, 'load', 5], [0, 'tick', 60_000]] as const;
    const { m } = await start({}, true, { play: scripted([hang as never, hang as never, ticks(3, 1, 1)], noBound) });
    const base = await serve(m);
    let first: RoundOutcome | null = null;
    m.askRound('ladder-1', [MATCH('m1')], (o) => (first = o));
    await m.queue.drained();
    expect(first!.ends.map((e) => e.kind)).toEqual(['void']);
    expect([...first!.rejected.keys()]).toEqual(['A']);
    const h = await fetch(`${base}/api/health`, { headers: { origin: APP_ORIGIN } });
    expect(h.status).toBe(200);
    expect(await h.json()).toMatchObject({ ok: true, sandbox: true });
    let next: RoundOutcome | null = null;
    expect(m.askRound('ladder-1', [MATCH('m2', 'B', 'C')], (o) => (next = o))).toBe('started');
    await m.queue.drained();
    expect(next!.ends.map((e) => e.kind)).toEqual(['result']);
  });

  it('AC-44: the routes are GET /api/health and, from M4, the admin\'s round routes of AC-53 (and their preflights); every other path is 404', async () => {
    const { m } = await start();
    const base = await serve(m);
    for (const [method, p] of [['POST', '/api/health'], ['POST', '/api/run'], ['POST', '/api/match'], ['GET', '/'], ['PUT', '/api/match'], ['POST', '/api/round/1/run'], ['GET', '/api/rounds']]) {
      expect((await fetch(`${base}${p}`, { method })).status, `${method} ${p}`).toBe(404);
    }
    // The round routes exist and are the admin's (here with no database settings, 503 before anything else; the
    // admin check and the rest are routes.test.ts). No route takes a source: a round plays the database's entries.
    for (const [method, p] of [['POST', '/api/round'], ['GET', '/api/round/1'], ['GET', '/api/runner-key-hash']]) {
      expect((await fetch(`${base}${p}`, { method })).status, `${method} ${p}`).toBe(503);
    }
    expect((await fetch(`${base}/api/health`, { method: 'OPTIONS', headers: { origin: APP_ORIGIN } })).status).toBe(204);
    expect((await fetch(`${base}/api/health`, { method: 'HEAD' })).status).toBe(200);
  });

  it('AC-47: CORS for the app\'s origin only; the dev origin only when BOT_LADDER_DEV_ORIGIN is set', async () => {
    const plain = await serve((await start()).m);
    const dev = await serve((await start({ DEV_ORIGIN: '1' })).m);
    const allow = async (base: string, origin: string) => (await fetch(`${base}/api/health`, { headers: { origin } })).headers.get('access-control-allow-origin');
    expect(await allow(plain, APP_ORIGIN)).toBe(APP_ORIGIN);
    expect(await allow(plain, DEV_ORIGIN)).toBeNull();
    expect(await allow(plain, 'https://evil.example')).toBeNull();
    expect(await allow(dev, DEV_ORIGIN)).toBe(DEV_ORIGIN);
    expect(await allow(dev, 'http://localhost:5173')).toBeNull();
    expect(corsFor(undefined, true)).toEqual({ vary: 'Origin' });
  });

  it('AC-47 (R3b.1-8): a preflight from any other origin gets no CORS header at all; the app\'s gets the preflight\'s', async () => {
    const plain = await serve((await start()).m);
    const preflight = async (origin?: string) => {
      const r = await fetch(`${plain}/api/health`, { method: 'OPTIONS', headers: origin ? { origin, 'access-control-request-method': 'GET' } : {} });
      return [...headerNames(r.headers)].filter((k) => k.startsWith('access-control-'));
    };
    for (const origin of ['https://evil.example', DEV_ORIGIN, 'null', undefined]) expect(await preflight(origin), String(origin)).toEqual([]);
    // Another form of the same request: a plain GET from another origin.
    const get = await fetch(`${plain}/api/health`, { headers: { origin: 'https://evil.example' } });
    expect([...headerNames(get.headers)].filter((k) => k.startsWith('access-control-'))).toEqual([]);
    expect((await preflight(APP_ORIGIN)).sort()).toEqual(['access-control-allow-methods', 'access-control-allow-origin', 'access-control-max-age']);
  });

  it('AC-45 and AC-87: a round runs its matches one at a time under the hub\'s lock, and reports them', async () => {
    const heavy = lockFree();
    const { m } = await start({}, true, { heavy, play: scripted([ticks(3, 1, 1)]) });
    let out: RoundOutcome | null = null;
    expect(m.askRound('ladder-1', [MATCH('m1'), MATCH('m2')], (o) => (out = o))).toBe('started');
    await m.queue.drained();
    expect(out!.ends.map((e) => e.kind)).toEqual(['result', 'result']);
    expect(heavy.owners).toEqual(['bot-ladder', 'bot-ladder']);
    expect(heavy.holder()).toBeNull();
  });

  it('AC-87: a round whose lock is never free for 8 minutes stops, and says so', async () => {
    const heavy = lockFree();
    await heavy.acquire('capture');
    const { m, lines } = await start({}, true, { heavy });
    let out: RoundOutcome | null = null;
    m.askRound('ladder-1', [MATCH('m1')], (o) => (out = o));
    await m.queue.drained();
    expect(out!.stopped).toBe(true);
    expect(out!.ends).toEqual([]);
    expect(lines.join('\n')).toMatch(/round of ladder-1 stopped/);
  });
});

describe('AC-45: the round queue', () => {
  it('a round asked for while another runs waits; at most 5 ladders, each once; a sixth is refused', async () => {
    const q = new RoundQueue();
    const order: string[] = [];
    let open!: () => void;
    const first = new Promise<void>((r) => (open = r));
    expect(q.ask('L0', async () => { order.push('L0 start'); await first; order.push('L0 end'); })).toBe('started');
    for (let i = 1; i <= MAX_QUEUED; i++) expect(q.ask(`L${i}`, async () => void order.push(`L${i}`))).toBe('queued');
    expect(q.ask('L3', async () => {})).toBe('already');
    expect(q.ask('L0', async () => {})).toBe('already');
    expect(q.ask('L6', async () => {})).toBe('full');
    expect(q.state()).toEqual({ running: 'L0', waiting: ['L1', 'L2', 'L3', 'L4', 'L5'] });
    open();
    await q.drained();
    expect(order).toEqual(['L0 start', 'L0 end', 'L1', 'L2', 'L3', 'L4', 'L5']);
    expect(q.state()).toEqual({ running: null, waiting: [] });
  });

  it('a round that throws is logged and the next one starts', async () => {
    const errors: unknown[] = [];
    const q = new RoundQueue((e) => errors.push(e));
    let ran = false;
    q.ask('L0', async () => {
      throw new Error('boom');
    });
    q.ask('L1', async () => void (ran = true));
    await q.drained();
    expect(ran).toBe(true);
    expect(String(errors[0])).toMatch(/boom/);
  });

  it('a rejected entry plays no more of its voided matches in the round', async () => {
    const { runRound } = await import('../src/round.ts');
    // m1 is void twice with A over (i); m2 (A against C) is void once and A is rejected before its replay.
    const noBound = { ...(await import('../src/limits.ts')).TIME_RULES, tickBoundMs: Infinity, loadBoundMs: Infinity };
    const hang = [[0, 'load', 5], [1, 'load', 5], [0, 'tick', 60_000]] as const;
    const play = scripted([hang as never, hang as never, hang as never], noBound);
    const out = await runRound([MATCH('m1'), MATCH('m2', 'A', 'C')], { play });
    expect(play.count()).toBe(3);
    expect([...out.rejected.keys()]).toEqual(['A']);
    expect(out.ends.map((e) => [e.id, e.kind])).toEqual([['m1', 'void'], ['m2', 'void']]);
  });
});
