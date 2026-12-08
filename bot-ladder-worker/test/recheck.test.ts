/**
 * The top-tier recheck of milestone 4 (build/review-m4-toprecheck.md, TR4-1 to TR4-4 and TR4-6 (1) and (3)) on the
 * real schema: migration 0001 in PGlite behind bot-ladder's stand-in for the Data API, each person's request as that
 * person. The plays are the stand-in's (ladder-fakes.ts, stub.ts), so a round takes milliseconds; the mount's runs
 * use a virtual clock. Rebuilt from the recheck's probes (P1 to P5).
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PgRest, tokenFor } from '../../bot-ladder/test/pglite-rest.ts';
import { createDb, DbError, MAX_ANSWER_BYTES, type Db } from '../src/db.ts';
import { ratingToStore, ROUND_STALE_MS, runLadderRound, type RoundProgress } from '../src/ladder.ts';
import { AFTER_START_MS, MatchLock, type HeavyLockLike } from '../src/lock.ts';
import { startBotLadder } from '../src/mount.ts';
import type { Player } from '../src/runner.ts';
import { fakeLoads, fakePlayer } from './ladder-fakes.ts';
import { stubPlay, type Call } from './stub.ts';

const S = 'app_bot_ladder';
const KEY = 'test-runner-key-recheck-0123456789';
const HUMAN = '00000000-0000-4000-a000-000000000001';
let rest: PgRest;
let db: Db;
const sql = async <T = Record<string, unknown>>(q: string, params: unknown[] = []) => (await rest.db.query<T>(q, params)).rows;
const lockFree = (): HeavyLockLike => ({ acquire: async () => ({ ok: true, release: () => {} }), holder: () => null, checkerBusyAt: () => null, startedAt: 0 });

const call = async (user: string, path: string, body: unknown, method = 'POST') => {
  const r = await rest.fetch()(`http://db.test/rest/v1/${path}`, { method, headers: { authorization: `Bearer ${tokenFor(user)}`, apikey: 'anon', 'content-type': 'application/json', prefer: 'return=representation' }, body: body === null ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (r.status >= 300) throw new Error(`${path}: ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};
async function newBot(user: string, n: number, source = `function onTick() {} // strength ${n}`): Promise<{ bot: string; version: string }> {
  const bot = (await call(user, 'bots?select=id', { name: `b${n}` })) as { id: string }[];
  const v = (await call(user, 'bot_versions?select=id', { bot_id: bot[0].id, source })) as { id: string }[];
  return { bot: bot[0].id, version: v[0].id };
}
async function classLadder(teacher: string): Promise<{ id: string; code: string }> {
  const made = (await call(teacher, 'rpc/create_class_ladder', { p_name: `Class ${randomUUID().slice(0, 8)}` })) as { ladder_id: string; join_code: string }[];
  return { id: made[0].ladder_id, code: made[0].join_code };
}

async function mount() {
  let t = AFTER_START_MS;
  const play = fakePlayer();
  const m = await startBotLadder({ RUNNER_KEY: KEY }, {
    heavy: lockFree(),
    clock: { now: () => t, sleep: async (ms) => void (t += ms) },
    selfTest: async () => ({ ok: true, detail: 'one tick played' }),
    play,
    loads: fakeLoads,
    log: () => {},
    db,
    scheduleFirstMs: 0,
    scheduleEveryMs: 0,
  });
  await m.ready;
  return { m, play };
}
const look = async (m: Awaited<ReturnType<typeof mount>>['m']) => {
  const asked = await m.scheduler.tick();
  await m.queue.drained();
  return asked;
};
const progress = (ladderId: string): RoundProgress => ({ id: 'hub-1', ladderId, by: 'scheduler', status: 'queued', roundId: null, done: 0, total: 0, note: null });

beforeAll(async () => {
  rest = await PgRest.start();
  await sql(`insert into ${S}.runner_keys (key_sha256) values ($1)`, [createHash('sha256').update(KEY).digest('hex')]);
  db = createDb({ url: 'http://db.test/', anonKey: 'anon-key', fetch: rest.fetch() });
}, 60_000);
afterAll(async () => {
  await rest?.db.close();
});
// Each test starts from a day with no ladder matches and no class ladders (its own mount counts from 0).
beforeEach(async () => {
  await sql(`delete from ${S}.ladders where kind = 'class'`);
  await sql(`delete from ${S}.matches`);
  await sql(`delete from ${S}.rounds`);
  await sql(`update ${S}.entries e set status = 'withdrawn' from ${S}.bots b where b.id = e.bot_id and b.house_key is null and e.status <> 'withdrawn'`);
});

describe('TR4-1 (major): the day\'s budget counts the hub\'s own plays, which no delete removes', () => {
  it('P1: one person, a class ladder of three bots played and deleted twelve times: the hub plays at most 600 matches that UTC day', async () => {
    const { m, play } = await mount();
    const user = randomUUID();
    const bots = [await newBot(user, 1), await newBot(user, 2), await newBot(user, 3)];
    const sizes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const ladder = await classLadder(user);
      for (const b of bots) await call(user, 'rpc/enter_ladder', { p_ladder: ladder.id, p_version: b.version });
      const before = play.plays.length;
      await look(m);
      sizes.push(play.plays.length - before);
      await call(user, 'rpc/delete_class_ladder', { p_ladder: ladder.id });
    }
    // Rounds of 90 (3 anchors and 3 entries): six fit in 600, and then none, though no match row is left.
    expect(sizes).toEqual([90, 90, 90, 90, 90, 90, 0, 0, 0, 0, 0, 0]);
    expect(play.plays.length).toBe(540);
    expect(m.playedToday()).toBe(540);
    expect((await sql(`select 1 from ${S}.matches`)).length).toBe(0);
    m.stop();
  });

  it('P2, another form: the public ladder, three bots entered, played and deleted (their matches go by cascade), twelve times: at most 600', async () => {
    const { m, play } = await mount();
    const user = randomUUID();
    const sizes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const bots = [await newBot(user, 1), await newBot(user, 2), await newBot(user, 3)];
      for (const b of bots) await call(user, 'rpc/enter_ladder', { p_ladder: HUMAN, p_version: b.version });
      const before = play.plays.length;
      await look(m);
      sizes.push(play.plays.length - before);
      for (const b of bots) await call(user, `bots?id=eq.${b.bot}`, null, 'DELETE');
    }
    expect(play.plays.length).toBeLessThanOrEqual(600);
    expect(sizes.slice(0, 6)).toEqual([90, 90, 90, 90, 90, 90]);
    expect(sizes.slice(6).every((n) => n === 0)).toBe(true);
    m.stop();
  });

  it('the nearest case the old code got right: twelve people\'s class ladders, nothing deleted, stop at 540 by the rows; and a void\'s replay counts as a play (TR4-4)', async () => {
    const { m, play } = await mount();
    for (let i = 0; i < 8; i++) {
      const user = randomUUID();
      const ladder = await classLadder(user);
      for (const n of [1, 2, 3]) await call(user, 'rpc/enter_ladder', { p_ladder: ladder.id, p_version: (await newBot(user, n)).version });
      await look(m);
    }
    expect(play.plays.length).toBe(540);
    expect((await sql(`select 1 from ${S}.matches`)).length).toBe(540);
    m.stop();
    // A ladder with a bot over the bound: 36 matches, its first void played again (37 plays), 18 rows.
    await sql(`delete from ${S}.matches`);
    const second = await mount();
    const user = randomUUID();
    const ladder = await classLadder(user);
    for (const src of ['function onTick() {} // over the bound', 'function onTick() {} // strength 2']) await call(user, 'rpc/enter_ladder', { p_ladder: ladder.id, p_version: (await newBot(user, 9, src)).version });
    await look(second.m);
    expect(second.play.plays.length).toBeGreaterThan((await sql(`select 1 from ${S}.matches`)).length);
    expect(second.m.playedToday()).toBe(second.play.plays.length);
    second.m.stop();
  });
});

describe('TR4-2 (major): an answer of 16 entries of control characters is read', () => {
  it('16 entries whose sources are 65,536 bytes of mostly U+0001 (six characters each in JSON): start_round_with_key\'s answer is over 4 MB and under the cap, and the round finishes', async () => {
    const head = 'function onTick() {} // strength 1\n/*';
    const source = head + '\u0001'.repeat(65_536 - head.length - 2) + '*/';
    expect(Buffer.byteLength(source)).toBe(65_536);
    const teacher = randomUUID();
    const ladder = await classLadder(teacher);
    for (let i = 0; i < 16; i++) {
      const u = randomUUID();
      await call(u, 'rpc/join_ladder', { p_code: ladder.code });
      await call(u, 'rpc/enter_ladder', { p_ladder: ladder.id, p_version: (await newBot(u, 1, source)).version });
    }
    let answer = 0;
    const measured = createDb({
      url: 'http://db.test/',
      anonKey: 'anon-key',
      fetch: (async (u: string, init: RequestInit) => {
        const r = await rest.fetch()(u, init);
        if (String(u).endsWith('/start_round_with_key')) answer = Buffer.byteLength(await r.clone().text());
        return r;
      }) as unknown as typeof fetch,
    });
    const p = progress(ladder.id);
    await runLadderRound(p, { db: measured, key: KEY, play: fakePlayer(), loads: fakeLoads, log: () => {} });
    expect(answer).toBeGreaterThan(4 * 1024 * 1024);
    expect(answer).toBeGreaterThan(6_000_000);
    expect(answer).toBeLessThanOrEqual(MAX_ANSWER_BYTES);
    expect(p).toMatchObject({ status: 'done', done: 300, total: 300 });
  });
});

describe('TR4-3 (minor): a rating below 0 is stored as 0, so the round is not refused', () => {
  it('P3: the public ladder\'s Rusher at 0.050 loses again: the round ends done, its rating 0; the next round too', async () => {
    await sql(`update ${S}.entries e set rating = 0.050 from ${S}.bots b where b.id = e.bot_id and b.house_key = 'rusher' and e.ladder_id = $1`, [HUMAN]);
    for (let i = 0; i < 2; i++) {
      const user = randomUUID();
      await call(user, 'rpc/enter_ladder', { p_ladder: HUMAN, p_version: (await newBot(user, 5)).version });
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const p = progress(HUMAN);
      await runLadderRound(p, { db, key: KEY, play: fakePlayer(), loads: fakeLoads, log: () => {} });
      expect(p.status, String(p.note)).toBe('done');
    }
    const rusher = await sql<{ rating: string }>(`select e.rating from ${S}.entries e join ${S}.bots b on b.id = e.bot_id where b.house_key = 'rusher' and e.ladder_id = $1`, [HUMAN]);
    expect(Number(rusher[0].rating)).toBe(0);
    // The nearest case: a rating in range is stored as rating.ts gives it; and the top of the range holds too.
    expect(ratingToStore(1012.3456)).toBe(1012.346);
    expect(ratingToStore(-3.2)).toBe(0);
    expect(ratingToStore(250_000)).toBe(100_000);
  });
});

describe('TR4-4 (minor): a round whose last record is 10 minutes old plays no more', () => {
  it('P5: every play reaches the backstop with neither bot counted: the round stops within 10 minutes of its last record, before the database\'s failed reading, and ends failed with the reason', async () => {
    const user = randomUUID();
    const ladder = await classLadder(user);
    await call(user, 'rpc/enter_ladder', { p_ladder: ladder.id, p_version: (await newBot(user, 1, 'function onTick() {}')).version });
    let t = 1_000_000;
    const t0 = t;
    const clock = { now: () => t, sleep: async (ms: number) => void (t += ms) };
    const lock = new MatchLock(lockFree(), clock);
    let held = 0;
    const take = lock.take.bind(lock);
    const free = lock.free.bind(lock);
    // 220 ticks a side of 50 ms each, 4 ms of CPU: 11 s of calls a bot, so the backstop ends the play at 20 s.
    const calls: Call[] = [[0, 'load', 5], [1, 'load', 5]];
    for (let i = 0; i < 220; i++) calls.push([0, 'tick', 50, 4], [1, 'tick', 50, 4]);
    let plays = 0;
    let afterDead = 0;
    const p = progress(ladder.id);
    const play: Player = async () => {
      plays++;
      const st = await sql<{ s: string }>(`select ${S}.round_status(status, heartbeat_at) as s from ${S}.rounds where id = $1`, [p.roundId]);
      if (st[0].s === 'failed') afterDead++;
      const r = stubPlay(calls);
      if (r.kind !== 'void') throw new Error('the stub play was not void');
      t += r.stop.wallMs;
      held++;
      // No record was stored, so the database's heartbeat is the round's start: move it back as the virtual clock moves.
      await sql(`update ${S}.rounds set heartbeat_at = now() - make_interval(secs => $2), started_at = now() - make_interval(secs => $2) where id = $1`, [p.roundId, (t - t0) / 1000]);
      return r;
    };
    await runLadderRound(p, { db, key: KEY, play, beforeMatch: (beat) => take(beat), afterMatch: () => free(), log: () => {}, now: () => clock.now() });
    expect(p.status).toBe('failed');
    expect(p.note).toMatch(/no match was recorded for 10 minutes/);
    expect(afterDead).toBe(0);
    // 20 s a play and 6 s of rest: the last play starts before 10 minutes, and none after.
    expect(t - t0).toBeLessThan(ROUND_STALE_MS + 30_000);
    expect(plays).toBeLessThanOrEqual(Math.ceil(ROUND_STALE_MS / 26_000) + 1);
    expect(held).toBe(plays);
    // The lock was given back.
    expect(await take(t)).toBe(true);
  });
});

describe('TR4-6 (minor): a lost answer of finish_round_with_key, and a throw, do not leave a round lost or running', () => {
  const ladderOf = async () => {
    const user = randomUUID();
    const ladder = await classLadder(user);
    for (const n of [4, 6]) await call(user, 'rpc/enter_ladder', { p_ladder: ladder.id, p_version: (await newBot(user, n)).version });
    return ladder.id;
  };
  const rated = async (ladder: string) => (await sql<{ rounds: number }>(`select rounds from ${S}.entries where ladder_id = $1 and status = 'active'`, [ladder])).every((e) => e.rounds === 1);

  it('(1) the first call stored the round and its answer was lost: the second answers "not running", read as stored; the round is done', async () => {
    const ladder = await ladderOf();
    const lost: Db = { ...db, finishRound: async (k, r, res) => (await db.finishRound(k, r, res), Promise.reject(new DbError('finish_round_with_key: the database did not answer (timeout)', 0, null))) };
    let n = 0;
    const once: Db = { ...db, finishRound: async (k, r, res) => (++n === 1 ? lost.finishRound(k, r, res) : db.finishRound(k, r, res)) };
    const lines: string[] = [];
    const p = progress(ladder);
    await runLadderRound(p, { db: once, key: KEY, play: fakePlayer(), loads: fakeLoads, log: (l) => void lines.push(l) });
    expect(p.status).toBe('done');
    expect(n).toBe(2);
    expect(lines.some((l) => /second try; the first was stored/.test(l))).toBe(true);
    expect(await rated(ladder)).toBe(true);
  });

  it('(1), another form: the first call never reached the database; the second stores the round', async () => {
    const ladder = await ladderOf();
    let n = 0;
    const flaky: Db = { ...db, finishRound: async (k, r, res) => (++n === 1 ? Promise.reject(new DbError('finish_round_with_key: the database did not answer (ECONNRESET)', 0, null)) : db.finishRound(k, r, res)) };
    const p = progress(ladder);
    await runLadderRound(p, { db: flaky, key: KEY, play: fakePlayer(), loads: fakeLoads, log: () => {} });
    expect(p.status).toBe('done');
    expect(await rated(ladder)).toBe(true);
  });

  it('(1), the nearest case: a refusal on the first try ("not running") is final, and a 4xx is not tried again', async () => {
    const ladder = await ladderOf();
    let n = 0;
    const refuse: Db = { ...db, finishRound: async () => (n++, Promise.reject(new DbError('finish_round_with_key: This round is not running', 400, '55006'))) };
    const p = progress(ladder);
    await runLadderRound(p, { db: refuse, key: KEY, play: fakePlayer(), loads: fakeLoads, log: () => {} });
    expect(p).toMatchObject({ status: 'failed' });
    expect(p.note).toMatch(/refused the round/);
    expect(n).toBe(1);
    let k = 0;
    const range: Db = { ...db, finishRound: async () => (k++, Promise.reject(new DbError('finish_round_with_key: A result is out of range', 400, 'P0001'))) };
    const q = progress(await ladderOf());
    await runLadderRound(q, { db: range, key: KEY, play: fakePlayer(), loads: fakeLoads, log: () => {} });
    expect(q.status).toBe('failed');
    expect(k).toBe(1);
  });

  it('(3) a throw inside the round (here the player\'s) ends it as failed with the reason, not running', async () => {
    const ladder = await ladderOf();
    const p = progress(ladder);
    let n = 0;
    const inner = fakePlayer();
    const play: Player = async (m) => {
      if (++n === 5) throw new Error('the player broke');
      return inner(m);
    };
    await runLadderRound(p, { db, key: KEY, play, loads: fakeLoads, log: () => {} });
    expect(p).toMatchObject({ status: 'failed', note: 'the round stopped on an error (the player broke)' });
    expect(p.done).toBe(4);
  });
});
