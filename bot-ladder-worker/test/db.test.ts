/** The hub's database client (db.ts): the size cap on every answer before it is parsed, errors, and AC-88's cap. */
import { describe, expect, it } from 'vitest';
import { createDb, DbError, isTooLargeMark, MAX_ANSWER_BYTES, readCapped, REPLAY_CAP_BYTES, replayToSend, SCHEMA, tooLargeMark, type MatchRecord } from '../src/db.ts';
import { botOf, readEntries } from '../src/ladder.ts';

/** A body sent in chunks with no length, so the cap is met while reading. */
const chunked = (text: string) =>
  new Response(new ReadableStream({ start(c) { for (let i = 0; i < text.length; i += 65536) c.enqueue(new TextEncoder().encode(text.slice(i, i + 65536))); c.close(); } }), { status: 200 });

describe('the database client', () => {
  it('reads an answer of exactly the cap and refuses one byte more, with a length or without', async () => {
    const at = 'x'.repeat(MAX_ANSWER_BYTES);
    expect((await readCapped(new Response(at))).length).toBe(MAX_ANSWER_BYTES);
    expect((await readCapped(chunked(at))).length).toBe(MAX_ANSWER_BYTES);
    await expect(readCapped(new Response(at + 'y'))).rejects.toThrow(/over/);
    await expect(readCapped(chunked(at + 'y'))).rejects.toThrow(/over/);
    expect(await readCapped(new Response(null))).toBe('');
  });

  it('calls a function on the app\'s schema with the anon key and the caller\'s token, and says what a refusal said', async () => {
    const seen: { url: string; headers: Record<string, string>; body: string }[] = [];
    let answer: Response = new Response('true');
    const db = createDb({ url: 'https://db.example/', anonKey: 'anon', fetch: (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
      return answer;
    }) as unknown as typeof fetch });
    expect(await db.isAdmin('tok')).toBe(true);
    expect(seen[0]).toMatchObject({ url: 'https://db.example/rest/v1/rpc/is_admin', headers: { apikey: 'anon', authorization: 'Bearer tok', 'content-profile': SCHEMA, 'accept-profile': SCHEMA }, body: '{}' });
    answer = new Response(JSON.stringify({ code: '55006', message: 'A round is running for this ladder' }), { status: 400 });
    await expect(db.startRound('k', 'l', 0)).rejects.toMatchObject({ code: '55006', status: 400, message: 'start_round_with_key: A round is running for this ladder' });
    expect(seen[1].headers.authorization).toBe('Bearer anon');
    answer = new Response('<html>bad gateway</html>', { status: 502 });
    await expect(db.dueLadders('k')).rejects.toMatchObject({ code: null, status: 502, message: 'due_ladders_with_key: <html>bad gateway</html>' });
    answer = new Response('{"round_id": 3}');
    await expect(db.startRound('k', 'l', 0)).rejects.toThrow(/no round id/);
    answer = new Response('{"a": 1}');
    await expect(db.dueLadders('k')).rejects.toThrow(/not a list/);
    answer = new Response('');
    expect(await db.finishRound('k', 'r', [])).toBeNull();
    const down = createDb({ url: 'https://db.example', anonKey: 'anon', fetch: (async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch });
    await expect(down.isAdmin('t')).rejects.toBeInstanceOf(DbError);
    await expect(down.isAdmin('t')).rejects.toThrow(/did not answer \(ECONNREFUSED\)/);
  });

  it('R4.1-4: is_admin answered 401 or 403 (a token that is not a JWT, an expired session, the anon key) is "not an admin"; no answer or a 5xx still throws', async () => {
    let answer: () => Response = () => new Response('true');
    const said: string[] = [];
    const db = createDb({ url: 'https://db.example', anonKey: 'anon', fetch: (async () => answer()) as unknown as typeof fetch, log: (l) => said.push(l) });
    answer = () => new Response(JSON.stringify({ code: 'PGRST301', message: 'JWSError JWSInvalidSignature' }), { status: 401 });
    expect(await db.isAdmin('garbage')).toBe(false);
    answer = () => new Response(JSON.stringify({ code: '42501', message: 'permission denied for function is_admin' }), { status: 403 });
    expect(await db.isAdmin('anon')).toBe(false);
    expect(await db.isAdmin('admin.with.lost.grant')).toBe(false);
    // R4.2-4 (1): the 401 is not logged; the 403 is, once.
    expect(said).toEqual([expect.stringMatching(/is_admin answered 403 \(is_admin: permission denied for function is_admin\)/)]);
    // The nearest cases the old code got right: an admin's true, and an outage.
    answer = () => new Response('true');
    expect(await db.isAdmin('admin')).toBe(true);
    answer = () => new Response('<html>bad gateway</html>', { status: 502 });
    await expect(db.isAdmin('t')).rejects.toMatchObject({ status: 502 });
    answer = () => {
      throw new Error('ECONNRESET');
    };
    await expect(db.isAdmin('t')).rejects.toMatchObject({ status: 0 });
    // Another key function's 401 is not read as "no": it throws.
    answer = () => new Response('{"message":"no"}', { status: 401 });
    await expect(db.dueLadders('k')).rejects.toMatchObject({ status: 401 });
  });

  it('AC-88 (CR-20): sends a replay of up to 100 KB, and for one over it the mark with its size, never the replay (the match keeps its result)', async () => {
    const bodies: Record<string, unknown>[] = [];
    const db = createDb({ url: 'https://db.example', anonKey: 'anon', fetch: (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return new Response('"stored"');
    }) as unknown as typeof fetch });
    const rec = (replay: unknown): MatchRecord => ({ round: 'r', aVersion: 'a', bVersion: 'b', mapId: 'open-field', seed: 1, aSideFirst: true, winner: 'a', ticks: 9, forfeit: null, replay });
    const sized = (n: number, ch = 'x') => ({ pad: ch.repeat(n - '{"pad":""}'.length) });
    expect(JSON.stringify(sized(REPLAY_CAP_BYTES)).length).toBe(REPLAY_CAP_BYTES);
    // The nearest case the old code got right: exactly the cap is sent as the replay.
    expect(await db.recordMatch('k', rec(sized(REPLAY_CAP_BYTES)))).toBe('stored');
    await db.recordMatch('k', rec(sized(REPLAY_CAP_BYTES + 1)));
    await db.recordMatch('k', rec(null));
    expect(JSON.stringify(bodies[0].p_replay).length).toBe(REPLAY_CAP_BYTES);
    expect(bodies[1].p_replay).toEqual({ tooLarge: true, bytes: REPLAY_CAP_BYTES + 1 });
    expect(bodies[2].p_replay).toBeNull();
    expect(bodies[1]).toMatchObject({ p_winner: 'a', p_ticks: 9, p_seed: 1, p_a_side_first: true, p_map: 'open-field' });
    // Another form: the cap is in bytes, not characters. 'é' is two bytes, so the text is under the cap in length and
    // over it in bytes, and its mark gives the bytes.
    const wide = sized(REPLAY_CAP_BYTES - 10, 'é');
    expect(JSON.stringify(wide).length).toBeLessThan(REPLAY_CAP_BYTES);
    await db.recordMatch('k', rec(wide));
    expect(bodies[3].p_replay).toEqual({ tooLarge: true, bytes: Buffer.byteLength(JSON.stringify(wide)) });
    expect(JSON.stringify(bodies[3]).length).toBeLessThan(400);
  });

  it('CR-20: the mark is told from a replay by its two keys only', () => {
    expect(replayToSend(undefined)).toBeNull();
    expect(isTooLargeMark(tooLargeMark(REPLAY_CAP_BYTES + 1))).toBe(true);
    expect(isTooLargeMark({ tooLarge: true, bytes: REPLAY_CAP_BYTES })).toBe(false);
    expect(isTooLargeMark({ tooLarge: true, bytes: 2.5e5 + 0.5 })).toBe(false);
    expect(isTooLargeMark({ tooLarge: 'yes', bytes: 2e5 })).toBe(false);
    expect(isTooLargeMark({ tooLarge: true, bytes: 2e5, v: 1 })).toBe(false);
    expect(isTooLargeMark({ v: 1, ticks: [], result: {} })).toBe(false);
    expect(isTooLargeMark([true, 2e5])).toBe(false);
    expect(isTooLargeMark(null)).toBe(false);
  });

  it('checks the entries a round starts with, and finds each entry\'s bot (an unknown house key has none)', () => {
    const ok = { entry_id: '00000000-0000-4000-8000-000000000001', version_id: '00000000-0000-4000-8000-000000000002', rating: '1012.5', wins: 1, draws: 0, losses: 0, rounds: 1, house_key: null, source: 'function onTick() {}' };
    expect(readEntries([ok])[0]).toMatchObject({ rating: 1012.5 });
    expect(() => readEntries([{ ...ok, entry_id: 'x' }])).toThrow(/no entry/);
    expect(() => readEntries([{ ...ok, rating: 'many' }])).toThrow(/not a number/);
    expect(() => readEntries([{ ...ok, source: 7 }])).toThrow(/wrong kind/);
    expect(() => readEntries([null])).toThrow();
    expect(botOf({ ...readEntries([ok])[0], house_key: 'scout' })).toMatchObject({ name: 'Scout and counter', house: 'scout' });
    expect(botOf({ ...readEntries([ok])[0], house_key: 'nobody' })).toBeNull();
    expect(botOf({ ...readEntries([ok])[0], source: null })).toBeNull();
  });
});
