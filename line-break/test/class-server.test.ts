/**
 * AC-70 and AC-19 on the server: a class member's fields on `/api/answers` (the class code, the member hash and
 * `class_only`), every refusal of them, the class record and the class's histogram scored by the server (AC-20's rule:
 * rows that are not allowed settings are left out), `not_member`, the class's codes, S3-2's `class_recorded`, a GET with
 * `class=`, World 4's submission for a class; and the handler with its live store against PGlite with 0001 through the
 * PostgREST stand-in, so the function names, arguments and shapes of `record_class_answer` and `class_level_answers`
 * are checked.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handle, type ApiRequest } from '../src/server/api';
import type { AnswerStore, LevelReply, PostAnswer } from '../src/server/answers';
import type { SetHistogram, SetPostAnswer } from '../src/server/sets';
import { classOutcome, classPartOf, CLASS_CODE } from '../src/server/classes';
import { restStore } from '../src/server/store';
import { firstAnswerJson, httpAnswersApi, setSubmissionJson } from '../src/lib/answers-api';
import { LEVELS, solutionOf } from '../src/levels';
import { RULE_PARAGRAPHS, SET_KEY } from '../src/levels/world4';
import { greedy } from '../src/core/penalties';
import { MemoryStore } from './helpers/memory-store';
import { PgRest } from './pglite-rest';
import { hash, S, uid } from './db';

const L1 = LEVELS[0];
const OPT1 = solutionOf(L1).optimum.answer;
const GREEDY1 = solutionOf(L1).greedyAnswer;
const CODE = 'abcdefgh';
const SET_OPT = RULE_PARAGRAPHS.map((p) => [...p.optimalAnswer]);
// The greedy setting of the first paragraph with the others optimal: another allowed submission.
const SET_OTHER = SET_OPT.map((a, i) => (i === 0 ? [...(greedy(RULE_PARAGRAPHS[0].scoring) ?? a)] : a));

const call = (req: ApiRequest, store: AnswerStore) => handle(req, () => store);
const post = (body: unknown, store: AnswerStore) => call({ method: 'POST', path: '/api/answers', body: typeof body === 'string' ? body : JSON.stringify(body) }, store);
const parse = <T>(r: { body: string }) => JSON.parse(r.body) as T;
const base = (over: Record<string, unknown> = {}) => ({ key: L1.key, answer: [...OPT1], moves: 7, hash: hash(1), class_code: CODE, member_hash: hash(50), ...over });

describe('AC-70: the class fields of a request', () => {
  it('reads the class part and leaves the base fields', () => {
    expect(classPartOf({ class_code: CODE, member_hash: hash(1) }, ['answer', 'class_code', 'hash', 'key', 'member_hash', 'moves'])).toEqual({ part: { code: CODE, member: hash(1), only: false }, rest: ['answer', 'hash', 'key', 'moves'] });
    expect(classPartOf({ class_code: CODE, member_hash: hash(1), class_only: true }, ['class_code', 'class_only', 'member_hash'])).toEqual({ part: { code: CODE, member: hash(1), only: true }, rest: [] });
    expect(classPartOf({}, ['answer'])).toEqual({ part: null, rest: ['answer'] });
  });

  it.each([
    [{ class_code: CODE }, ['class_code'], 'fields'],
    [{ member_hash: hash(1) }, ['member_hash'], 'fields'],
    [{ class_only: true }, ['class_only'], 'fields'],
    [{ class_code: CODE, member_hash: hash(1), class_only: false }, ['class_code', 'class_only', 'member_hash'], 'fields'],
    [{ class_code: CODE, member_hash: hash(1), class_only: 'yes' }, ['class_code', 'class_only', 'member_hash'], 'fields'],
    [{ class_code: 'ABCDEFGH', member_hash: hash(1) }, ['class_code', 'member_hash'], 'bad_class'],
    [{ class_code: 'abcdefg0', member_hash: hash(1) }, ['class_code', 'member_hash'], 'bad_class'],
    [{ class_code: 'abcdefghj', member_hash: hash(1) }, ['class_code', 'member_hash'], 'bad_class'],
    [{ class_code: 12345678, member_hash: hash(1) }, ['class_code', 'member_hash'], 'bad_class'],
    [{ class_code: CODE, member_hash: 'F'.repeat(64) }, ['class_code', 'member_hash'], 'bad_member'],
    [{ class_code: CODE, member_hash: hash(1).slice(1) }, ['class_code', 'member_hash'], 'bad_member'],
  ])('refuses %j with %s', (raw, fields, error) => {
    expect(classPartOf(raw as Record<string, unknown>, fields as string[])).toEqual({ error });
  });

  it('the code pattern is section 5’s alphabet: no 0, 1, i, l or o', () => {
    for (const c of '01ilo') expect(CLASS_CODE.test(`abcdefg${c}`)).toBe(false);
    expect(CLASS_CODE.test('23456789')).toBe(true);
  });

  it('maps the class store’s codes (S3-2: ok, with added true or false, is recorded)', () => {
    expect(classOutcome({ ok: true, added: true })).toEqual({ recorded: true });
    expect(classOutcome({ ok: true, added: false })).toEqual({ recorded: true });
    for (const c of ['busy', 'full', 'limit', 'not_member']) expect(classOutcome({ ok: false, error: c })).toEqual({ recorded: false, code: c });
    expect(classOutcome({ ok: false, error: 'bad_input' })).toBeNull();
    expect(classOutcome({ ok: false, error: 'odd' })).toBe('unknown');
  });

  it('the page’s client sends the class fields only when asked, and class_only only when true', () => {
    const body = { key: L1.key, answer: [1], moves: 1, hash: hash(1) };
    expect(Object.keys(JSON.parse(firstAnswerJson(body)) as object).sort()).toEqual(['answer', 'hash', 'key', 'moves']);
    expect(JSON.parse(firstAnswerJson(body, { code: CODE, member: hash(2), only: false }))).toEqual({ ...body, class_code: CODE, member_hash: hash(2) });
    expect(JSON.parse(firstAnswerJson(body, { code: CODE, member: hash(2), only: true }))).toEqual({ ...body, class_code: CODE, member_hash: hash(2), class_only: true });
    const set = { key: SET_KEY, answer: [[1]], steps: 3, hash: hash(1) };
    expect(JSON.parse(setSubmissionJson(set, { code: CODE, member: hash(2), only: true }))).toEqual({ ...set, class_code: CODE, member_hash: hash(2), class_only: true });
  });

  it('the page’s client sends no credentials and no header but the content type, with the class fields too, and asks for the class on a GET', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{"count":0}', { status: 200 });
    }) as typeof fetch;
    const api = httpAnswersApi(f);
    await api.post({ key: L1.key, answer: [1], moves: 1, hash: hash(1) }, { code: CODE, member: hash(2), only: false });
    await api.get(L1.key, CODE);
    await api.getSet(SET_KEY, CODE);
    await api.submitSet({ key: SET_KEY, answer: [[1]], steps: 1, hash: hash(1) }, { code: CODE, member: hash(2), only: true });
    expect(calls.map((c) => c.url)).toEqual(['/api/answers', `/api/answers?level=${encodeURIComponent(L1.key)}&class=${CODE}`, `/api/answers?level=${encodeURIComponent(SET_KEY)}&class=${CODE}`, '/api/answers']);
    for (const c of calls) {
      expect(c.init.credentials).toBe('omit');
      const headers = new Headers(c.init.headers);
      expect([...headers.keys()].filter((k) => k !== 'content-type')).toEqual([]);
    }
  });
});

describe('AC-70: POST /api/answers for a class member, with a fake store', () => {
  let store: MemoryStore;
  beforeEach(() => {
    store = new MemoryStore();
    store.join(CODE, hash(50));
    store.join(CODE, hash(51));
  });

  it('records the answer for everyone and for the class, and returns both histograms', async () => {
    store.seed(`class:${CODE}:${L1.key}`, hash(51), [...GREEDY1], 9);
    const r = await post(base(), store);
    expect(r.status).toBe(200);
    const b = parse<PostAnswer>(r);
    expect(b).toMatchObject({ recorded: true, class_recorded: true, score: 85 });
    expect(b.class).toMatchObject({ count: 2, scores: [{ score: 85, count: 1 }, { score: 179, count: 1 }] });
    expect(store.calls).toEqual([`record ${L1.key}`, `record class ${CODE} ${L1.key}`, `read ${L1.key}`, `read class:${CODE}:${L1.key}`]);
    // the same answer again: recorded (added false) in both, nothing added
    expect(parse<PostAnswer>(await post(base(), store))).toMatchObject({ recorded: true, class_recorded: true });
    expect(store.rows.filter((x) => x.key === `class:${CODE}:${L1.key}`)).toHaveLength(2);
  });

  it('class_only: only the class record is made; recorded is false with no code', async () => {
    const b = parse<PostAnswer>(await post(base({ class_only: true }), store));
    expect(b).toMatchObject({ recorded: false, class_recorded: true, score: 85 });
    expect(b.code).toBeUndefined();
    expect(store.calls).toEqual([`record class ${CODE} ${L1.key}`, `read ${L1.key}`, `read class:${CODE}:${L1.key}`]);
    expect(store.rows.map((x) => x.key)).toEqual([`class:${CODE}:${L1.key}`]);
  });

  it('a request without the class fields makes no class record (the nearest case)', async () => {
    const { class_code: _c, member_hash: _m, ...plain } = base();
    void _c;
    void _m;
    const b = parse<PostAnswer>(await post(plain, store));
    expect(b.class_recorded).toBeUndefined();
    expect(b.class).toBeUndefined();
    expect(store.calls).toEqual([`record ${L1.key}`, `read ${L1.key}`]);
  });

  it('not_member: the class record is refused, no class histogram is read, everyone’s still is', async () => {
    const b = parse<PostAnswer>(await post(base({ member_hash: hash(99) }), store));
    expect(b).toMatchObject({ recorded: true, class_recorded: false, class_code: 'not_member', class: null });
    expect(store.calls).not.toContain(`read class:${CODE}:${L1.key}`);
    store.dropClass(CODE);
    expect(parse<PostAnswer>(await post(base({ hash: hash(2) }), store))).toMatchObject({ class_code: 'not_member', class: null });
  });

  it.each(['busy', 'full', 'limit'])('the class’s %s: class_recorded false with its code, the class histogram still drawn', async (code) => {
    store.refuseClass = code;
    expect(parse<PostAnswer>(await post(base(), store))).toMatchObject({ recorded: true, class_recorded: false, class_code: code, class: { count: 0 } });
  });

  it('a 21st different answer of one member on one key is limit (the class store’s own rule)', async () => {
    for (let k = 0; k < 20; k++) store.seed(`class:${CODE}:${L1.key}`, hash(50), [k + 1], 1);
    expect(parse<PostAnswer>(await post(base(), store))).toMatchObject({ class_recorded: false, class_code: 'limit' });
  });

  it('the class histogram holds only settings the server scored allowed (AC-20)', async () => {
    store.seed(`class:${CODE}:${L1.key}`, hash(51), [1, 2, 3], 3); // overfull
    store.seed(`class:${CODE}:${L1.key}`, hash(52), [99999], 3); // out of range
    const b = parse<PostAnswer>(await post(base(), store));
    expect(b.class).toMatchObject({ count: 1, scores: [{ score: 85, count: 1 }], drawn: 3 });
  });

  it('refuses bad class fields with 400 before any database call', async () => {
    for (const bad of [base({ class_code: 'ABCDEFGH' }), base({ member_hash: 'x' }), base({ class_only: false }), { ...base(), member_hash: undefined }, base({ class_only: true, class_code: undefined })]) {
      const r = await post(bad, store);
      expect(r.status).toBe(400);
    }
    expect(store.calls).toEqual([]);
  });

  it('refuses a score field and an unknown field beside the class fields, as AC-19 does', async () => {
    expect(parse<{ error: string }>(await post(base({ score: 1 }), store))).toEqual({ error: 'score_not_allowed' });
    expect(parse<{ error: string }>(await post(base({ nickname: 'x' }), store))).toEqual({ error: 'fields' });
  });

  it('the database’s bad_input for the class is a 400; an answer that is not the contract is a 503', async () => {
    const odd = (error: string): AnswerStore => {
      const s = new MemoryStore();
      return { record: s.record.bind(s), levelAnswers: s.levelAnswers.bind(s), recordSet: s.recordSet.bind(s), setAnswers: s.setAnswers.bind(s), recordClass: async () => ({ ok: false, error }), classLevelAnswers: s.classLevelAnswers.bind(s), classSetAnswers: s.classSetAnswers.bind(s) };
    };
    expect((await post(base(), odd('bad_input'))).status).toBe(400);
    expect((await post(base(), odd('odd'))).status).toBe(503);
    const unread: AnswerStore = { ...odd('x'), recordClass: async () => ({ ok: true, added: true }), classLevelAnswers: async () => ({ ok: false, error: 'bad_input' }) };
    expect((await post(base(), unread)).status).toBe(503);
  });

  it('a class deleted between the record and the read: class null', async () => {
    const s: AnswerStore = { ...store, record: store.record.bind(store), levelAnswers: store.levelAnswers.bind(store), recordSet: store.recordSet.bind(store), setAnswers: store.setAnswers.bind(store), recordClass: async () => ({ ok: true, added: true }), classLevelAnswers: async () => ({ ok: false, error: 'not_found' }), classSetAnswers: store.classSetAnswers.bind(store) };
    expect(parse<PostAnswer>(await post(base(), s))).toMatchObject({ class_recorded: true, class: null });
  });

  it('World 4: a submission for the class, class_only, and the class’s set histogram', async () => {
    const body = { key: SET_KEY, answer: SET_OPT, steps: 700_000, hash: hash(1), class_code: CODE, member_hash: hash(50) };
    const b = parse<SetPostAnswer>(await post(body, store));
    expect(b).toMatchObject({ kind: 'set', recorded: true, class_recorded: true, class: { kind: 'set', count: 1 } });
    const only = parse<SetPostAnswer>(await post({ ...body, answer: SET_OTHER, steps: 600_000, class_only: true }, store));
    expect(only).toMatchObject({ recorded: false, class_recorded: true, class: { count: 1, results: [{ steps: 700_000 }] } });
    expect(store.rows.filter((x) => x.key === SET_KEY)).toHaveLength(1);
    expect(store.rows.filter((x) => x.key === `class:${CODE}:${SET_KEY}`)).toHaveLength(2);
    expect(parse<SetPostAnswer>(await post({ ...body, member_hash: hash(99) }, store))).toMatchObject({ class_code: 'not_member', class: null });
  });
});

describe('D-154: the same ten settings in the class with fewer steps (D-135 for the class)', () => {
  it('the class says same for ten settings it holds, with the steps first sent kept; the variant ending a list with p.n is recorded', async () => {
    const store = new MemoryStore();
    store.addClass(CODE);
    store.join(CODE, hash(50));
    const body = { key: SET_KEY, answer: SET_OPT, steps: 700_000, hash: hash(1), class_code: CODE, member_hash: hash(50) };
    expect(parse<SetPostAnswer>(await post(body, store))).toMatchObject({ recorded: true, class_recorded: true });
    const again = parse<SetPostAnswer>(await post({ ...body, steps: 500_000, class_only: true }, store));
    expect(again).toMatchObject({ recorded: false, class_recorded: false, class_code: 'same', class: { results: [{ steps: 700_000 }] } });
    const variant = SET_OPT.map((a, i) => (i === 0 ? [...a, RULE_PARAGRAPHS[0].scoring.words.length] : a));
    const next = parse<SetPostAnswer>(await post({ ...body, answer: variant, steps: 500_000, class_only: true }, store));
    expect(next).toMatchObject({ class_recorded: true, class: { count: 1, results: [{ total: next.score, steps: 500_000 }] } });
    expect(next.class_code).toBeUndefined();
  });

  it('a level’s first answer sent again stays S3-2’s: recorded, with no code', () => {
    expect(classOutcome({ ok: true, added: false })).toEqual({ recorded: true });
    expect(classOutcome({ ok: true, added: false }, true)).toEqual({ recorded: false, code: 'same' });
    expect(classOutcome({ ok: true, added: true }, true)).toEqual({ recorded: true });
  });
});

describe('AC-70: GET /api/answers with class=', () => {
  it('adds the class histogram, or class null with not_found; refuses a bad code and a second class', async () => {
    const store = new MemoryStore();
    store.join(CODE, hash(50));
    store.seed(`class:${CODE}:${L1.key}`, hash(50), [...OPT1], 7);
    store.seed(L1.key, hash(1), [...GREEDY1], 9);
    const r = parse<LevelReply>(await call({ method: 'GET', path: `/api/answers?level=${L1.key}&class=${CODE}` }, store));
    expect(r).toMatchObject({ count: 1, scores: [{ score: 179, count: 1 }], class: { count: 1, scores: [{ score: 85, count: 1 }] } });
    expect(parse<LevelReply>(await call({ method: 'GET', path: `/api/answers?level=${L1.key}&class=zzzzzzzz` }, store))).toMatchObject({ class: null, class_code: 'not_found', count: 1 });
    expect((await call({ method: 'GET', path: `/api/answers?level=${L1.key}&class=ABC` }, store)).status).toBe(400);
    expect((await call({ method: 'GET', path: `/api/answers?level=${L1.key}&class=${CODE}&class=${CODE}` }, store)).status).toBe(400);
    expect((await call({ method: 'GET', path: `/api/answers?level=${L1.key}&nick=${CODE}` }, store)).status).toBe(400);
    // without class=, no class field (the nearest case)
    expect(parse<LevelReply>(await call({ method: 'GET', path: `/api/answers?level=${L1.key}` }, store)).class).toBeUndefined();
    const set = parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}&class=${CODE}` }, store));
    expect(set).toMatchObject({ kind: 'set', class: { kind: 'set', count: 0 } });
    expect(parse<SetHistogram>(await call({ method: 'GET', path: `/api/answers?level=${SET_KEY}&class=zzzzzzzz` }, store))).toMatchObject({ class: null, class_code: 'not_found' });
  });
});

describe('AC-70: the handler with its live store against PGlite with 0001', () => {
  let rest: PgRest;
  let code: string;
  const live = () => restStore({ url: 'https://auth.example.test', anonKey: 'anon-key', fetch: rest.fetch });

  beforeAll(async () => {
    rest = await PgRest.start();
    await rest.d.addUser(uid(1));
  });
  beforeEach(async () => {
    rest.calls.length = 0;
    await rest.d.db.exec(`delete from ${S}.answers; delete from ${S}.classes; update ${S}.counters set n = 0;`);
    const made = await rest.d.rpc<{ code: string }>(uid(1), 'create_class', ['Period 3']);
    code = made.code;
    expect(await rest.d.rpc(null, 'join_class', [code, hash(50), 5, 41])).toEqual({ ok: true, adjective: 5, noun: 41 });
    expect(await rest.d.rpc(null, 'join_class', [code, hash(51), 6, 41])).toMatchObject({ ok: true });
  });

  it('calls record_class_answer and class_level_answers by name, with the anon key, and returns the class’s histogram', async () => {
    const r = parse<PostAnswer>(await post(base({ class_code: code }), live()));
    expect(r).toMatchObject({ recorded: true, class_recorded: true, class: { count: 1, scores: [{ score: 85, count: 1 }] } });
    expect(rest.calls.map((c) => [c.url.replace('https://auth.example.test/rest/v1/rpc/', ''), c.body])).toEqual([
      ['record_answer', { level_key: L1.key, player_hash: hash(1), answer: OPT1, moves: 7, steps: null }],
      ['record_class_answer', { code, member_hash: hash(50), level_key: L1.key, answer: OPT1, moves: 7, steps: null }],
      ['level_answers', { level_key: L1.key, max_entries: null }],
      ['class_level_answers', { code, level_key: L1.key, max_entries: null }],
    ]);
    for (const c of rest.calls) expect(c.headers).toMatchObject({ apikey: 'anon-key', authorization: 'Bearer anon-key' });
    const rows = await rest.d.su<{ level_key: string; answer: number[]; moves: number }>(`select level_key, answer, moves from ${S}.class_answers`);
    expect(rows).toEqual([{ level_key: L1.key, answer: OPT1, moves: 7 }]);
    // class_only from the second member: one more class row, no answers row
    const only = parse<PostAnswer>(await post(base({ class_code: code, member_hash: hash(51), hash: hash(2), answer: [...GREEDY1], moves: 9, class_only: true }), live()));
    expect(only).toMatchObject({ recorded: false, class_recorded: true, class: { count: 2 } });
    expect((await rest.d.su(`select 1 from ${S}.answers`)).length).toBe(1);
    // the GET with the class
    const g = parse<LevelReply>(await call({ method: 'GET', path: `/api/answers?level=${L1.key}&class=${code}` }, live()));
    expect(g.class).toMatchObject({ count: 2, scores: [{ score: 85, count: 1 }, { score: 179, count: 1 }] });
  });

  it('after leave_class, remove_member and the class deleted, the answer is not_member and nothing is added', async () => {
    await rest.d.rpc(null, 'leave_class', [code, hash(50)]);
    expect(parse<PostAnswer>(await post(base({ class_code: code }), live()))).toMatchObject({ class_recorded: false, class_code: 'not_member', class: null });
    const [m] = await rest.d.su<{ id: string }>(`select id from ${S}.class_members where member_hash = $1`, [hash(51)]);
    await rest.d.rpc(uid(1), 'remove_member', [m.id]);
    expect(parse<PostAnswer>(await post(base({ class_code: code, member_hash: hash(51) }), live()))).toMatchObject({ class_code: 'not_member' });
    expect((await rest.d.su(`select 1 from ${S}.class_answers`)).length).toBe(0);
    await rest.d.db.exec(`delete from ${S}.classes`);
    expect(parse<LevelReply>(await call({ method: 'GET', path: `/api/answers?level=${L1.key}&class=${code}` }, live()))).toMatchObject({ class: null, class_code: 'not_found' });
  });

  it('World 4 for the class through the live store: class_level_answers’ set branch', async () => {
    const body = { key: SET_KEY, answer: SET_OPT, steps: 700_000, hash: hash(1), class_code: code, member_hash: hash(50) };
    const b = parse<SetPostAnswer>(await post(body, live()));
    expect(b).toMatchObject({ recorded: true, class_recorded: true, class: { kind: 'set', count: 1, results: [{ steps: 700_000, count: 1 }] } });
    const rows = await rest.d.su<{ steps: string; moves: number | null }>(`select steps, moves from ${S}.class_answers`);
    expect(rows.map((r) => [Number(r.steps), r.moves])).toEqual([[700_000, null]]);
    // D-154: the same ten settings again are `same` in the class; their variant is stored with the fewer steps.
    expect(parse<SetPostAnswer>(await post({ ...body, steps: 500_000, class_only: true }, live()))).toMatchObject({ class_recorded: false, class_code: 'same' });
    const variant = SET_OPT.map((a, i) => (i === 0 ? [...a, RULE_PARAGRAPHS[0].scoring.words.length] : a));
    expect(parse<SetPostAnswer>(await post({ ...body, answer: variant, steps: 500_000, class_only: true }, live()))).toMatchObject({ class_recorded: true, class: { count: 1, results: [{ steps: 500_000, count: 1 }] } });
  });
});
