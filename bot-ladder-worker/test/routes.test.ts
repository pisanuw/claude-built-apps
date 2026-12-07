/**
 * The mount's round routes and its scheduler (AC-53, AC-57, AC-86, AC-101), on a stub database and stub plays: the
 * admin check through is_admin() with the caller's token, 202 with the round id, the progress route, the runner
 * key's hash, 409 only for a live round, the queue's 503 with Retry-After for a sixth ladder, and the admin's request
 * and the scheduler sharing one queue. The real schema's side is ladder.test.ts.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256 } from '../../bot-ladder/src/core/index.ts';
import { AFTER_START_MS, type HeavyLockLike } from '../src/lock.ts';
import { APP_ORIGIN, MAX_BODY_BYTES, readBody, startBotLadder, type BotLadder } from '../src/mount.ts';
import { MAX_QUEUED, RETRY_AFTER_S } from '../src/queue.ts';
import { DbError, type Db } from '../src/db.ts';
import type { DueRow } from '../src/plan.ts';
import type { Player } from '../src/runner.ts';
import { fakePlayer } from './ladder-fakes.ts';

const KEY = 'runner-key-for-tests-0123456789';
const ADMIN = 'admin.token.x';
const anchor = (k: string, i: number) => ({ entry_id: `00000000-0000-4000-8000-00000000000${i}`, version_id: `00000000-0000-4000-c000-00000000000${i}`, rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 0, house_key: k, source: null });
const ENTRIES = [anchor('rusher', 1), anchor('turtler', 2), anchor('scout', 3), { ...anchor('x', 4), house_key: null, source: 'function onTick() {} // strength 5' }];

interface StubDb extends Db {
  calls: string[];
  due: DueRow[];
  live: Set<string>;
  failDue: boolean;
  /** The entries a ladder's round starts with (ENTRIES when not set). */
  entriesOf: Map<string, unknown[]>;
}

/** The three anchors and `n` people's entries (a ladder of n non-house entries). */
const entriesOf = (n: number) => [...ENTRIES.slice(0, 3), ...Array.from({ length: n }, (_, i) => ({ ...anchor('x', 0), entry_id: `00000000-0000-4000-8000-1000000000${String(i).padStart(2, '0')}`, version_id: `00000000-0000-4000-c000-1000000000${String(i).padStart(2, '0')}`, house_key: null, source: `function onTick() {} // strength ${i % 5}` }))];

function stubDb(): StubDb {
  const calls: string[] = [];
  const d: StubDb = {
    calls,
    due: [],
    live: new Set(),
    failDue: false,
    entriesOf: new Map(),
    isAdmin: async (token) => {
      calls.push(`is_admin ${token}`);
      if (token === 'broken.token') throw new DbError('is_admin: no answer', 0, null);
      return token === ADMIN;
    },
    startRound: async (key, ladderId, total) => {
      calls.push(`start ${ladderId} ${total}`);
      if (key !== KEY) throw new DbError('wrong key', 400, '42501');
      if (d.live.has(ladderId)) throw new DbError('A round is running for this ladder', 400, '55006');
      return { round_id: randomUUID(), entries: d.entriesOf.get(ladderId) ?? ENTRIES };
    },
    recordMatch: async () => 'stored',
    finishRound: async (_k, round) => {
      calls.push(`finish ${round}`);
      return {};
    },
    dueLadders: async () => {
      calls.push('due');
      if (d.failDue) throw new DbError('due_ladders_with_key: permission denied', 403, '42501');
      return d.due;
    },
  };
  return d;
}

function lockFree(): HeavyLockLike {
  let owner: string | null = null;
  return { startedAt: 0, holder: () => owner, checkerBusyAt: () => null, acquire: async (o) => (owner ? { ok: false, reason: 'busy' } : ((owner = o), { ok: true, release: () => (owner = null) })) };
}

/** A player that holds every play until `open()`; then plays as the stand-in does. */
function gated(): Player & { open: () => void; started: () => number } {
  const inner = fakePlayer();
  let release: () => void = () => {};
  let gate = new Promise<void>((r) => (release = r));
  let n = 0;
  const p = (async (m: Parameters<Player>[0]) => {
    n++;
    await gate;
    return inner(m);
  }) as Player & { open: () => void; started: () => number };
  p.open = () => {
    release();
    gate = Promise.resolve();
  };
  p.started = () => n;
  return p;
}

const mounts: BotLadder[] = [];
const servers: Server[] = [];
afterEach(() => {
  for (const m of mounts.splice(0)) m.stop();
  for (const s of servers.splice(0)) s.close();
});

async function start(o: { db?: Db | null; key?: string | null; play?: Player; ok?: boolean } = {}) {
  const lines: string[] = [];
  let t = AFTER_START_MS;
  const env: Record<string, string> = {};
  if (o.key !== null) env.RUNNER_KEY = o.key ?? KEY;
  const m = await startBotLadder(env, {
    heavy: lockFree(),
    clock: { now: () => t, sleep: async (ms) => void (t += ms) },
    selfTest: async () => ({ ok: o.ok ?? true, detail: o.ok === false ? 'tick memory' : 'one tick played' }),
    play: o.play ?? fakePlayer(),
    log: (l) => lines.push(l),
    db: o.db === undefined ? stubDb() : o.db,
    scheduleFirstMs: 0,
    scheduleEveryMs: 0,
  });
  mounts.push(m);
  await m.ready;
  const server = createServer((req, res) => void m.handle(req, res));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Moves the mount's clock on (a new UTC day for the hub's own count of plays, TR4-1).
  const later = (ms: number) => void (t += ms);
  return { m, base, lines, later };
}

const post = (base: string, body: unknown, token: string | null = ADMIN, extra: Record<string, string> = {}) =>
  fetch(`${base}/api/round`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const get = (base: string, path: string, token: string | null = ADMIN) => fetch(`${base}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
const L = (i: number) => `00000000-0000-4000-a000-0000000000${String(i).padStart(2, '0')}`;

describe('AC-53: the round routes', () => {
  it('answers 403 without a token and for a non-admin, after asking is_admin() with the caller\'s own token; 502 when the database cannot say', async () => {
    const db = stubDb();
    const { base } = await start({ db });
    expect((await post(base, { ladderId: L(1) }, null)).status).toBe(403);
    expect((await post(base, { ladderId: L(1) }, 'someone.else')).status).toBe(403);
    expect((await get(base, '/api/runner-key-hash', 'someone.else')).status).toBe(403);
    expect((await get(base, '/api/round/x', null)).status).toBe(403);
    expect((await get(base, '/api/round/x', 'broken.token')).status).toBe(502);
    expect(db.calls.filter((c) => c.startsWith('is_admin'))).toEqual(['is_admin someone.else', 'is_admin someone.else', 'is_admin broken.token']);
    expect(db.calls.some((c) => c.startsWith('start'))).toBe(false);
  });

  it('for an admin answers 202 with the round id, runs the plan one match at a time on the runner key, and reports done of total and the status', async () => {
    const db = stubDb();
    const { base, m } = await start({ db });
    const r = await post(base, { ladderId: L(1) });
    expect(r.status).toBe(202);
    const body = (await r.json()) as { id: string; roundId: string; status: string; total: number };
    expect(body.roundId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.total).toBe(36);
    await m.queue.drained();
    for (const id of [body.id, body.roundId]) {
      const g = await get(base, `/api/round/${id}`);
      expect(g.status).toBe(200);
      expect(await g.json()).toMatchObject({ roundId: body.roundId, ladderId: L(1), by: 'admin', status: 'done', done: 36, total: 36 });
    }
    expect(db.calls).toContain(`finish ${body.roundId}`);
    expect((await get(base, '/api/round/nope')).status).toBe(404);
  });

  it('GET /api/runner-key-hash (admins only) returns the key\'s SHA-256; 503 when the hub has no key', async () => {
    const { base } = await start();
    const r = await get(base, '/api/runner-key-hash');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ sha256: sha256(KEY) });
    const none = await start({ key: null });
    expect((await get(none.base, '/api/runner-key-hash')).status).toBe(503);
    expect((await post(none.base, { ladderId: L(1) })).status).toBe(503);
  });

  it('a ladder whose round is running is answered 409 with that round; one waiting is answered 202 with the same request', async () => {
    const play = gated();
    const { base, m } = await start({ play });
    const first = (await (await post(base, { ladderId: L(1) })).json()) as { id: string; roundId: string };
    const again = await post(base, { ladderId: L(1) });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ id: first.id, roundId: first.roundId, status: 'running' });
    const waiting = (await (await post(base, { ladderId: L(2) })).json()) as { id: string; status: string };
    expect(waiting.status).toBe('queued');
    const twice = await post(base, { ladderId: L(2) });
    expect(twice.status).toBe(202);
    expect(await twice.json()).toMatchObject({ id: waiting.id, status: 'queued' });
    play.open();
    await m.queue.drained();
  });

  it('409 when the database has a live round for the ladder (a round from before a restart), 404 for no such ladder', async () => {
    const db = stubDb();
    db.live.add(L(3));
    const { base } = await start({ db });
    const r = await post(base, { ladderId: L(3) });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ status: 'refused', error: 'A round is running for this ladder.' });
    db.startRound = async () => {
      throw new DbError('Not found', 404, 'P0002');
    };
    expect((await post(base, { ladderId: L(4) })).status).toBe(404);
    db.startRound = async () => {
      throw new DbError('start_round_with_key: the database did not answer', 0, null);
    };
    expect((await post(base, { ladderId: L(5) })).status).toBe(502);
  });

  it('503 with Retry-After while the self-test fails', async () => {
    const { base } = await start({ ok: false });
    const r = await post(base, { ladderId: L(1) });
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe(String(RETRY_AFTER_S));
  });

  it('reads at most 1 KB of body before parsing it: at the cap it is read, one byte more is refused with 413; a bad id is 400', async () => {
    const { base, m } = await start();
    const body = JSON.stringify({ ladderId: L(1) });
    const pad = (n: number) => body.slice(0, -1) + ' '.repeat(n - body.length) + '}';
    expect(pad(MAX_BODY_BYTES).length).toBe(MAX_BODY_BYTES);
    expect((await post(base, pad(MAX_BODY_BYTES))).status).toBe(202);
    expect((await post(base, pad(MAX_BODY_BYTES + 1))).status).toBe(413);
    // The same size sent without a length (chunked) is refused the same way.
    const chunked = await fetch(`${base}/api/round`, { method: 'POST', headers: { authorization: `Bearer ${ADMIN}` }, body: new Blob([pad(MAX_BODY_BYTES + 1)]).stream(), duplex: 'half' } as RequestInit);
    expect(chunked.status).toBe(413);
    for (const bad of ['not json', '{}', JSON.stringify({ ladderId: 'x' }), JSON.stringify({ ladderId: L(1).toUpperCase() }), JSON.stringify({ ladderId: 7 })]) expect((await post(base, bad)).status, bad).toBe(400);
    expect((await get(base, '/api/round')).status).toBe(405);
    expect((await fetch(`${base}/api/runner-key-hash`, { method: 'POST', headers: { authorization: `Bearer ${ADMIN}` } })).status).toBe(405);
    await m.queue.drained();
  });

  it('a preflight for the admin\'s routes from the app\'s origin allows its token and JSON; any other origin gets no CORS header (AC-47)', async () => {
    const { base } = await start();
    const pre = (origin: string) => fetch(`${base}/api/round`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type' } });
    const ok = await pre(APP_ORIGIN);
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN);
    expect(ok.headers.get('access-control-allow-methods')).toBe('GET, POST');
    expect(ok.headers.get('access-control-allow-headers')).toBe('authorization, content-type');
    const evil = await pre('https://evil.example');
    const names: string[] = [];
    evil.headers.forEach((_v, k) => names.push(k));
    expect(names.filter((k) => k.startsWith('access-control-'))).toEqual([]);
    expect((await fetch(`${base}/api/nothing`, { method: 'OPTIONS' })).status).toBe(404);
  });

  it('503 without database settings; with SUPABASE_URL and SUPABASE_ANON_KEY the mount makes its own client', async () => {
    const none = await start({ db: null });
    expect((await post(none.base, { ladderId: L(1) })).status).toBe(503);
    const seen: string[] = [];
    const m = await startBotLadder({ SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'anon', RUNNER_KEY: KEY }, {
      heavy: lockFree(),
      selfTest: async () => ({ ok: true, detail: 'ok' }),
      fetch: (async (url: string, init: RequestInit) => {
        seen.push(`${url} ${(init.headers as Record<string, string>).authorization}`);
        return new Response('false', { status: 200 });
      }) as unknown as typeof fetch,
      scheduleFirstMs: 0,
      scheduleEveryMs: 0,
      log: () => {},
    });
    mounts.push(m);
    await m.ready;
    const server = createServer((req, res) => void m.handle(req, res));
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const r = await post(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { ladderId: L(1) }, 'their.token');
    expect(r.status).toBe(403);
    expect(seen).toEqual(['https://db.example/rest/v1/rpc/is_admin Bearer their.token']);
  });
});

describe('R4.1-2: no request ends the hub', () => {
  /** Sends a request's head and part of its body on a raw socket, then closes it. */
  const cutOff = (base: string, head: string, part: string) =>
    new Promise<void>((resolve) => {
      const { port } = new URL(base);
      const s = connect(Number(port), '127.0.0.1', () => {
        s.write(head + part);
        setTimeout(() => {
          s.destroy();
          resolve();
        }, 50);
      });
      s.on('error', () => resolve());
    });

  it('a round id that is not one (a malformed escape, an escaped slash, capitals) is 404 for an admin, and the mount goes on answering', async () => {
    const { base, m } = await start();
    for (const id of ['%E0', '%E0%A4%A', '%2F', '%41BC', 'ABC', 'x'.repeat(65)]) {
      const r = await get(base, `/api/round/${id}`);
      expect(r.status, id).toBe(404);
      expect(await r.json()).toEqual({ error: 'No such round.' });
    }
    // The nearest case the old code got right: a real id is read, a well formed unknown one is 404.
    const asked = (await (await post(base, { ladderId: L(1) })).json()) as { id: string; roundId: string };
    await m.queue.drained();
    expect((await get(base, `/api/round/${asked.id}`)).status).toBe(200);
    expect((await get(base, `/api/round/${asked.roundId}`)).status).toBe(200);
    expect((await get(base, '/api/round/nope')).status).toBe(404);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('an admin\'s POST whose body never arrives whole (the socket closed mid-body, with a length or chunked) takes no round, and the mount goes on answering', async () => {
    const db = stubDb();
    const { base, m, lines } = await start({ db });
    const head = (extra: string) => `POST /api/round HTTP/1.1\r\nhost: hub\r\nauthorization: Bearer ${ADMIN}\r\ncontent-type: application/json\r\n${extra}\r\n`;
    await cutOff(base, head('content-length: 500\r\n'), '{"ladderId":');
    await cutOff(base, head('transfer-encoding: chunked\r\n'), 'c\r\n{"ladderId":\r\n');
    await new Promise((r) => setTimeout(r, 50));
    expect(db.calls.filter((c) => c.startsWith('start'))).toEqual([]);
    expect(m.rounds()).toEqual([]);
    expect(lines.filter((l) => /a request failed/.test(l))).toEqual([]);
    // The nearest case the old code got right: the same request sent whole.
    expect((await post(base, { ladderId: L(1) })).status).toBe(202);
    await m.queue.drained();
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('readBody resolves null, never rejects, for a request that errors, aborts or closes before its end', async () => {
    const { EventEmitter } = await import('node:events');
    const fake = (complete: boolean) => Object.assign(new EventEmitter(), { headers: {}, complete, resume: () => {} }) as unknown as Parameters<typeof readBody>[0];
    for (const [event, arg] of [['error', new Error('ECONNRESET')], ['aborted', undefined], ['close', undefined]] as const) {
      const req = fake(false);
      const read = readBody(req);
      (req as unknown as InstanceType<typeof EventEmitter>).emit(event, arg);
      expect(await read, event).toBeNull();
    }
    // A body that ended whole is read, and its close afterwards changes nothing.
    const ok = fake(true);
    const read = readBody(ok);
    const e = ok as unknown as InstanceType<typeof EventEmitter>;
    e.emit('data', Buffer.from('{"a":1}'));
    e.emit('end');
    e.emit('close');
    expect(await read).toBe('{"a":1}');
  });

  it('a route that throws is answered 500 and logged, with no unhandled rejection; one that throws after answering is ended', async () => {
    const { m, lines } = await start();
    const written: { status?: number; body?: string; ended: boolean } = { ended: false };
    const req = { url: '/api/round/x', method: 'GET', headers: { get authorization(): string { throw new Error('boom'); } } };
    const res = {
      headersSent: false,
      destroyed: false,
      writableEnded: false,
      writeHead(status: number) {
        written.status = status;
        this.headersSent = true;
        return this;
      },
      end(body?: string) {
        written.body = body;
        written.ended = true;
        this.writableEnded = true;
      },
    };
    await m.handle(req as never, res as never);
    expect(written).toEqual({ status: 500, body: JSON.stringify({ error: 'Something went wrong on the hub.' }), ended: true });
    expect(lines.filter((l) => /a request failed \(Error: boom\)/.test(l))).toHaveLength(1);
    // Headers already sent: the response is only ended.
    const sent = { ...res, headersSent: true, writableEnded: false, writeHead: () => { throw new Error('written twice'); } };
    await m.handle(req as never, sent as never);
    expect(sent.writableEnded).toBe(true);
  });
});

describe('R4.1-4: a token the database refuses', () => {
  it('is answered 403 with no log line (the Data API\'s 401 or 403 through the real client); no answer or a 5xx is still 502 and logged', async () => {
    const lines: string[] = [];
    const m = await startBotLadder({ SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'anon', RUNNER_KEY: KEY }, {
      heavy: lockFree(),
      selfTest: async () => ({ ok: true, detail: 'ok' }),
      fetch: (async (_url: string, init: RequestInit) => {
        const token = (init.headers as Record<string, string>).authorization.slice('Bearer '.length);
        if (token === 'expired.token') return new Response(JSON.stringify({ code: 'PGRST301', message: 'JWT expired' }), { status: 401 });
        if (token === 'anon') return new Response(JSON.stringify({ code: '42501', message: 'permission denied for function is_admin' }), { status: 403 });
        if (token === 'gateway.token') return new Response('<html>bad gateway</html>', { status: 502 });
        if (token === 'down.token') throw new Error('ECONNREFUSED');
        return new Response(token === ADMIN ? 'true' : 'false');
      }) as unknown as typeof fetch,
      scheduleFirstMs: 0,
      scheduleEveryMs: 0,
      log: (l) => lines.push(l),
    });
    mounts.push(m);
    await m.ready;
    const server = createServer((req, res) => void m.handle(req, res));
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const token of ['expired.token', 'anon']) {
      const r = await post(base, { ladderId: L(1) }, token);
      expect(r.status, token).toBe(403);
      expect(await r.json()).toEqual({ error: 'Admins only.' });
      expect((await get(base, '/api/round/x', token)).status, token).toBe(403);
    }
    // R4.2-4 (1): the 401s say nothing; the 403s (the anon key here, or a lost grant) are said once, however many.
    expect(lines.filter((l) => /is_admin/.test(l))).toEqual([expect.stringMatching(/^bot-ladder: is_admin answered 403 \(is_admin: permission denied for function is_admin\); read as not an admin/)]);
    // The nearest cases the old code got right: an admin is let through; an outage is 502 and logged.
    expect((await get(base, '/api/round/x', ADMIN)).status).toBe(404);
    for (const token of ['gateway.token', 'down.token']) expect((await get(base, '/api/round/x', token)).status, token).toBe(502);
    expect(lines.filter((l) => /is_admin failed/.test(l))).toHaveLength(2);
  });
});

describe('AC-101: the admin\'s request and the scheduler share the queue', () => {
  it('while 5 ladders wait, a sixth request gets 503 with Retry-After', async () => {
    const play = gated();
    const { base, m } = await start({ play });
    expect((await post(base, { ladderId: L(0) })).status).toBe(202);
    for (let i = 1; i <= MAX_QUEUED; i++) expect((await post(base, { ladderId: L(i) })).status).toBe(202);
    expect(m.queue.state().waiting).toHaveLength(MAX_QUEUED);
    const sixth = await post(base, { ladderId: L(9) });
    expect(sixth.status).toBe(503);
    expect(sixth.headers.get('retry-after')).toBe(String(RETRY_AFTER_S));
    expect(await sixth.json()).toMatchObject({ error: expect.stringMatching(/queue is full/) });
    play.open();
    await m.queue.drained();
    // Every round asked for ran, in order, and the sixth left no trace.
    expect(m.rounds().map((r) => [r.ladderId, r.status])).toEqual([0, 1, 2, 3, 4, 5].map((i) => [L(i), 'done']));
  });

  it('a ladder queued by the admin is not queued again by the scheduler, and one the scheduler queued is not queued again by the admin; each starts when the current one ends', async () => {
    const db = stubDb();
    const play = gated();
    const { base, m } = await start({ db, play });
    const due = (id: string): DueRow => ({ ladder_id: id, kind: 'class', non_house_entries: 2, last_change: '2026-12-01T00:00:00Z', last_round: null, day_matches: 0, last_round_status: null });
    db.due = [due(L(1)), due(L(2)), due(L(3))];
    // The admin starts L1 (running) and queues L2.
    await post(base, { ladderId: L(1) });
    await post(base, { ladderId: L(2) });
    const asked = await m.scheduler.tick();
    // The scheduler leaves L1 and L2 to the queue they are in, and queues L3 behind them.
    expect(asked).toEqual([{ ladderId: L(3), answer: 'queued' }]);
    expect(m.queue.state()).toEqual({ running: L(1), waiting: [L(2), L(3)] });
    // The admin asking for L3 now gets the scheduler's request back.
    const again = await post(base, { ladderId: L(3) });
    expect(again.status).toBe(202);
    expect(await again.json()).toMatchObject({ by: 'scheduler', status: 'queued' });
    // A second look of the scheduler asks for nothing new.
    expect(await m.scheduler.tick()).toEqual([]);
    play.open();
    await m.queue.drained();
    expect(m.rounds().map((r) => [r.ladderId, r.by, r.status])).toEqual([[L(1), 'admin', 'done'], [L(2), 'admin', 'done'], [L(3), 'scheduler', 'done']]);
    expect(db.calls.filter((c) => c.startsWith('start')).map((c) => c.split(' ')[1])).toEqual([L(1), L(2), L(3)]);
  });
});

describe('AC-57 and AC-86: the scheduler', () => {
  const due = (id: string, o: Partial<DueRow> = {}): DueRow => ({ ladder_id: id, kind: 'class', non_house_entries: 2, last_change: '2026-12-01T00:00:00Z', last_round: null, day_matches: 0, last_round_status: null, ...o });

  it('with no key does nothing and logs once', async () => {
    const db = stubDb();
    db.due = [due(L(1))];
    const { m, lines } = await start({ db, key: null });
    expect(await m.scheduler.tick()).toEqual([]);
    expect(await m.scheduler.tick()).toEqual([]);
    expect(db.calls).not.toContain('due');
    expect(lines.filter((l) => /no runner key/.test(l))).toHaveLength(1);
  });

  it('while the key is refused (not yet authorized), says so once and runs no round', async () => {
    const db = stubDb();
    db.failDue = true;
    const { m, lines } = await start({ db });
    await m.scheduler.tick();
    await m.scheduler.tick();
    expect(lines.filter((l) => /could not read the ladders/.test(l))).toHaveLength(1);
    expect(m.rounds()).toEqual([]);
  });

  it('queues one round for each due ladder, the public ones first, never one that is not due, within the day\'s budget (the hub\'s queued rounds counted)', async () => {
    const db = stubDb();
    const play = gated();
    const { m } = await start({ db, play });
    db.due = [
      due(L(1), { non_house_entries: 1 }),
      due(L(2), { last_change: '2026-12-02T00:00:00Z' }),
      due(L(3), { kind: 'public', non_house_entries: 16, day_matches: 100 }),
      due(L(4), { last_change: '2026-11-30T00:00:00Z' }),
      due(L(5), { last_round: '2026-12-03T00:00:00Z', last_round_status: 'done' }),
    ];
    const asked = await m.scheduler.tick();
    // 600 - 100 = 500: the public ladder's 300, then class ladders by oldest change (L4, then L2), 60 each.
    expect(asked.map((a) => a.ladderId)).toEqual([L(3), L(4), L(2)]);
    expect(m.rounds().every((r) => r.by === 'scheduler')).toBe(true);
    // While they are queued or running, the next look leaves them, counts them against the budget, and asks only for
    // the ladder that became due.
    db.due.push(due(L(6)));
    expect(await m.scheduler.tick()).toEqual([{ ladderId: L(6), answer: 'queued' }]);
    play.open();
    await m.queue.drained();
  });

  it('R4.1-1: a round it has queued counts at its size: two public ladders of 300 fill the day, and later looks ask for nothing (the reviewer\'s three looks)', async () => {
    const db = stubDb();
    const play = gated();
    const { m } = await start({ db, play });
    for (const l of [L(1), L(2), L(4)]) db.entriesOf.set(l, entriesOf(16));
    db.due = [due(L(1), { kind: 'public', non_house_entries: 16 }), due(L(2), { kind: 'public', non_house_entries: 16 })];
    expect((await m.scheduler.tick()).map((a) => a.answer)).toEqual(['started', 'queued']);
    // A class ladder of 60 becomes due, then one of 300: neither is asked for, 600 stay committed.
    db.due.push(due(L(3)));
    expect(await m.scheduler.tick()).toEqual([]);
    db.due.push(due(L(4), { non_house_entries: 16 }));
    expect(await m.scheduler.tick()).toEqual([]);
    expect(m.rounds().map((r) => r.ladderId)).toEqual([L(1), L(2)]);
    play.open();
    await m.queue.drained();
    expect(m.rounds().reduce((n, r) => n + r.total, 0)).toBe(600);
  });

  it('R4.1-1: the nearest case the old code got right: with one public ladder of 300 queued, the next look still asks for a class ladder of 60', async () => {
    const db = stubDb();
    const play = gated();
    const { m } = await start({ db, play });
    db.entriesOf.set(L(1), entriesOf(16));
    db.due = [due(L(1), { kind: 'public', non_house_entries: 16 })];
    expect((await m.scheduler.tick()).map((a) => a.answer)).toEqual(['started']);
    db.due.push(due(L(3)));
    expect(await m.scheduler.tick()).toEqual([{ ladderId: L(3), answer: 'queued' }]);
    play.open();
    await m.queue.drained();
  });

  it('R4.1-1: an admin\'s queued round, whose size the hub does not know yet, counts at its ladder\'s size; one for a ladder not due, at the cap', async () => {
    const db = stubDb();
    const play = gated();
    const { base, m, later } = await start({ db, play });
    for (const l of [L(1), L(2), L(5)]) db.entriesOf.set(l, entriesOf(16));
    db.due = [due(L(1), { kind: 'public', non_house_entries: 16 }), due(L(2), { non_house_entries: 16 }), due(L(3))];
    // The admin starts L1 (300, running) and queues L2 (300, queued with no size yet).
    expect((await post(base, { ladderId: L(1) })).status).toBe(202);
    expect((await post(base, { ladderId: L(2) })).status).toBe(202);
    expect(m.rounds().map((r) => [r.ladderId, r.status, r.total])).toEqual([[L(1), 'running', 300], [L(2), 'queued', 0]]);
    // 600 - 300 - 300 = 0: the class ladder of 60 is not asked for.
    expect(await m.scheduler.tick()).toEqual([]);
    // Another form: the admin's queued round is for a ladder that is not due (no row), counted at the cap of 300.
    db.due = [due(L(3))];
    expect(await m.scheduler.tick()).toEqual([]);
    play.open();
    await m.queue.drained();
    // With nothing queued, the stub's rows still count nothing for L1 and L2, but the hub played their 600 (TR4-1): the
    // class ladder waits for the next UTC day, and is asked for then.
    expect(m.playedToday()).toBe(600);
    expect(await m.scheduler.tick()).toEqual([]);
    later(86_400_000);
    expect(m.playedToday()).toBe(0);
    expect(await m.scheduler.tick()).toEqual([{ ladderId: L(3), answer: 'started' }]);
    await m.queue.drained();
  });

  it('R4.2-4 (3): a running round\'s voids still to be played again count against the budget', async () => {
    const db = stubDb();
    db.entriesOf.set(L(1), [...ENTRIES.slice(0, 3), { ...anchor('x', 4), house_key: null, source: 'function onTick() {} // over the bound' }, { ...anchor('x', 5), house_key: null, source: 'function onTick() {} // strength 5' }]);
    // The first pass plays through; the replays at the end are held.
    const inner = fakePlayer();
    let n = 0;
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const play = (async (m: Parameters<Player>[0]) => {
      if (++n > 60) await held;
      return inner(m);
    }) as Player;
    const { base, m } = await start({ db, play });
    db.due = [due(L(1), { non_house_entries: 2 }), due(L(2), { non_house_entries: 16 }), due(L(3), { non_house_entries: 16, last_change: '2026-12-02T00:00:00Z' })];
    expect((await post(base, { ladderId: L(1) })).status).toBe(202);
    for (let i = 0; i < 200 && n <= 60; i++) await new Promise((r) => setTimeout(r, 5));
    const r1 = m.rounds()[0];
    expect(r1).toMatchObject({ done: 60, total: 60, replays: 24 });
    // 600 - 24 left to replay: one class ladder of 300 fits, not two (counting 0 left, both would).
    expect((await m.scheduler.tick()).map((a) => a.ladderId)).toEqual([L(2)]);
    release();
    await m.queue.drained();
    expect(m.rounds()[0]).toMatchObject({ status: 'done', replays: 0 });
  });

  it('stops asking when the queue is full', async () => {
    const db = stubDb();
    const play = gated();
    const { m } = await start({ db, play });
    db.due = Array.from({ length: 9 }, (_, i) => due(L(i + 1), { last_change: `2026-12-0${i + 1}T00:00:00Z`, non_house_entries: 2 }));
    const asked = await m.scheduler.tick();
    expect(asked.map((a) => a.answer)).toEqual(['started', 'queued', 'queued', 'queued', 'queued', 'queued', 'full']);
    play.open();
    await m.queue.drained();
  });
});
