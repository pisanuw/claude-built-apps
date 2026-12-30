/**
 * AC-67 on the server: World 4's submission to `/api/answers` takes exactly the set key, the ten answers, the steps
 * and the player hash (never the rule), scores the ten answers itself and refuses the submission if any is not
 * allowed, records it, and returns the histogram of total demerits (each player's best of their 3 newest results,
 * binned as AC-16 with the summed optima and greedy totals), the steps among optimal totals, and the place ordered by
 * demerits and then steps; `omitted` says when the read left results out. Against a memory store, and with the live
 * store against PGlite holding 0001 through the PostgREST stand-in.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { handle, type ApiRequest } from '../src/server/api';
import { MAX_BODY_BYTES, type AnswerStore } from '../src/server/answers';
import { placeAmong, placeOf, setHistogramOf, setTotal, trimResults, withOptimal, type SetHistogram, type SetPostAnswer } from '../src/server/sets';
import { restStore } from '../src/server/store';
import { binsOf } from '../src/core/histogram';
import { RULE_PARAGRAPHS, SET_GREEDY, SET_KEY, SET_OPTIMUM } from '../src/levels/world4';
import { runRule } from '../src/rules/run';
import { STARTER_RULE } from '../src/rules/starter';
import { STEP_LIMIT } from '../src/rules/limits';
import { httpAnswersApi, setSubmissionJson } from '../src/lib/answers-api';
import { MemoryStore } from './helpers/memory-store';
import { PgRest } from './pglite-rest';
import { S } from './db';

const LEVELS = RULE_PARAGRAPHS.map((p) => p.scoring);
const answersOf = (src: string) => runRule(src, LEVELS, STEP_LIMIT).map((r) => (r.ok ? r.answer : []));
const OPT = RULE_PARAGRAPHS.map((p) => [...p.optimalAnswer]);
const GREEDY = answersOf(STARTER_RULE);
const LOOK = answersOf(fs.readFileSync('test/rules/lookahead.rule', 'utf8'));
const LOOK_TOTAL = setTotal(LOOK) as number;
const hash = (n: number) => n.toString(16).padStart(64, '0');

const call = (req: ApiRequest, store: AnswerStore) => handle(req, () => store);
const post = (body: unknown, store: AnswerStore) => call({ method: 'POST', path: '/api/answers', body: typeof body === 'string' ? body : JSON.stringify(body) }, store);
const ok = (over: Record<string, unknown> = {}) => ({ key: SET_KEY, answer: OPT, steps: 700_000, hash: hash(1), ...over });
const parse = <T>(r: { body: string }) => JSON.parse(r.body) as T;

describe('AC-67: the submission the function takes', () => {
  let store: MemoryStore;
  beforeEach(() => {
    store = new MemoryStore();
  });

  it('takes exactly { key, answer, steps, hash }, scores the ten answers itself, and records it with the steps', async () => {
    const r = await post(ok(), store);
    expect(r.status).toBe(200);
    expect(parse<SetPostAnswer>(r)).toMatchObject({ kind: 'set', recorded: true, score: SET_OPTIMUM, steps: 700_000, place: 1, count: 1, optimum: SET_OPTIMUM, greedy: SET_GREEDY, omitted: 0, drawn: 1 });
    expect(store.rows).toEqual([{ key: SET_KEY, hash: hash(1), answer: OPT, moves: null, steps: 700_000, at: 0 }]);
    // The page's own body is those four fields.
    expect(Object.keys(JSON.parse(setSubmissionJson({ key: SET_KEY, answer: OPT, steps: 1, hash: hash(1) })) as object).sort()).toEqual(['answer', 'hash', 'key', 'steps']);
  });

  it('the page’s client sends only those four fields (a rule given to it is dropped) and reads the set key’s histogram', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ kind: 'set' }), { status: 200 });
    };
    const api = httpAnswersApi(f as unknown as typeof fetch);
    expect(await api.submitSet({ key: SET_KEY, answer: OPT, steps: 5, hash: hash(1), rule: 'function breakLines(p) {}' } as never)).toEqual({ kind: 'ok', body: { kind: 'set' } });
    expect(calls[0].url).toBe('/api/answers');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ key: SET_KEY, answer: OPT, steps: 5, hash: hash(1) });
    expect(await api.getSet(SET_KEY)).toEqual({ kind: 'ok', body: { kind: 'set' } });
    expect(calls[1].url).toBe(`/api/answers?level=${encodeURIComponent(SET_KEY)}`);
    expect(calls[1].init.method).toBe('GET');
  });

  it('refuses a body with any other field (the rule, a score, moves), a missing field, and a body over 4 KB', async () => {
    const status = async (b: unknown) => (await post(b, store)).status;
    expect(await status(ok({ rule: 'function breakLines(p) { return []; }' }))).toBe(400);
    expect(await status(ok({ source: 'x' }))).toBe(400);
    expect(parse(await post(ok({ score: SET_OPTIMUM }), store))).toEqual({ error: 'score_not_allowed' });
    expect(await status(ok({ moves: 3 }))).toBe(400);
    expect(parse(await post({ key: SET_KEY, answer: OPT, hash: hash(1) }, store))).toEqual({ error: 'fields' });
    const big = JSON.stringify(ok({ hash: `${'a'.repeat(MAX_BODY_BYTES)}` }));
    expect(parse(await post(big, store))).toEqual({ error: 'too_large' });
    expect(store.rows).toEqual([]);
  });

  it('refuses an answer that is not allowed on any one paragraph, a wrong count of answers, and not lists', async () => {
    const bad = OPT.map((a, i) => (i === 7 ? [a[0] + 1, ...a.slice(1)] : a));
    expect(parse(await post(ok({ answer: bad }), store))).toEqual({ error: 'not_allowed' });
    expect(parse(await post(ok({ answer: OPT.slice(0, 9) }), store))).toEqual({ error: 'not_allowed' });
    expect(parse(await post(ok({ answer: [...OPT, []] }), store))).toEqual({ error: 'not_allowed' });
    expect(parse(await post(ok({ answer: OPT.map((a, i) => (i === 0 ? 'x' : a)) }), store))).toEqual({ error: 'not_allowed' });
    expect(parse(await post(ok({ answer: OPT.map((a, i) => (i === 2 ? [...a].reverse() : a)) }), store))).toEqual({ error: 'not_allowed' });
    expect(store.rows).toEqual([]);
    // With p.n at the end, an answer is the same setting (AC-62), as the page's runner says too (R5.1-4).
    expect(parse(await post(ok({ answer: OPT.map((a, i) => (i === 0 ? [...a, LEVELS[0].words.length] : a)) }), store))).toMatchObject({ recorded: true, score: SET_OPTIMUM });
  });

  it('refuses steps that are not a whole number from 0 to 1,000,000,000, and a bad hash; an old set key is 409', async () => {
    for (const steps of [-1, 1.5, 1_000_000_001, '5', null]) expect(parse(await post(ok({ steps }), store)), String(steps)).toEqual({ error: 'bad_steps' });
    expect((await post(ok({ steps: 0 }), store)).status).toBe(200);
    expect((await post(ok({ steps: 1_000_000_000, hash: hash(2) }), store)).status).toBe(200);
    expect(parse(await post(ok({ hash: 'x' }), store))).toEqual({ error: 'bad_hash' });
    expect((await post(ok({ key: 'w4-set.00000000' }), store)).status).toBe(409);
    expect((await call({ method: 'GET', path: '/api/answers?level=w4-set.00000000' }, store)).status).toBe(409);
  });

  it('returns busy, full and limit as recorded: false, with the histogram; 503 when the database cannot be reached', async () => {
    for (const code of ['busy', 'full', 'limit']) {
      store.refuse = code;
      expect(parse<SetPostAnswer>(await post(ok(), store))).toMatchObject({ recorded: false, code, score: SET_OPTIMUM });
    }
    store.refuse = 'bad_input';
    expect((await post(ok(), store)).status).toBe(400);
    store.refuse = 'odd';
    expect((await post(ok(), store)).status).toBe(503);
    store.refuse = null;
    store.down = true;
    expect((await post(ok(), store)).status).toBe(503);
    expect((await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}` }, store)).status).toBe(503);
    const unread: AnswerStore = { ...classCalls(new MemoryStore()), record: store.record.bind(store), levelAnswers: store.levelAnswers.bind(store), recordSet: async () => ({ ok: true, added: true }), setAnswers: async () => ({ ok: false, error: 'bad_input' }) };
    expect((await post(ok(), unread)).status).toBe(503);
  });
});

function classCalls(m: MemoryStore) {
  return { recordClass: m.recordClass.bind(m), classLevelAnswers: m.classLevelAnswers.bind(m), classSetAnswers: m.classSetAnswers.bind(m) };
}

describe('AC-67: World 4’s histogram', () => {
  it('bins each player’s best of their listed results, as AC-16 with the summed optima and greedy totals', async () => {
    const store = new MemoryStore();
    // Player 1: greedy, then the lookahead (better); player 2: the optimum at 900,000 steps; player 3: greedy.
    store.seed(SET_KEY, hash(1), GREEDY, null, 1000);
    store.seed(SET_KEY, hash(1), LOOK, null, 3000);
    store.seed(SET_KEY, hash(2), OPT, null, 900_000);
    store.seed(SET_KEY, hash(3), GREEDY, null, 2000);
    const r = parse<SetPostAnswer>(await post(ok({ hash: hash(4), steps: 800_000 }), store));
    expect(r.count).toBe(4);
    expect(r.scores).toEqual([{ score: SET_OPTIMUM, count: 2 }, { score: LOOK_TOTAL, count: 1 }, { score: SET_GREEDY, count: 1 }]);
    expect(r.bins).toEqual(binsOf(SET_OPTIMUM, SET_GREEDY, r.scores));
    expect(r.optimalSteps).toEqual([{ steps: 800_000, count: 1 }, { steps: 900_000, count: 1 }]);
    // Ordered by demerits, then steps: the optimum at 800,000 steps is first; better than the two above it.
    expect([r.place, r.betterThan]).toEqual([1, 50]);
    const slow = parse<SetPostAnswer>(await post(ok({ hash: hash(5), steps: 950_000 }), store));
    expect([slow.place, slow.count]).toEqual([3, 5]);
    const get = parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}` }, store));
    expect(get).toMatchObject({ kind: 'set', count: 5 });
    expect(placeAmong({ total: LOOK_TOTAL, steps: 3000 }, get.scores, get.results)).toBe(4);
    expect(placeAmong({ total: SET_GREEDY, steps: 1 }, get.scores, get.results)).toBe(5);
  });

  it('R5.1-11, R7.1-2: the answer sends only the bests at the total it names, the optimal ones once (optimalSteps); the place stays exact', async () => {
    const store = new MemoryStore();
    // Six players at the greedy total with different steps, two optimal, one at the lookahead's total.
    for (let i = 0; i < 6; i++) store.seed(SET_KEY, hash(10 + i), GREEDY, null, 1000 + i * 10);
    store.seed(SET_KEY, hash(20), OPT, null, 5000);
    store.seed(SET_KEY, hash(21), OPT, null, 7000);
    store.seed(SET_KEY, hash(22), LOOK, null, 4000);
    const full = setHistogramOf(await store.setAnswers(SET_KEY, 5000) as never);
    // A GET with no best: no bests at all (the optimal ones are optimalSteps); with best=<greedy total>, those at it.
    const plain = parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}` }, store));
    expect(plain.results).toEqual([]);
    expect(plain.optimalSteps).toEqual([{ steps: 5000, count: 1 }, { steps: 7000, count: 1 }]);
    expect(withOptimal(plain)).toEqual(full.results.filter((r) => r.total === SET_OPTIMUM));
    expect(plain.scores).toEqual(full.scores);
    expect(plain.count).toBe(9);
    const named = parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}&best=${SET_GREEDY}` }, store));
    expect(named.results).toEqual(full.results.filter((r) => r.total === SET_GREEDY));
    expect(withOptimal(named)).toEqual(full.results.filter((r) => r.total === SET_OPTIMUM || r.total === SET_GREEDY));
    // The place from the trimmed answer equals the place from every best, at each step count around the six, and an
    // optimal result's place, from optimalSteps, at each step count around the two (R7.1-2).
    for (const steps of [999, 1000, 1025, 1050, 1051]) expect(placeAmong({ total: SET_GREEDY, steps }, named.scores, withOptimal(named))).toBe(placeOf({ total: SET_GREEDY, steps }, full.results));
    for (const steps of [4999, 5000, 6000, 7000, 7001]) expect(placeAmong({ total: SET_OPTIMUM, steps }, plain.scores, withOptimal(plain))).toBe(placeOf({ total: SET_OPTIMUM, steps }, full.results));
    // A named optimum keeps nothing either: optimalSteps has it.
    const opt = parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}&best=${SET_OPTIMUM}` }, store));
    expect(opt.results).toEqual([]);
    // A class's histogram is sent whole: withOptimal counts its optimal bests once.
    expect(withOptimal(full)).toEqual([...full.results.filter((r) => r.total === SET_OPTIMUM), ...full.results.filter((r) => r.total !== SET_OPTIMUM)]);
    // A POST sends the bests at its own total, and the server's place is from every best.
    const r = parse<SetPostAnswer>(await post(ok({ answer: GREEDY, hash: hash(30), steps: 1035 }), store));
    expect(r.results.every((x) => x.total === SET_GREEDY)).toBe(true);
    expect(r.results).toHaveLength(7);
    expect(r.place).toBe(placeOf({ total: SET_GREEDY, steps: 1035 }, full.results));
    // `best` is a total in digits, once, and only with a set key.
    for (const q of ['&best=-1', '&best=1e5', '&best=1&best=2', `&best=${'9'.repeat(16)}`]) expect((await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}${q}` }, store)).status).toBe(400);
    expect((await call({ method: 'GET', path: `/api/answers?level=w1-01.00000000&best=5` }, store)).status).toBe(400);
  });

  it('R5.1-11, R7.1-2: at the set key\'s cap the answer is small whatever share of players is optimal (sizes printed)', () => {
    // 5,000 players, each with their own step count. Optimal players set all ten paragraphs optimally; the others set
    // each paragraph with one of `settings` settings at random (two: optimal or greedy; three, D-127: with the lookahead).
    const sizes: string[] = [];
    const measure = (share: number, settings: number[][][][], label: string) => {
      let seed = 7;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
      const rows = Array.from({ length: 5000 }, (_, i) => ({
        player: i,
        answer: rnd() < share ? OPT : OPT.map((_o, k) => settings[Math.floor(rnd() * settings.length)][k]),
        steps: 10_000 + i * 997 + Math.floor(rnd() * 900),
      }));
      const h = setHistogramOf({ ok: true, omitted: 0, rows });
      const before = JSON.stringify(h).length;
      const trimmed = trimResults(h, h.scores[h.scores.length >> 1].score);
      const after = JSON.stringify(trimmed).length;
      // Every best the page uses is still there: the optimal ones from optimalSteps, those at the named total.
      expect(withOptimal(trimmed).reduce((n, r) => n + r.count, 0)).toBe(h.results.filter((r) => r.total === h.optimum || r.total === h.scores[h.scores.length >> 1].score).reduce((n, r) => n + r.count, 0));
      sizes.push(`${label}: ${before.toLocaleString('en-US')} -> ${after.toLocaleString('en-US')} bytes`);
      return { before, after };
    };
    const two = [OPT, GREEDY];
    const three = [OPT, GREEDY, LOOK];
    const r0 = measure(0, two, '0 % optimal, two settings');
    const r0b = measure(0, three, '0 % optimal, three settings (D-127)');
    const r50 = measure(0.5, two, '50 % optimal');
    const r90 = measure(0.9, two, '90 % optimal');
    const r100 = measure(1, two, '100 % optimal');
    console.log(`R7.1-2 sizes at the cap:\n${sizes.join('\n')}`);
    expect(r0.before).toBeGreaterThan(200_000);
    expect(r0.after).toBeLessThan(40_000);
    expect(r0b.after).toBeLessThan(r0b.before / 2);
    // The optimal bests go once: at 90 and 100 % the answer is under half of what it was.
    for (const r of [r50, r90, r100]) expect(r.after).toBeLessThan(r.before / 2);
    expect(r100.after).toBeLessThan(170_000);
  });

  it('counts only each player’s 3 newest results, and leaves out rows that are not ten allowed answers (written straight to the database)', () => {
    const rows = [
      { player: 1, answer: OPT, steps: 5 },
      { player: 2, answer: OPT.map((a, i) => (i === 3 ? [1] : a)), steps: 1 }, // a too loose line
      { player: 3, answer: OPT.slice(1), steps: 1 }, // nine answers
      { player: 4, answer: 'x', steps: 1 },
      { player: 5, answer: OPT, steps: -1 }, // steps not a count
      { player: 6, answer: OPT, steps: null },
      { player: 7, answer: GREEDY, steps: 9 },
      { player: Number.NaN, answer: OPT, steps: 1 },
    ];
    const h = setHistogramOf({ ok: true, omitted: 2, rows });
    expect([h.count, h.scores]).toEqual([2, [{ score: SET_OPTIMUM, count: 1 }, { score: SET_GREEDY, count: 1 }]]);
    expect([h.omitted, h.drawn]).toEqual([2, rows.length]);
  });

  it('the memory store lists each hash’s 3 newest rows, newest first, and the omitted count past its cap', async () => {
    const store = new MemoryStore();
    for (let k = 0; k < 5; k++) store.seed(SET_KEY, hash(1), GREEDY, null, k);
    store.seed(SET_KEY, hash(2), OPT, null, 7);
    const all = await store.setAnswers(SET_KEY, null);
    expect(all.rows.map((r) => [r.player, r.steps])).toEqual([[1, 7], [2, 4], [2, 3], [2, 2]]);
    store.listAtMost = 2;
    expect(await store.setAnswers(SET_KEY, null)).toMatchObject({ omitted: 2 });
  });
});

describe('AC-67 and AC-19: the handler with its live store, against PGlite with 0001', () => {
  let rest: PgRest;
  const live = () => restStore({ url: 'https://auth.example.test', anonKey: 'anon-key', fetch: rest.fetch });

  beforeAll(async () => {
    rest = await PgRest.start();
  });
  beforeEach(async () => {
    rest.calls.length = 0;
    await rest.d.db.exec(`delete from ${S}.answers; delete from ${S}.counters where scope not in ('minute', 'day', 'day_bytes', 'answers', 'answers_bytes', 'class_answers', 'class_answers_bytes');`);
  });

  it('calls record_answer with the steps and moves null, then set_answers, by name, and returns the histogram', async () => {
    const r = await post(ok(), live());
    expect(r.status).toBe(200);
    expect(parse<SetPostAnswer>(r)).toMatchObject({ recorded: true, score: SET_OPTIMUM, count: 1, place: 1 });
    expect(rest.calls.map((c) => [c.url, c.body])).toEqual([
      ['https://auth.example.test/rest/v1/rpc/record_answer', { level_key: SET_KEY, player_hash: hash(1), answer: OPT, moves: null, steps: 700_000 }],
      ['https://auth.example.test/rest/v1/rpc/set_answers', { set_key: SET_KEY, max_rows: 5000 }],
    ]);
    const rows = await rest.d.su<{ steps: number; moves: number | null; answer: number[][] }>(`select steps::int as steps, moves, answer from ${S}.answers`);
    expect(rows).toEqual([{ steps: 700_000, moves: null, answer: OPT }]);
    // The same result again is no new row; a second player's lookahead counts.
    await post(ok(), live());
    const two = parse<SetPostAnswer>(await post(ok({ hash: hash(2), answer: LOOK, steps: 20_000 }), live()));
    expect([two.count, two.place, two.recorded]).toEqual([2, 2, true]);
    const get = parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}` }, live()));
    expect(get).toMatchObject({ count: 2, omitted: 0, drawn: 2 });
  });

  it('R5.1-4: the same ten settings with fewer steps are not called recorded; sent as a variant (a list ending with p.n) they are, and count', async () => {
    const P = (k: number) => RULE_PARAGRAPHS[k].scoring.words.length;
    expect(parse<SetPostAnswer>(await post(ok({ steps: 700_000 }), live()))).toMatchObject({ recorded: true, place: 1 });
    expect(parse<SetPostAnswer>(await post(ok({ hash: hash(2), steps: 650_000 }), live()))).toMatchObject({ recorded: true, place: 1 });
    // Player 1 again, the same answers at 500,000: the database keeps the row it has (700,000).
    const same = parse<SetPostAnswer>(await post(ok({ steps: 500_000 }), live()));
    expect(same).toMatchObject({ recorded: false, code: 'same', score: SET_OPTIMUM, steps: 500_000, place: null, count: 2 });
    expect(same.results).toEqual([]);
    expect(same.optimalSteps).toEqual([{ steps: 650_000, count: 1 }, { steps: 700_000, count: 1 }]);
    // The same settings, the first list ending with p.n: a new answer, scored the same, recorded with its steps.
    const variant = OPT.map((a, k) => (k === 0 ? [...a, P(0)] : a));
    const again = parse<SetPostAnswer>(await post(ok({ answer: variant, steps: 500_000 }), live()));
    expect(again).toMatchObject({ recorded: true, score: SET_OPTIMUM, steps: 500_000, place: 1, count: 2 });
    const get = parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}` }, live()));
    expect(get.optimalSteps).toEqual([{ steps: 500_000, count: 1 }, { steps: 650_000, count: 1 }]);
    // A better total is recorded as before (the nearest case the code got right).
    expect(parse<SetPostAnswer>(await post(ok({ hash: hash(3), answer: LOOK, steps: 1 }), live()))).toMatchObject({ recorded: true, place: 3 });
    // p.n anywhere else, or twice, is still not an answer.
    expect((await post(ok({ answer: OPT.map((a, k) => (k === 0 ? [...a, P(0), P(0)] : a)) }), live())).status).toBe(400);
    expect((await post(ok({ answer: OPT.map((a, k) => (k === 0 ? [P(0), ...a] : a)) }), live())).status).toBe(400);
  });

  it('returns the database’s limit (a 21st different result of one hash) as recorded: false', async () => {
    for (let k = 0; k < 20; k++) {
      const answer = OPT.map((a, i) => (i === 0 ? [k + 1] : a));
      await rest.d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves, steps) values ($1, $2, $3, md5($3::jsonb::text), null, 1)`, [SET_KEY, hash(1), JSON.stringify(answer)]);
    }
    expect(parse<SetPostAnswer>(await post(ok(), live()))).toMatchObject({ recorded: false, code: 'limit' });
  });

  it('the store’s two calls: the database’s refusal is passed on, and an answer that is not the contract is unavailable', async () => {
    const answering = (body: unknown) => restStore({ url: 'https://x.test', anonKey: 'k', fetch: (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch });
    expect(await answering({ ok: false, error: 'limit' }).recordSet(SET_KEY, hash(1), OPT, 5)).toEqual({ ok: false, error: 'limit' });
    expect(await answering({ ok: false, error: 'bad_input' }).setAnswers(SET_KEY, 5000)).toEqual({ ok: false, error: 'bad_input' });
    await expect(answering({ ok: true }).recordSet(SET_KEY, hash(1), OPT, 5)).rejects.toThrow('record_answer: not the contract');
    await expect(answering({ ok: true, omitted: 0 }).setAnswers(SET_KEY, 5000)).rejects.toThrow('set_answers: not the contract');
    await expect(answering({ ok: true, rows: [] }).setAnswers(SET_KEY, 5000)).rejects.toThrow('set_answers: not the contract');
    expect(await answering({ ok: true, omitted: 1, rows: [{ player: '2', answer: OPT, steps: null }, 'odd'] }).setAnswers(SET_KEY, 5000)).toEqual({ ok: true, omitted: 1, rows: [{ player: 2, answer: OPT, steps: null }] });
  });

  it('leaves out rows written straight to the database that are not ten allowed answers', async () => {
    const put = (h: string, a: unknown) => rest.d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves, steps) values ($1, $2, $3, md5($3::jsonb::text), null, 5)`, [SET_KEY, h, JSON.stringify(a)]);
    await put(hash(7), OPT.map((a, i) => (i === 5 ? [1] : a)));
    await put(hash(8), GREEDY);
    const b = parse<SetPostAnswer>(await post(ok(), live()));
    expect([b.count, b.drawn]).toEqual([2, 3]);
  });
});
