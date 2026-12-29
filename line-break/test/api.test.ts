/**
 * The function `api`: AC-38 (/api/health under both prefixes with no database call, a JSON 404 for anything else),
 * AC-19 (GET and POST /api/answers: every refusal, 409, 503, the recorded codes and the 200 answer's fields; the
 * handler with its live store against PGlite with 0001 applied, through a stand-in for PostgREST) and AC-20 (stored
 * rows that are not allowed settings are left out of the score histogram).
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handle, routeOf, type ApiRequest } from '../src/server/api';
import { MAX_BODY_BYTES, type AnswerStore, type PostAnswer, type Histogram } from '../src/server/answers';
import { restStore, storeFromEnv } from '../src/server/store';
import { handler } from '../netlify/functions/api';
import { LEVELS, solutionOf } from '../src/levels';
import { binsOf } from '../src/core/histogram';
import { score } from '../src/core/model';
import { MemoryStore } from './helpers/memory-store';
import { PgRest } from './pglite-rest';
import { hash, S } from './db';

const L1 = LEVELS[0];
const SOL1 = solutionOf(L1);
const OPT1 = SOL1.optimum.answer; // [5, 9, 15, 21, 26], 85
const GREEDY1 = SOL1.greedyAnswer; // 179

const noStore = (): AnswerStore => {
  throw new Error('the database was asked');
};
/** World 4's two calls of a store, for the stores a test writes out. */
const sets = (store: MemoryStore) => ({
  recordSet: store.recordSet.bind(store),
  setAnswers: store.setAnswers.bind(store),
  recordClass: store.recordClass.bind(store),
  classLevelAnswers: store.classLevelAnswers.bind(store),
  classSetAnswers: store.classSetAnswers.bind(store),
});
const call = (req: ApiRequest, store: () => AnswerStore = noStore) => handle(req, store);
const post = (body: unknown, store: AnswerStore) =>
  call({ method: 'POST', path: '/api/answers', body: typeof body === 'string' ? body : JSON.stringify(body) }, () => store);
const ok = (over: Record<string, unknown> = {}) => ({ key: L1.key, answer: [...OPT1], moves: 7, hash: hash(1), ...over });
const parse = <T>(r: { body: string }) => JSON.parse(r.body) as T;

describe('AC-38: /api/health and other paths', () => {
  it.each(['/api/health', '/.netlify/functions/api/health', '/api/health/', '/api/health?x=1'])('answers GET %s with {"status":"ok"} and no database call', async (path) => {
    const r = await call({ method: 'GET', path });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ status: 'ok' });
    expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
  });

  it('answers HEAD with no body and other methods with 405', async () => {
    expect(await call({ method: 'HEAD', path: '/api/health' })).toMatchObject({ status: 200, body: '' });
    const r = await call({ method: 'POST', path: '/api/health' });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe('GET, HEAD');
  });

  it.each(['/api', '/api/', '/api/nothing', '/api/healthz', '/.netlify/functions/api', '/apihealth', '/api/answers/x', '/api/answer'])('answers %s with a 404 in JSON', async (path) => {
    const r = await call({ method: 'GET', path });
    expect(r.status).toBe(404);
    expect(JSON.parse(r.body)).toEqual({ error: 'not_found' });
  });

  it('reads the route under either prefix', () => {
    expect(routeOf('/api/health')).toBe('/health');
    expect(routeOf('/.netlify/functions/api/answers?level=x')).toBe('/answers');
    expect(routeOf('/apiary')).toBe('/apiary');
    expect(routeOf('/api')).toBe('/');
  });
});

describe('AC-19: POST /api/answers with a fake store', () => {
  let store: MemoryStore;
  beforeEach(() => {
    store = new MemoryStore();
  });

  it('records a first answer and returns recorded, its own score, the optimum, bins, better than, count, moves and omitted', async () => {
    store.seed(L1.key, hash(8), [...GREEDY1], 9);
    store.seed(L1.key, hash(9), [...GREEDY1], 12);
    const r = await post(ok(), store);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const b = parse<PostAnswer>(r);
    expect(b).toEqual({
      recorded: true,
      score: 85,
      optimum: 85,
      greedy: 179,
      bins: binsOf(85, 179, [{ score: 85, count: 1 }, { score: 179, count: 2 }]),
      scores: [{ score: 85, count: 1 }, { score: 179, count: 2 }],
      betterThan: 66, // floor(100 * 2 / 3)
      count: 3,
      moves: [{ moves: 7, count: 1 }, { moves: 9, count: 1 }, { moves: 12, count: 1 }],
      omitted: 0,
      drawn: 2,
    });
    expect(store.rows.at(-1)).toMatchObject({ key: L1.key, hash: hash(1), answer: OPT1, moves: 7 });
    // the same answer again is recorded (added: false in the database), and counted once
    const again = parse<PostAnswer>(await post(ok(), store));
    expect([again.recorded, again.count]).toEqual([true, 3]);
  });

  it.each([
    ['an unknown level id', ok({ key: 'w1-77.a0c831bc' })],
    ['a key of the wrong form', ok({ key: 'w1-01' })],
    ['a key that is not text', ok({ key: 7 })],
    ['a score field', { ...ok(), score: 85 }],
    ['a field no request names', { ...ok(), name: 'me' }],
    ['a session token in the body', { ...ok(), token: 'x' }],
    ['a missing field', { key: L1.key, answer: OPT1, moves: 7 }],
    ['an answer with an overfull line', ok({ answer: [10, 26] })],
    ['an answer that is not ascending', ok({ answer: [9, 5] })],
    ['an answer past the paragraph', ok({ answer: [5, 400] })],
    ['an answer that is not a list', ok({ answer: '5,9' })],
    ['an answer whose last line does not fit', ok({ answer: [5, 9] })],
    ['moves below the number of breaks', ok({ moves: 4 })],
    ['moves above 10,000', ok({ moves: 10_001 })],
    ['moves that are not a whole number', ok({ moves: 5.5 })],
    ['a hash of 63 characters', ok({ hash: hash(1).slice(1) })],
    ['a hash in capitals', ok({ hash: 'A'.repeat(64) })],
    ['a body that is not JSON', '{key:'],
    ['a body that is a list', '[1, 2]'],
    ['an empty body', ''],
  ])('refuses %s with 400 and records nothing', async (_name, body) => {
    const r = await post(body, store);
    expect(r.status).toBe(400);
    expect(Object.keys(parse(r))).toEqual(['error']);
    expect(store.calls).toEqual([]);
  });

  it('takes the edges: moves equal to the breaks and 10,000, and a body of exactly 4 KB but not one byte more', async () => {
    expect((await post(ok({ moves: 5 }), store)).status).toBe(200);
    expect((await post(ok({ moves: 10_000, hash: hash(2) }), store)).status).toBe(200);
    const base = JSON.stringify(ok({ hash: hash(3) }));
    const pad = (n: number) => `${base.slice(0, -1)}${' '.repeat(n)}}`;
    const exact = pad(MAX_BODY_BYTES - base.length);
    expect(new TextEncoder().encode(exact).length).toBe(MAX_BODY_BYTES);
    expect((await post(exact, store)).status).toBe(200);
    expect((await post(pad(MAX_BODY_BYTES - base.length + 1), store)).status).toBe(400);
    // bytes, not characters: 2,048 two-byte characters are over
    const wide = await post(`${base.slice(0, -1)},"x":"${'é'.repeat(2048)}"}`, store);
    expect([wide.status, parse<{ error: string }>(wide).error]).toEqual([400, 'too_large']);
    expect(parse<{ error: string }>(await post(pad(MAX_BODY_BYTES - base.length + 1), store)).error).toBe('too_large');
  });

  it('answers 409 for a key that is not the deployed one, and 503 only when the database cannot be reached', async () => {
    const old = await post(ok({ key: 'w1-01.00000000' }), store);
    expect(old.status).toBe(409);
    expect(parse(old)).toEqual({ error: 'level_changed' });
    store.down = true;
    const down = await post(ok(), store);
    expect(down.status).toBe(503);
    expect(parse(down)).toEqual({ error: 'unavailable' });
  });

  it.each(['busy', 'full', 'limit'])('returns recorded: false with the code %s, and the histogram all the same', async (code) => {
    store.seed(L1.key, hash(8), [...GREEDY1], 9);
    store.refuse = code;
    const b = parse<PostAnswer>(await post(ok(), store));
    expect(b).toMatchObject({ recorded: false, code, score: 85, count: 1, betterThan: 100 });
  });

  it('answers 400 when the database calls the input bad, and 503 for an answer that is not the contract', async () => {
    const odd = (error: string): AnswerStore => ({ ...sets(store), record: async () => ({ ok: false, error }), levelAnswers: store.levelAnswers.bind(store) });
    expect((await post(ok(), odd('bad_input'))).status).toBe(400);
    expect((await post(ok(), odd('what')).then((r) => r.status))).toBe(503);
    const unread: AnswerStore = { ...sets(store), record: store.record.bind(store), levelAnswers: async () => ({ ok: false, error: 'bad_input' }) };
    expect((await post(ok(), unread)).status).toBe(503);
  });

  it('answers 405 for another method, and ignores Authorization (no header reaches the logic)', async () => {
    const r = await call({ method: 'PUT', path: '/api/answers' });
    expect([r.status, r.headers.allow]).toEqual([405, 'GET, POST']);
    process.env.VITE_SUPABASE_URL = '';
    const viaNetlify = await handler({ path: '/api/answers', httpMethod: 'POST', body: JSON.stringify(ok()), headers: { authorization: 'Bearer secret' } } as never);
    expect(viaNetlify.statusCode).toBe(503); // not configured here: the same answer with or without the header
    const without = await handler({ path: '/api/answers', httpMethod: 'POST', body: JSON.stringify(ok()) });
    expect(without).toEqual(viaNetlify);
  });
});

describe('AC-19: GET /api/answers', () => {
  it('returns the histogram alone, may be cached for 60 seconds by the browser only, and refuses another field, an unknown id and an old key', async () => {
    const store = new MemoryStore();
    store.seed(L1.key, hash(8), [...OPT1], 9);
    store.seed(L1.key, hash(9), [...GREEDY1], 12);
    const r = await call({ method: 'GET', path: `/api/answers?level=${L1.key}` }, () => store);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('private, max-age=60');
    const b = parse<Histogram>(r);
    expect(b).toMatchObject({ optimum: 85, greedy: 179, count: 2, omitted: 0, drawn: 2, scores: [{ score: 85, count: 1 }, { score: 179, count: 1 }] });
    expect('recorded' in b).toBe(false);
    for (const [q, status] of [[`level=${L1.key}&score=1`, 400], ['level=w1-77.a0c831bc', 400], ['', 400], [`level=${L1.key}&level=${L1.key}`, 400], ['level=w1-01.00000000', 409]] as const)
      expect((await call({ method: 'GET', path: `/api/answers?${q}` }, () => store)).status).toBe(status);
    // the query apart from the path, as Netlify's event gives it
    expect((await call({ method: 'GET', path: '/.netlify/functions/api/answers', query: `level=${L1.key}` }, () => store)).status).toBe(200);
    store.down = true;
    expect((await call({ method: 'GET', path: `/api/answers?level=${L1.key}` }, () => store)).status).toBe(503);
  });

  it('says how many settings were drawn when the database left some out', async () => {
    const store = new MemoryStore();
    for (let i = 0; i < 5; i++) store.seed(L1.key, hash(10 + i), [...OPT1]);
    store.seed(L1.key, hash(20), [...GREEDY1]);
    store.seed(L1.key, hash(21), [5, 9, 15, 21]);
    store.listAtMost = 1;
    const b = parse<Histogram>(await call({ method: 'GET', path: `/api/answers?level=${L1.key}` }, () => store));
    expect([b.count, b.omitted, b.drawn]).toEqual([5, 2, 1]);
  });
});

describe('AC-20: stored rows that are not allowed settings', () => {
  it('are left out of every score bin, the count and better than; the moves chart counts every stored first answer', async () => {
    const store = new MemoryStore();
    store.seed(L1.key, hash(1), [...OPT1], 6);
    store.seed(L1.key, hash(2), [...GREEDY1], 8);
    const junk: unknown[] = [[10, 26], [5, 400], [9, 5], [1, 1, 2], 'x', { a: 1 }, [5.5], [0, 5], []];
    junk.forEach((a, i) => store.seed(L1.key, hash(30 + i), a, 3));
    for (const a of junk) expect(score(L1.scoring, a).ok).toBe(false);
    const get = parse<Histogram>(await call({ method: 'GET', path: `/api/answers?level=${L1.key}` }, () => store));
    expect(get.count).toBe(2);
    expect(get.bins.reduce((s, b) => s + b.count, 0)).toBe(2);
    expect(get.scores).toEqual([{ score: 85, count: 1 }, { score: 179, count: 1 }]);
    expect(get.moves.reduce((s, m) => s + m.count, 0)).toBe(11);
    const mine = parse<PostAnswer>(await post({ key: L1.key, answer: [...GREEDY1], moves: 9, hash: hash(3) }, store));
    expect([mine.count, mine.betterThan]).toEqual([3, 0]);
    const best = parse<PostAnswer>(await post({ key: L1.key, answer: [...OPT1], moves: 9, hash: hash(4) }, store));
    expect([best.count, best.betterThan]).toEqual([4, 50]);
  });
});

describe('AC-19: the handler with its live store, against PGlite with 0001 through a PostgREST stand-in', () => {
  let rest: PgRest;
  const live = () => restStore({ url: 'https://auth.example.test', anonKey: 'anon-key', fetch: rest.fetch });
  const livePost = (body: unknown) => post(body, live());

  beforeAll(async () => {
    rest = await PgRest.start();
  });
  beforeEach(async () => {
    rest.down = false;
    rest.calls.length = 0;
    await rest.d.db.exec(`delete from ${S}.answers; delete from ${S}.counters;`);
  });

  it('calls record_answer and level_answers by name with the anon key and the schema, and returns their numbers', async () => {
    const r = await livePost(ok());
    expect(r.status).toBe(200);
    expect(parse<PostAnswer>(r)).toMatchObject({ recorded: true, score: 85, count: 1, betterThan: 0, omitted: 0, drawn: 1, moves: [{ moves: 7, count: 1 }] });
    expect(rest.calls.map((c) => [c.url, c.body])).toEqual([
      ['https://auth.example.test/rest/v1/rpc/record_answer', { level_key: L1.key, player_hash: hash(1), answer: OPT1, moves: 7, steps: null }],
      ['https://auth.example.test/rest/v1/rpc/level_answers', { level_key: L1.key, max_entries: null }],
    ]);
    for (const c of rest.calls) {
      expect(c.headers).toMatchObject({ apikey: 'anon-key', authorization: 'Bearer anon-key', 'content-profile': 'app_line_break' });
    }
    const rows = await rest.d.su<{ player_hash: string; answer: number[]; moves: number }>(`select player_hash, answer, moves from ${S}.answers`);
    expect(rows).toEqual([{ player_hash: hash(1), answer: OPT1, moves: 7 }]);
    // a second player, and the first again: added false in the database, recorded true here
    await livePost(ok({ hash: hash(2), answer: [...GREEDY1], moves: 9 }));
    const again = parse<PostAnswer>(await livePost(ok()));
    expect(again).toMatchObject({ recorded: true, count: 2, betterThan: 50 });
    const get = await call({ method: 'GET', path: `/api/answers?level=${L1.key}` }, live);
    expect(parse<Histogram>(get)).toMatchObject({ count: 2, scores: [{ score: 85, count: 1 }, { score: 179, count: 1 }] });
  });

  it('returns the database codes limit, full and busy as recorded: false', async () => {
    for (let k = 0; k < 20; k++) await rest.d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves) values ($1, $2, $3, md5($3::jsonb::text), 1)`, [L1.key, hash(1), JSON.stringify([k + 1])]);
    expect(parse<PostAnswer>(await livePost(ok()))).toMatchObject({ recorded: false, code: 'limit' });
    await rest.d.su(`insert into ${S}.counters (scope, period, n) values ($1, '', 20000)`, [L1.key]);
    expect(parse<PostAnswer>(await livePost(ok({ hash: hash(2) })))).toMatchObject({ recorded: false, code: 'full' });
    await rest.d.su(`delete from ${S}.counters where scope = $1`, [L1.key]);
    await rest.d.su(`insert into ${S}.counters (scope, period, n) values ('minute', ${S}.minute_now(), 600) on conflict (scope) do update set n = 600, period = excluded.period`);
    expect(parse<PostAnswer>(await livePost(ok({ hash: hash(2) })))).toMatchObject({ recorded: false, code: 'busy' });
  });

  it('answers 503 when the Data API cannot be reached, answers another status, or the store has no URL or key', async () => {
    rest.down = true;
    expect((await livePost(ok())).status).toBe(503);
    rest.down = false;
    const wrongSchema = restStore({ url: 'https://auth.example.test', anonKey: 'k', fetch: ((u: string, init: RequestInit) => rest.fetch(u, { ...init, headers: { ...(init.headers as Record<string, string>), 'content-profile': 'public' } })) as typeof fetch });
    expect((await post(ok(), wrongSchema)).status).toBe(503);
    const notJson = restStore({ url: 'https://x.test', anonKey: 'k', fetch: (async () => new Response('<html>', { status: 200 })) as typeof fetch });
    expect((await post(ok(), notJson)).status).toBe(503);
    const notContract = restStore({ url: 'https://x.test', anonKey: 'k', fetch: (async () => new Response('{"ok":true}', { status: 200 })) as typeof fetch });
    expect((await post(ok(), notContract)).status).toBe(503);
    expect((await post(ok(), storeFromEnv({}))).status).toBe(503);
    const slow = restStore({ url: 'https://x.test', anonKey: 'k', timeoutMs: 20, fetch: ((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError'))))) as typeof fetch });
    expect((await post(ok(), slow)).status).toBe(503);
  });

  it('leaves out rows written straight to the database that are not allowed (AC-20 on the real functions)', async () => {
    const put = (h: string, a: unknown, moves = 4) => rest.d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves) values ($1, $2, $3, md5($3::jsonb::text), $4)`, [L1.key, h, JSON.stringify(a), moves]);
    await put(hash(5), [10, 26]); // overfull
    await put(hash(6), [5, 3000]); // out of range for the level
    await put(hash(7), [9, 5]); // not ascending
    await put(hash(8), [...GREEDY1]);
    const b = parse<PostAnswer>(await livePost(ok()));
    expect([b.count, b.betterThan, b.bins.reduce((s, x) => s + x.count, 0)]).toEqual([2, 50, 2]);
    expect(b.moves).toEqual([{ moves: 4, count: 4 }, { moves: 7, count: 1 }]);
  });
});

describe('netlify/functions/api.ts', () => {
  it('turns an event into a request and the answer into Netlify’s shape', async () => {
    expect(await handler({ path: '/api/health', httpMethod: 'GET' })).toEqual({
      statusCode: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
      body: '{"status":"ok"}',
    });
    expect((await handler({ rawUrl: 'https://line-break.hintwise.org/.netlify/functions/api/health', path: '/x', httpMethod: 'GET' })).statusCode).toBe(200);
    expect((await handler({ rawUrl: 'not a url', path: '/api/health' })).statusCode).toBe(200);
    expect((await handler({})).statusCode).toBe(404);
  });

  it('reads the query from rawUrl or queryStringParameters and a base64 body', async () => {
    process.env.VITE_SUPABASE_URL = '';
    const viaRaw = await handler({ rawUrl: 'https://line-break.hintwise.org/api/answers?level=nope', httpMethod: 'GET' });
    expect(viaRaw.statusCode).toBe(400);
    const viaParams = await handler({ path: '/api/answers', httpMethod: 'GET', queryStringParameters: { level: 'w1-01.00000000', none: undefined } });
    expect(viaParams.statusCode).toBe(409);
    const b64 = await handler({ path: '/api/answers', httpMethod: 'POST', isBase64Encoded: true, body: Buffer.from('{"score":1}').toString('base64') });
    expect(JSON.parse(b64.body)).toEqual({ error: 'score_not_allowed' });
  });
});
