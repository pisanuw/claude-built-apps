/**
 * The mount's round routes and its scheduler (AC-53, AC-57, AC-86, AC-101), on a stub database and stub plays: the
 * admin check through is_admin() with the caller's token, 202 with the round id, the progress route, the runner
 * key's hash, 409 only for a live round, the queue's 503 with Retry-After for a sixth ladder, and the admin's request
 * and the scheduler sharing one queue. The real schema's side is ladder.test.ts.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256 } from '../../bot-ladder/src/core/index.ts';
import { AFTER_START_MS, type HeavyLockLike } from '../src/lock.ts';
import { APP_ORIGIN, MAX_BODY_BYTES, startBotLadder, type BotLadder } from '../src/mount.ts';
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
}

function stubDb(): StubDb {
  const calls: string[] = [];
  const d: StubDb = {
    calls,
    due: [],
    live: new Set(),
    failDue: false,
    isAdmin: async (token) => {
      calls.push(`is_admin ${token}`);
      if (token === 'broken.token') throw new DbError('is_admin: no answer', 0, null);
      return token === ADMIN;
    },
    startRound: async (key, ladderId, total) => {
      calls.push(`start ${ladderId} ${total}`);
      if (key !== KEY) throw new DbError('wrong key', 400, '42501');
      if (d.live.has(ladderId)) throw new DbError('A round is running for this ladder', 400, '55006');
      return { round_id: randomUUID(), entries: ENTRIES };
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
  return { m, base, lines };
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
