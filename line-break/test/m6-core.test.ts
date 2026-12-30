// @vitest-environment node
/**
 * Milestone 6's modules outside the page:
 * - AC-69: the nickname lists (64 adjectives and 64 nouns, their lengths, the written list of excluded words), the
 *   member hash, the class note on the device (it follows the person, AC-50), and a member's calls with the public key
 *   only, against PGlite with 0001 (class_info, join_class, leave_class).
 * - AC-68 and AC-71: the instructor's calls through supabase-js against PGlite (row level security, onAuth's token
 *   always and nothing without one, D-99), the results table computed from the breaks, and the CSV with formulas
 *   escaped.
 * - AC-72 and AC-73: the share text (no break position, no word of the paragraph) and the picture's drawing.
 * - AC-74: sound off by default and no audio context while off; each sound at most 300 ms.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADJECTIVES, EXCLUDED, MAX_WORD_LETTERS, NOUNS, nicknameOf, randomPair } from '../src/core/nicknames';
import { ClassKeeper, CLASS_KEY, classKey, memberHash, parseNote } from '../src/lib/class-store';
import { playerHash } from '../src/lib/device';
import type { Cloud } from '../src/lib/cloud';
import { httpClassApi } from '../src/lib/class-api';
import { membersOf, supabaseTeach, type TeachClient } from '../src/lib/teach-api';
import { AccountError } from '../src/lib/account-api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { cellText, classTable, csvField, levelCell, tableCsv, toCsv, worldFourCell } from '../src/core/class-table';
import { fullnessOf, levelLink, pictureName, RULES_LINK, shareText, type ShareFacts } from '../src/core/share';
import { drawPicture, PICTURE_HEIGHT, PICTURE_WIDTH, type Paint } from '../src/ui/share';
import { MAX_SOUND_S, Sound, SOUND_KEY, SOUNDS, soundLength, type AudioMaker, type SoundName } from '../src/lib/sound';
import { LEVELS, levelById, solutionOf } from '../src/levels';
import { linesOf } from '../src/core/model';
import { RULE_PARAGRAPHS, SET_KEY, SET_OPTIMUM } from '../src/levels/world4';
import { setTotal } from '../src/server/sets';
import { DataApi, tokenFor } from './pglite-data';
import { PgRest } from './pglite-rest';
import { hash, S, uid } from './db';

class MemStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
}

/** The part of Cloud the keeper listens to: who is signed in, and a 'person' event. */
function fakeCloud() {
  let who: string | null = null;
  let known = false;
  const ls = new Set<(e: string) => void>();
  const cloud = {
    person: () => (who ? { id: who, email: null } : null),
    isKnown: () => known,
    on: (f: (e: string) => void) => {
      ls.add(f);
      return () => ls.delete(f);
    },
  } as unknown as Cloud;
  return {
    cloud,
    set(id: string | null) {
      who = id;
      known = true;
      for (const f of ls) f('person');
    },
    /** The first sign-in state arrives, and it is nobody. */
    nobody() {
      known = true;
      for (const f of ls) f('known');
    },
  };
}

const W1 = levelById('w1-01')!;
const OPT1 = solutionOf(W1).optimum.answer;
const GREEDY1 = solutionOf(W1).greedyAnswer;

describe('AC-69: the nickname lists', () => {
  it('has 64 different adjectives and 64 different nouns, lower-case letters only, 2 to 8 letters each', () => {
    for (const list of [ADJECTIVES, NOUNS]) {
      expect(list).toHaveLength(64);
      expect(new Set(list).size).toBe(64);
      for (const w of list) {
        expect(w).toMatch(/^[a-z]+$/);
        expect(w.length).toBeGreaterThanOrEqual(2);
        expect(w.length).toBeLessThanOrEqual(MAX_WORD_LETTERS);
      }
    }
  });

  it('holds no word of the written list of excluded words, in either list', () => {
    expect(EXCLUDED.length).toBeGreaterThan(50);
    for (const w of [...ADJECTIVES, ...NOUNS]) expect(EXCLUDED).not.toContain(w);
    // the check itself catches one (another form of the same input: a word that is excluded)
    expect([...ADJECTIVES, 'ugly'].some((w) => EXCLUDED.includes(w))).toBe(true);
  });

  it('writes a nickname from two word numbers, and nothing for numbers outside the lists', () => {
    expect(nicknameOf(1, 41)).toBe(`${ADJECTIVES[1][0].toUpperCase()}${ADJECTIVES[1].slice(1)} ${NOUNS[41][0].toUpperCase()}${NOUNS[41].slice(1)}`);
    expect(nicknameOf(63, 63)).not.toBeNull();
    expect(nicknameOf(64, 0)).toBeNull();
    expect(nicknameOf(0, -1)).toBeNull();
    expect(nicknameOf(1.5, 0)).toBeNull();
  });

  it('draws a pair at random, never one it is told is taken, and finds the last free pair', () => {
    let x = 0;
    const seq = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    const p = randomPair(seq);
    expect(p.adjective).toBeGreaterThanOrEqual(0);
    expect(p.noun).toBeLessThan(64);
    expect(randomPair(() => 0, [{ adjective: 0, noun: 0 }])).toEqual({ adjective: 0, noun: 1 });
    const all = Array.from({ length: 64 * 64 - 1 }, (_, k) => ({ adjective: Math.floor(k / 64), noun: k % 64 }));
    expect(randomPair(seq, all)).toEqual({ adjective: 63, noun: 63 });
  });
});

describe('AC-69: the class this browser joined', () => {
  const NOTE = { code: 'abcdefgh', name: 'Period 3', adjective: 2, noun: 3, hash: hash(7) };

  it('the member hash is SHA-256 of the device id, a colon and the code', () => {
    expect(memberHash('d'.repeat(32), 'abcdefgh')).toBe(playerHash('d'.repeat(32), 'abcdefgh'));
    expect(memberHash('d'.repeat(32), 'abcdefgh')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps one class with its first answers and its best World 4 result, and reads only notes of the right shape', () => {
    const storage = new MemStorage();
    const { cloud } = fakeCloud();
    const k = new ClassKeeper(() => storage as unknown as Storage, cloud);
    expect(k.current()).toBeNull();
    k.join(NOTE);
    expect(k.current()).toEqual({ ...NOTE, levels: {} });
    k.setFirst('abcdefgh', W1.key, OPT1, 7);
    k.setFirst('abcdefgh', W1.key, GREEDY1, 9); // a later setting changes nothing
    expect(k.first(W1.key)).toEqual({ answer: OPT1, moves: 7, state: 'pending' });
    k.markFirst('abcdefgh', W1.key, { answer: GREEDY1, moves: 9, state: 'pending' }, 'recorded'); // not the stored one
    expect(k.first(W1.key)?.state).toBe('pending');
    k.markFirst('abcdefgh', W1.key, { answer: OPT1, moves: 7, state: 'pending' }, 'refused', 'full');
    expect(k.first(W1.key)).toEqual({ answer: OPT1, moves: 7, state: 'refused', code: 'full' });
    k.setBest('abcdefgh', { key: SET_KEY, total: 5, steps: 6 });
    expect(k.best(SET_KEY)).toEqual({ key: SET_KEY, total: 5, steps: 6 });
    expect(k.best('w4-set.00000000')).toBeNull();
    k.setFirst('zzzzzzzz', 'w1-02.x', [1], 1); // another class's code changes nothing
    expect(Object.keys(k.current()?.levels ?? {})).toEqual([W1.key]);
    k.forget('zzzzzzzz');
    expect(k.current()).not.toBeNull();
    k.forget('abcdefgh', 'left');
    expect(k.current()).toBeNull();
    expect(k.farewell()).toBe('left');
    expect(storage.map.has(CLASS_KEY)).toBe(false);
    for (const bad of ['', 'x', '{}', JSON.stringify({ ...NOTE, code: 'ABCDEFGH' }), JSON.stringify({ ...NOTE, hash: 'x' }), JSON.stringify({ ...NOTE, adjective: 64 })]) expect(parseNote(bad)).toBeNull();
    expect(parseNote(JSON.stringify({ ...NOTE, levels: { a: { answer: [0], moves: 1, state: 'pending' }, b: { answer: [1], moves: 1, state: 'odd' } } }))?.levels).toEqual({});
  });

  it('follows the person (AC-50): moves into a person at sign-in, and is forgotten on this browser when they go', () => {
    const storage = new MemStorage();
    const c = fakeCloud();
    const k = new ClassKeeper(() => storage as unknown as Storage, c.cloud);
    k.join(NOTE);
    c.set('A');
    expect(k.current()?.code).toBe('abcdefgh');
    expect(storage.map.has(CLASS_KEY)).toBe(false);
    expect(storage.map.has(classKey('A'))).toBe(true);
    c.set(null);
    expect(k.current()).toBeNull();
    expect(k.farewell()).toBeNull();
    expect(storage.map.size).toBe(0);
    // A to B: nothing of A's class reaches B
    c.set('A');
    k.join(NOTE);
    c.set('B');
    expect(k.current()).toBeNull();
    expect([...storage.map.keys()]).toEqual([]);
    // a person who already keeps a class keeps theirs; the signed-out one stays, the signed-out visitor's (R6.1-2 (b))
    c.set(null);
    k.join({ ...NOTE, code: 'zzzzzzzz' });
    storage.setItem(classKey('C'), JSON.stringify({ ...NOTE, levels: {} }));
    c.set('C');
    expect(k.current()?.code).toBe('abcdefgh');
    expect(JSON.parse(storage.map.get(CLASS_KEY) ?? 'null').code).toBe('zzzzzzzz');
    expect(k.isKey(classKey('C'))).toBe(true);
    expect(k.isKey(CLASS_KEY)).toBe(false);
    expect(k.isKey(null)).toBe(true);
  });

  it('R6.1-7: markFirst changes only the pending first answer with the same breaks and moves', () => {
    const storage = new MemStorage();
    const k = new ClassKeeper(() => storage as unknown as Storage, fakeCloud().cloud);
    k.join(NOTE);
    k.setFirst('abcdefgh', 'w1-01.k', [3, 6], 5);
    // A late answer about another setting with the same breaks and other moves: the stored one stays pending.
    k.markFirst('abcdefgh', 'w1-01.k', { answer: [3, 6], moves: 6, state: 'pending' }, 'recorded');
    expect(k.first('w1-01.k')?.state).toBe('pending');
    k.markFirst('abcdefgh', 'w1-01.k', { answer: [3, 7], moves: 5, state: 'pending' }, 'recorded');
    expect(k.first('w1-01.k')?.state).toBe('pending');
    k.markFirst('abcdefgh', 'w1-01.k', { answer: [3, 6], moves: 5, state: 'pending' }, 'refused', 'full');
    expect(k.first('w1-01.k')).toEqual({ answer: [3, 6], moves: 5, state: 'refused', code: 'full' });
    // Once settled, a later answer about it changes nothing.
    k.markFirst('abcdefgh', 'w1-01.k', { answer: [3, 6], moves: 5, state: 'pending' }, 'recorded');
    expect(k.first('w1-01.k')?.state).toBe('refused');
  });

  it('R6.1-2 and R6.2-1: a first state of nobody removes nothing; a sign-in of another person removes their note and renews the id; a join renews first while another’s note is held', () => {
    const storage = new MemStorage();
    const other = JSON.stringify({ ...NOTE, levels: {} });
    storage.setItem(classKey('A'), other);
    let renewed = 0;
    const c = fakeCloud();
    const k = new ClassKeeper(() => storage as unknown as Storage, c.cloud, () => void renewed++);
    // Nobody at the first state: A's session may only be unreadable now (R6.2-1). Nothing is removed or renewed.
    c.nobody();
    expect(storage.map.get(classKey('A'))).toBe(other);
    expect(renewed).toBe(0);
    // A signed-out join while A's note is held: a new id first; the note stays.
    k.renewBeforeJoin();
    expect(renewed).toBe(1);
    expect(storage.map.get(classKey('A'))).toBe(other);
    // B signs in: A's note goes, with a new id (R6.1-2).
    c.set('B');
    expect(storage.map.has(classKey('A'))).toBe(false);
    expect(k.current()).toBeNull();
    expect(renewed).toBe(2);
    // Nothing of anyone else's: a join renews nothing.
    k.renewBeforeJoin();
    expect(renewed).toBe(2);
    // A's own note at A's sign-in is kept, with no renewal.
    c.set(null);
    storage.setItem(classKey('A'), other);
    const c2 = fakeCloud();
    let renewed2 = 0;
    const k2 = new ClassKeeper(() => storage as unknown as Storage, c2.cloud, () => void renewed2++);
    c2.nobody();
    c2.set('A');
    expect(k2.current()?.code).toBe('abcdefgh');
    expect(renewed2).toBe(0);
  });

  it('R6.1-5: a write storage refused is read before the older stored note, and so is a refused removal', () => {
    const storage = new MemStorage();
    const k = new ClassKeeper(() => storage as unknown as Storage, fakeCloud().cloud);
    k.join(NOTE);
    const set = storage.setItem.bind(storage);
    const remove = storage.removeItem.bind(storage);
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    k.setFirst('abcdefgh', 'w1-01.k', [3, 6], 5);
    expect(k.first('w1-01.k')?.state).toBe('pending');
    storage.removeItem = () => {
      throw new Error('blocked');
    };
    k.forget('abcdefgh', 'left');
    expect(k.current()).toBeNull();
    storage.setItem = set;
    storage.removeItem = remove;
  });

  it('keeps the note for the page while storage throws', () => {
    const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    const k = new ClassKeeper(() => throwing as unknown as Storage, fakeCloud().cloud);
    k.join(NOTE);
    expect(k.current()?.name).toBe('Period 3');
    k.forget('abcdefgh');
    expect(k.current()).toBeNull();
  });
});

describe('AC-69: a member’s calls, with the public key only, against PGlite with 0001', () => {
  let rest: PgRest;
  let code: string;
  const api = () => httpClassApi({ url: 'https://auth.example.test', anonKey: 'anon-key' }, rest.fetch);
  beforeAll(async () => {
    rest = await PgRest.start();
    await rest.d.addUser(uid(1));
  });
  beforeEach(async () => {
    await rest.d.db.exec(`delete from ${S}.classes`);
    rest.calls.length = 0;
    code = (await rest.d.rpc<{ code: string }>(uid(1), 'create_class', ['Period 3'])).code;
  });

  it('reads the name, joins with the stored pair, refuses a taken nickname, leaves; every call is the anon key’s', async () => {
    expect(await api().info(code)).toEqual({ kind: 'ok', value: { name: 'Period 3' } });
    expect(await api().join(code, hash(1), 5, 6)).toEqual({ kind: 'ok', value: { adjective: 5, noun: 6 } });
    // a repeat by the same hash keeps the pair stored first
    expect(await api().join(code, hash(1), 9, 9)).toEqual({ kind: 'ok', value: { adjective: 5, noun: 6 } });
    expect(await api().join(code, hash(2), 5, 6)).toEqual({ kind: 'error', code: 'name_taken' });
    expect(await api().leave(code, hash(1))).toEqual({ kind: 'ok', value: {} });
    expect(await api().leave(code, hash(1))).toEqual({ kind: 'error', code: 'not_found' });
    expect(await api().info('zzzzzzzz')).toEqual({ kind: 'error', code: 'not_found' });
    for (const c of rest.calls) {
      expect(c.headers).toMatchObject({ apikey: 'anon-key', authorization: 'Bearer anon-key', 'content-profile': S });
      expect(c.url).toMatch(/^https:\/\/auth\.example\.test\/rest\/v1\/rpc\/(class_info|join_class|leave_class)$/);
    }
  });

  it('a full class says full', async () => {
    const [{ id }] = await rest.d.su<{ id: string }>(`select id from ${S}.classes where code = $1`, [code]);
    for (let i = 0; i < 200; i++) await rest.d.su(`insert into ${S}.class_members (class_id, member_hash, adjective, noun) values ($1, $2, $3, $4)`, [id, hash(1000 + i), Math.floor(i / 64), i % 64]);
    expect(await api().join(code, hash(3), 63, 63)).toEqual({ kind: 'error', code: 'full' });
  });

  it('is preview without the Supabase values, and unavailable for a failure, another status or an answer that is not the contract', async () => {
    expect(await httpClassApi(null).info(code)).toEqual({ kind: 'preview' });
    rest.down = true;
    expect(await api().info(code)).toEqual({ kind: 'unavailable' });
    rest.down = false;
    const odd = (body: string, status = 200) => httpClassApi({ url: 'https://x.test/', anonKey: 'k' }, (async () => new Response(body, { status })) as typeof fetch);
    expect(await odd('{}', 500).info(code)).toEqual({ kind: 'unavailable' });
    expect(await odd('[1]').info(code)).toEqual({ kind: 'unavailable' });
    expect(await odd('{"ok":true}').info(code)).toEqual({ kind: 'unavailable' });
    expect(await odd('{"ok":true,"adjective":64,"noun":1}').join(code, hash(1), 1, 1)).toEqual({ kind: 'unavailable' });
    expect(await odd('{"ok":false}').info(code)).toEqual({ kind: 'unavailable' });
    expect(await odd('not json').info(code)).toEqual({ kind: 'unavailable' });
    const slow = httpClassApi({ url: 'https://x.test', anonKey: 'k' }, ((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))) as typeof fetch, 10);
    expect(await slow.info(code)).toEqual({ kind: 'unavailable' });
  });

  it('sends no credentials and no session token, even when a session exists in the page', async () => {
    const seen: RequestInit[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      seen.push(init);
      return new Response('{"ok":true,"name":"x"}', { status: 200 });
    }) as typeof fetch;
    await httpClassApi({ url: 'https://x.test', anonKey: 'anon' }, f).info(code);
    expect(seen[0].credentials).toBe('omit');
    expect((seen[0].headers as Record<string, string>).authorization).toBe('Bearer anon');
  });
});

describe('AC-68 and AC-71: the instructor’s calls through supabase-js against PGlite', () => {
  const A = uid(0xd1);
  const B = uid(0xd2);
  let rest: DataApi;
  const client = (stored: string | null) =>
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: rest.fetch(), headers: stored ? { Authorization: `Bearer ${tokenFor(stored)}` } : {} },
    }) as unknown as TeachClient;
  beforeAll(async () => {
    rest = await DataApi.start();
    await rest.d.addUser(A);
    await rest.d.addUser(B);
  });
  beforeEach(async () => {
    await rest.d.db.exec(`delete from ${S}.classes`);
    rest.seen.length = 0;
  });

  it('makes, lists, reads the results of, removes a member from and deletes a class; another person sees none of it', async () => {
    const mine = supabaseTeach(client(null), () => tokenFor(A));
    expect(await mine.list()).toEqual([]);
    const made = await mine.create('  Period 3 ');
    if (typeof made === 'string') throw new Error(made);
    expect(made.code).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/);
    expect(await mine.create('')).toBe('bad_name');
    expect(await mine.create('x'.repeat(61))).toBe('bad_name');
    const list = await mine.list();
    expect(list.map((c) => [c.id, c.code, c.name])).toEqual([[made.id, made.code, 'Period 3']]);
    await rest.d.rpc(null, 'join_class', [made.code, hash(1), 5, 6]);
    await rest.d.rpc(null, 'record_class_answer', [made.code, hash(1), W1.key, JSON.stringify(OPT1), 7, null]);
    const r = await mine.results(made.id);
    if (r === 'not_found') throw new Error('not found');
    expect(r.name).toBe('Period 3');
    expect(r.members).toHaveLength(1);
    expect(r.members[0]).toMatchObject({ adjective: 5, noun: 6, levels: [{ level_key: W1.key, answer: OPT1, moves: 7 }], runs: [] });
    // another person: no list, not_found for the results, and removing or deleting changes nothing
    const theirs = supabaseTeach(client(null), () => tokenFor(B));
    expect(await theirs.list()).toEqual([]);
    expect(await theirs.results(made.id)).toBe('not_found');
    await expect(theirs.removeMember(r.members[0].member_id)).rejects.toBeInstanceOf(AccountError);
    await theirs.remove(made.id);
    expect(await mine.list()).toHaveLength(1);
    // the owner removes the member (twice: already gone is fine), then deletes the class
    await mine.removeMember(r.members[0].member_id);
    await mine.removeMember(r.members[0].member_id);
    expect(((await mine.results(made.id)) as unknown as { members: unknown[] }).members).toEqual([]);
    await mine.remove(made.id);
    expect(await mine.list()).toEqual([]);
    expect(await mine.results(made.id)).toBe('not_found');
    expect(await rest.d.rpc(null, 'class_info', [made.code])).toEqual({ ok: false, error: 'not_found' });
  });

  it('a 21st class is limit', async () => {
    const mine = supabaseTeach(client(null), () => tokenFor(A));
    for (let i = 0; i < 20; i++) await rest.d.rpc(A, 'create_class', [`c${i}`]);
    expect(await mine.create('one more')).toBe('limit');
  });

  it('D-99: every call carries onAuth’s token whatever its age, never the client’s stored one, and none is sent without it', async () => {
    // The client holds B's session; onAuth's token names A: every call is A's.
    const viaA = supabaseTeach(client(B), () => tokenFor(A));
    const made = await viaA.create('Ann’s');
    if (typeof made === 'string') throw new Error(made);
    expect((await rest.d.su<{ user_id: string }>(`select user_id from ${S}.classes`))[0].user_id).toBe(A);
    expect((await viaA.list()).map((c) => c.name)).toEqual(['Ann’s']);
    // With no onAuth token nothing is sent, even though the client has a session.
    const before = rest.seen.length;
    const none = supabaseTeach(client(B), () => null);
    await expect(none.list()).rejects.toBeInstanceOf(AccountError);
    await expect(none.create('x')).rejects.toBeInstanceOf(AccountError);
    await expect(none.remove(made.id)).rejects.toBeInstanceOf(AccountError);
    await expect(none.results(made.id)).rejects.toBeInstanceOf(AccountError);
    await expect(none.removeMember(made.id)).rejects.toBeInstanceOf(AccountError);
    expect(rest.seen.length).toBe(before);
    expect(await viaA.list()).toHaveLength(1);
    // An expired onAuth token is sent as it is, and refused: nothing is read with the client's (B's) session.
    const expired = `${tokenFor(A).split('.')[0]}.${Buffer.from(JSON.stringify({ sub: A, role: 'authenticated', exp: 1 })).toString('base64url')}.c2ln`;
    const headers: string[] = [];
    const recording = {
      rpc: (fn: string, args: Record<string, unknown>) => client(B).rpc(fn, args),
      from: (t: string) => {
        const real = client(B).from(t);
        return {
          select: (c: string) => ({ order: (col: string, o: { ascending: boolean }) => wrap(real.select(c).order(col, o)) }),
          delete: () => ({ eq: (col: string, v: string) => wrap(real.delete().eq(col, v)) }),
        };
      },
    } as TeachClient;
    function wrap(q: ReturnType<TeachClient['rpc']>) {
      const set = q.setHeader.bind(q);
      (q as { setHeader: (n: string, v: string) => unknown }).setHeader = (n: string, v: string) => {
        headers.push(`${n}: ${v}`);
        return set(n, v);
      };
      return q;
    }
    await supabaseTeach(recording, () => expired).list();
    expect(headers).toEqual([`Authorization: Bearer ${expired}`]);
  });

  it('answers that are not the contract are errors; members that are not the contract are left out', async () => {
    const odd = (data: unknown, error: { message: string } | null = null): TeachClient => {
      const q = () => Object.assign(Promise.resolve({ data, error }), { setHeader() { return this; } }) as unknown as ReturnType<TeachClient['rpc']>;
      return { rpc: q, from: () => ({ select: () => ({ order: q }), delete: () => ({ eq: q }) }) };
    };
    const t = (d: unknown, e: { message: string } | null = null) => supabaseTeach(odd(d, e), () => 'tok');
    await expect(t({}).list()).rejects.toBeInstanceOf(AccountError);
    await expect(t({ ok: true }).create('x')).rejects.toBeInstanceOf(AccountError);
    await expect(t({ ok: true }).results('x')).rejects.toBeInstanceOf(AccountError);
    await expect(t({ ok: false, error: 'not_owner' }).removeMember('x')).rejects.toBeInstanceOf(AccountError);
    await expect(t(null, { message: 'boom' }).remove('x')).rejects.toBeInstanceOf(AccountError);
    expect(await t({ ok: false, error: 'not_owner' }).results('x')).toBe('not_found');
    expect(await t([{ id: 'a', code: 'b', name: 'c' }, { id: 1 }]).list()).toEqual([{ id: 'a', code: 'b', name: 'c', created_at: '' }]);
    const failing: TeachClient = { rpc: () => Object.assign(Promise.reject(new TypeError('fetch failed')), { setHeader() { return this; } }) as never, from: () => ({ select: () => ({ order: () => null as never }), delete: () => ({ eq: () => null as never }) }) };
    await expect(supabaseTeach(failing, () => 'tok').create('x')).rejects.toThrow('could not reach');
    expect(membersOf('x')).toEqual([]);
    expect(membersOf([{ member_id: 'm', adjective: 99, noun: 1 }, { member_id: 'n', adjective: 1, noun: 2, levels: [{ level_key: 'k', answer: [1], moves: 'x' }, { nope: 1 }], runs: 'x' }])).toEqual([
      { member_id: 'n', adjective: 1, noun: 2, joined_at: '', levels: [{ level_key: 'k', answer: [1], moves: null, created_at: '' }], runs: [] },
    ]);
  });
});

describe('AC-71: the results table from the breaks, and its CSV', () => {
  const W4 = { key: SET_KEY, total: setTotal, optimum: SET_OPTIMUM };
  const SET_OPT = RULE_PARAGRAPHS.map((p) => [...p.optimalAnswer]);
  const row = (level_key: string, answer: unknown, created_at = '2026-12-29T10:00:00Z') => ({ level_key, answer, created_at });

  it('scores a level from its breaks, marks Optimal, and leaves out a row that is not allowed', () => {
    expect(levelCell(W1, [row(W1.key, OPT1)])).toEqual({ kind: 'score', total: solutionOf(W1).optimum.total, optimal: true });
    expect(levelCell(W1, [row(W1.key, GREEDY1)])).toEqual({ kind: 'score', total: solutionOf(W1).greedyTotal, optimal: false });
    expect(levelCell(W1, [row(W1.key, [1, 2, 3])])).toEqual({ kind: 'none' });
    expect(levelCell(W1, [])).toEqual({ kind: 'none' });
    expect(levelCell(W1, [row('w1-02.00000000', OPT1)])).toEqual({ kind: 'none' });
  });

  it('takes the current key’s row before an old key’s, and treats an old key as AC-14 says', () => {
    const old = 'w1-01.00000000';
    expect(levelCell(W1, [row(old, GREEDY1), row(W1.key, OPT1)])).toMatchObject({ total: solutionOf(W1).optimum.total });
    // under an old key: scored again when still allowed, the earliest first
    expect(levelCell(W1, [row(old, GREEDY1, '2026-12-29T11:00:00Z'), row('w1-01.11111111', OPT1, '2026-12-29T09:00:00Z')])).toMatchObject({ kind: 'score', optimal: true });
    // and "This level has changed" when not
    expect(levelCell(W1, [row(old, [1, 2, 3])])).toEqual({ kind: 'changed' });
    expect(cellText({ kind: 'changed' })).toBe('This level has changed');
  });

  it('World 4: the newest result under the set key, its steps, Optimal; an old set key scored again', () => {
    const run = (level_key: string, answer: unknown, steps: number | null = 705_475, created_at = '2026-12-29T10:00:00Z') => ({ level_key, answer, steps, created_at });
    expect(worldFourCell(W4, [run(SET_KEY, SET_OPT)])).toEqual({ kind: 'score', total: SET_OPTIMUM, optimal: true, steps: 705_475 });
    expect(worldFourCell(W4, [run('w4-set.00000000', SET_OPT)])).toMatchObject({ kind: 'score', optimal: true });
    expect(worldFourCell(W4, [run('w4-set.00000000', [[1]])])).toEqual({ kind: 'changed' });
    expect(worldFourCell(W4, [run(SET_KEY, [[1]])])).toEqual({ kind: 'none' });
    expect(worldFourCell(W4, [run(SET_KEY, SET_OPT, null)])).toEqual({ kind: 'score', total: SET_OPTIMUM, optimal: true });
    expect(worldFourCell(W4, [])).toEqual({ kind: 'none' });
    expect(cellText({ kind: 'score', total: 222_255, optimal: true, steps: 705_475 })).toBe('222,255 in 705,475 steps (Optimal)');
    expect(cellText({ kind: 'score', total: 222_255, optimal: false, steps: 705_475 }, false)).toBe('222255 in 705475 steps');
  });

  it('keeps the columns some member played, in the levels’ order, and World 4 when anyone has a result', () => {
    const members = [
      { member_id: 'm1', adjective: 0, noun: 0, joined_at: '2026-12-29T09:00:00.000Z', levels: [row(LEVELS[2].key, solutionOf(LEVELS[2]).optimum.answer), row(W1.key, GREEDY1)], runs: [] },
      { member_id: 'm2', adjective: 1, noun: 1, joined_at: '2026-12-29T09:05:00.000Z', levels: [], runs: [{ level_key: SET_KEY, answer: SET_OPT, steps: 1000, created_at: 'x' }] },
    ];
    const t = classTable(members, LEVELS, W4);
    expect(t.levels.map((l) => l.id)).toEqual(['w1-01', 'w1-03']);
    expect(t.world4).toBe(true);
    expect(t.rows.map((r) => r.nickname)).toEqual([nicknameOf(0, 0), nicknameOf(1, 1)]);
    expect(t.rows[0].cells.map((c) => c.kind)).toEqual(['score', 'score']);
    expect(t.rows[1].cells.map((c) => c.kind)).toEqual(['none', 'none']);
    const csv = tableCsv(t);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(`Nickname,Joined (UTC),w1-01 ${W1.title},w1-03 ${LEVELS[2].title},World 4`.replace(/(w1-0[13] [^,]*,)/g, (m) => (/[",']/.test(m.slice(0, -1)) ? `"${m.slice(0, -1)}",` : m)));
    expect(lines[1]).toBe(`${nicknameOf(0, 0)},2026-12-29 09:00,${solutionOf(W1).greedyTotal},${solutionOf(LEVELS[2]).optimum.total} (Optimal),`);
    expect(lines[2]).toBe(`${nicknameOf(1, 1)},2026-12-29 09:05,,,${SET_OPTIMUM} in 1000 steps (Optimal)`);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(classTable([], LEVELS, W4)).toEqual({ levels: [], world4: false, rows: [] });
  });

  it('escapes text a spreadsheet would read as a formula, and quotes what needs quoting', () => {
    expect(csvField('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csvField('+1')).toBe(`"'+1"`);
    expect(csvField('-2+3')).toBe(`"'-2+3"`);
    expect(csvField('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(csvField('\tx')).toBe(`"'\tx"`);
    expect(csvField('\rx')).toBe(`"'\rx"`);
    // the nearest values that are not formulas stay as they are
    expect(csvField('85')).toBe('85');
    expect(csvField('Brave Otter')).toBe('Brave Otter');
    expect(csvField('a=b')).toBe('a=b');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField("it's")).toBe(`"it's"`);
    expect(toCsv([['=1', 'x'], ['a\nb']])).toBe(`"'=1",x\r\n"a\nb"\r\n`);
  });
});

describe('AC-72 and AC-73: the share text and the picture', () => {
  const lines = linesOf(W1.scoring, OPT1);
  const facts = (over: Partial<ShareFacts> = {}): ShareFacts => ({
    what: 'World 1, level 1',
    link: levelLink('w1-01'),
    score: 85,
    optimum: 85,
    unit: null,
    fullness: [fullnessOf(lines, W1.scoring.width)],
    histogram: { optimum: 85, greedy: 179, scores: [{ score: 85, count: 3 }, { score: 179, count: 9 }], you: 85, betterThan: 75 },
    ...over,
  });

  it('holds Line Break, the level, the score, the optimum, Better than N% of players and the level’s link', () => {
    const t = shareText(facts({ score: 101 }));
    expect(t).toBe('Line Break, World 1, level 1: 101; the best possible is 85. Better than 75% of players. https://line-break.hintwise.org/#/level/w1-01');
    expect(shareText(facts())).toContain('Optimal!');
    expect(shareText(facts({ histogram: null }))).not.toContain('Better than');
    expect(shareText(facts({ what: 'World 4', link: RULES_LINK, score: 222_255, optimum: 222_255, unit: 'demerits', steps: 705_475 }))).toBe(
      'Line Break, World 4: 222,255 demerits in 705,475 steps; the best possible is 222,255. Optimal! Better than 75% of players. https://line-break.hintwise.org/#/rules',
    );
  });

  it('holds none of the break positions or the paragraph’s words, on every level', () => {
    // The text's own words ("the best possible", "Better than", "players") are not the paragraph's.
    const own = new Set(shareText(facts()).toLowerCase().replace(/https:\/\/\S+/, '').split(/[^a-z]+/));
    for (const level of LEVELS) {
      const sol = solutionOf(level);
      const t = shareText({ what: `World ${level.world}, level ${level.number}`, link: levelLink(level.id), score: sol.greedyTotal, optimum: sol.optimum.total, unit: level.world > 1 ? 'demerits' : null, fullness: [], histogram: null });
      const words = level.text.split(/\s+/).map((w) => w.replace(/[^A-Za-z]/g, '').toLowerCase()).filter((w) => w.length > 3);
      const said = t.toLowerCase().replace(/https:\/\/\S+/, '');
      for (const w of words) if (!own.has(w)) expect(said.split(/[^a-z]+/)).not.toContain(w);
      expect(t).not.toContain(JSON.stringify(sol.optimum.answer));
      expect(t).not.toContain(sol.greedyAnswer.join(','));
    }
  });

  it('a line’s fullness is its natural width over the column, from 0 to 1', () => {
    expect(fullnessOf([{ natural: 15 }, { natural: 40 }, { natural: -1 }], 30)).toEqual([0.5, 1, 0]);
    expect(fullnessOf([{ natural: 3 }], 0)).toEqual([0]);
    expect(pictureName(facts())).toBe('line-break-world-1-level-1.png');
    expect(pictureName(facts({ what: 'World 4' }))).toBe('line-break-world-4.png');
  });

  /** A 2D context that records what is drawn. */
  function recorder() {
    const texts: string[] = [];
    const rects: { x: number; y: number; w: number; h: number; fill: string }[] = [];
    const paint: Paint = {
      fillStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      fillRect(x, y, w, h) {
        rects.push({ x, y, w, h, fill: String(this.fillStyle) });
      },
      fillText(text) {
        texts.push(text);
      },
    };
    return { paint, texts, rects };
  }

  it('draws the name, the facts, one bar for each line, the histogram with “You”, and the address, inside 1200 x 630', () => {
    const r = recorder();
    drawPicture(r.paint, facts({ score: 101 }));
    expect(r.texts).toEqual(expect.arrayContaining(['Line Break', 'World 1, level 1', 'Score 101', 'Best possible 85', 'Better than 75% of players', 'Other players', 'You', 'line-break.hintwise.org']));
    expect(r.texts.join(' ')).not.toMatch(/Mrs|flowers|Dalloway/);
    expect([PICTURE_WIDTH, PICTURE_HEIGHT]).toEqual([1200, 630]);
    for (const x of r.rects) {
      expect(x.x).toBeGreaterThanOrEqual(0);
      expect(x.x + x.w).toBeLessThanOrEqual(1200);
      expect(x.y + x.h).toBeLessThanOrEqual(630);
    }
    // a bar for each line: one dark bar on a track for each of the setting's lines
    const tracks = r.rects.filter((x) => x.fill === '#e2dccd');
    expect(tracks).toHaveLength(lines.length);
    // ten histogram bars, the player's in the accent colour
    expect(r.rects.filter((x) => x.fill === '#c8402b' && x.w > 20)).toHaveLength(1);
  });

  it('draws World 4’s ten paragraphs side by side, and says when there is no histogram', () => {
    const r = recorder();
    drawPicture(r.paint, facts({ what: 'World 4', unit: 'demerits', steps: 9, histogram: null, score: 5, optimum: 4, fullness: [[0.5, 1], [1], [0.2, 0.3, 0.4]] }));
    expect(r.texts).toEqual(expect.arrayContaining(['Score 5 demerits', '9 steps', 'No histogram yet']));
    expect(r.texts).not.toContain('★ Optimal');
    expect(r.rects.filter((x) => x.fill === '#e2dccd')).toHaveLength(6);
    const empty = recorder();
    drawPicture(empty.paint, facts({ fullness: [] }));
    expect(empty.rects.filter((x) => x.fill === '#e2dccd')).toHaveLength(0);
  });
});

describe('AC-74: sound', () => {
  /** A fake AudioContext that counts what is made. */
  function fakeAudio() {
    const made = { contexts: 0, oscillators: [] as { start: number; stop: number; hz: number }[], resumed: 0 };
    class Ctx {
      currentTime = 1;
      destination = {} as AudioDestinationNode;
      state: AudioContextState = 'suspended';
      constructor() {
        made.contexts++;
      }
      resume() {
        made.resumed++;
        return Promise.resolve();
      }
      createGain() {
        const p = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
        return { gain: p, connect() {} } as unknown as GainNode;
      }
      createOscillator() {
        const o = { type: 'sine', frequency: { value: 0 }, connect() {}, start(t: number) { o.t0 = t; }, stop(t: number) { made.oscillators.push({ start: o.t0, stop: t, hz: o.frequency.value }); }, t0: 0 };
        return o as unknown as OscillatorNode;
      }
    }
    return { made, maker: () => Ctx as unknown as AudioMaker };
  }

  it('is off on the first visit, and then makes no audio context whatever is played', () => {
    const a = fakeAudio();
    const s = new Sound(() => new MemStorage() as unknown as Storage, a.maker);
    expect(s.isOn()).toBe(false);
    for (const n of Object.keys(SOUNDS) as SoundName[]) s.play(n);
    expect(a.made.contexts).toBe(0);
    expect(s.hasContext()).toBe(false);
  });

  it('turned on, remembers it, makes one context in the press and plays each sound for at most 300 ms', () => {
    const a = fakeAudio();
    const storage = new MemStorage();
    const s = new Sound(() => storage as unknown as Storage, a.maker);
    s.setOn(true);
    expect(storage.map.get(SOUND_KEY)).toBe('on');
    expect(a.made.contexts).toBe(1);
    expect(a.made.resumed).toBe(1);
    expect(new Sound(() => storage as unknown as Storage, a.maker).isOn()).toBe(true);
    a.made.oscillators.length = 0;
    s.play('set');
    s.play('optimal');
    expect(a.made.contexts).toBe(1);
    // one after the other: the optimal sound starts when the set sound ends
    const set = a.made.oscillators.slice(0, 2);
    const opt = a.made.oscillators.slice(2);
    expect(Math.min(...opt.map((o) => o.start))).toBeCloseTo(Math.max(...set.map((o) => o.stop)));
    for (const n of Object.keys(SOUNDS) as SoundName[]) expect(soundLength(n)).toBeLessThanOrEqual(MAX_SOUND_S);
    s.setOn(false);
    expect(storage.map.has(SOUND_KEY)).toBe(false);
    const count = a.made.oscillators.length;
    s.play('break');
    expect(a.made.oscillators.length).toBe(count);
  });

  it('keeps the choice for the page while storage throws, and plays nothing where there is no Web Audio', () => {
    const throwing = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    const s = new Sound(() => throwing as unknown as Storage, () => null);
    s.setOn(true);
    expect(s.isOn()).toBe(true);
    expect(s.hasContext()).toBe(false);
    const none = new Sound(() => null, () => null);
    none.setOn(true);
    expect(none.isOn()).toBe(true);
    const broken = new Sound(() => null, () => (class { constructor() { throw new Error('no'); } }) as unknown as AudioMaker);
    broken.setOn(true);
    expect(broken.hasContext()).toBe(false);
  });
});
