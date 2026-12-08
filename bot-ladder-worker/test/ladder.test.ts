/**
 * A ladder's round on the hub against the real schema (migration 0001 in PGlite, behind bot-ladder's stand-in for the
 * Data API): AC-52, AC-54, AC-55, AC-56, AC-57 (the key functions as the hub calls them), AC-88 and AC-46's rejection
 * as stored. The matches are decided by the stand-in player (ladder-fakes.ts), so a round takes milliseconds; the
 * real plays are in runner.test.ts and the image's AC-59 sample.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgRest, tokenFor } from '../../bot-ladder/test/pglite-rest.ts';
import { rateRound, storedRating, type RatedGame } from '../../bot-ladder/src/core/index.ts';
import { createDb, DbError, isTooLargeMark, REPLAY_CAP_BYTES, type Db } from '../src/db.ts';
import { forfeitReason, recordOf, runLadderRound, type RoundProgress } from '../src/ladder.ts';
import { planRound, type PlannedMatch } from '../src/plan.ts';
import { TIME_LIMIT_REASON } from '../src/limits.ts';
import { fakeLoads, fakePlayer } from './ladder-fakes.ts';
import { MatchLock, type HeavyLockLike } from '../src/lock.ts';
import type { Player } from '../src/runner.ts';

const S = 'app_bot_ladder';
const KEY = 'test-runner-key-0123456789abcdef';
const HUMAN = '00000000-0000-4000-a000-000000000001';

let rest: PgRest;
let db: Db;
const sql = async <T = Record<string, unknown>>(q: string, params: unknown[] = []) => (await rest.db.query<T>(q, params)).rows;

/** A person's bot entered in a ladder through the page's own requests; returns the entry id. */
async function enter(ladder: string, source: string, name = 'bot'): Promise<string> {
  const user = randomUUID();
  const f = rest.fetch();
  const h = { authorization: `Bearer ${tokenFor(user)}`, apikey: 'anon', 'content-type': 'application/json', prefer: 'return=representation' };
  const bot = (await (await f(`http://db.test/rest/v1/bots?select=id`, { method: 'POST', headers: h, body: JSON.stringify({ name }) })).json()) as { id: string }[];
  const v = (await (await f(`http://db.test/rest/v1/bot_versions?select=id`, { method: 'POST', headers: h, body: JSON.stringify({ bot_id: bot[0].id, source }) })).json()) as { id: string }[];
  const code = codes.get(ladder);
  if (code) expect((await f(`http://db.test/rest/v1/rpc/join_ladder`, { method: 'POST', headers: h, body: JSON.stringify({ p_code: code }) })).status).toBe(200);
  const r = await f(`http://db.test/rest/v1/rpc/enter_ladder`, { method: 'POST', headers: h, body: JSON.stringify({ p_ladder: ladder, p_version: v[0].id }) });
  expect(r.status, await r.clone().text()).toBe(200);
  return (await r.json()) as string;
}

/** A class ladder of its own for a test (it gets the three anchors), so tests do not share standings. */
async function classLadder(): Promise<string> {
  const teacher = randomUUID();
  const r = await rest.fetch()(`http://db.test/rest/v1/rpc/create_class_ladder`, { method: 'POST', headers: { authorization: `Bearer ${tokenFor(teacher)}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_name: `Class ${teacher.slice(0, 6)}` }) });
  const row = ((await r.json()) as { ladder_id: string; join_code: string }[])[0];
  codes.set(row.ladder_id, row.join_code);
  return row.ladder_id;
}
const codes = new Map<string, string>();

const progress = (ladderId: string): RoundProgress => ({ id: 'hub-1', ladderId, by: 'admin', status: 'queued', roundId: null, done: 0, total: 0, note: null });
const lines: string[] = [];
const deps = (extra: Partial<Parameters<typeof runLadderRound>[1]> = {}) => ({ db, key: KEY, play: fakePlayer(), loads: fakeLoads, log: (l: string) => void lines.push(l), ...extra });
const entries = (ladder: string) => sql<{ id: string; status: string; rating: string; wins: number; draws: number; losses: number; rounds: number; reject_reason: string | null; owner_id: string | null }>(`select * from ${S}.entries where ladder_id = $1 and status <> 'withdrawn' order by id`, [ladder]);

beforeAll(async () => {
  rest = await PgRest.start();
  await sql(`insert into ${S}.runner_keys (key_sha256) values ($1)`, [createHash('sha256').update(KEY).digest('hex')]);
  db = createDb({ url: 'http://db.test/', anonKey: 'anon-key', fetch: rest.fetch() });
}, 60_000);
afterAll(async () => {
  await rest?.db.close();
});

describe('a ladder round on the real schema', () => {
  it('AC-54: every planned match goes through record_match_with_key, the ratings are rating.ts\'s in the plan\'s order, and finish_round_with_key stores them and the counts', async () => {
    const ladder = await classLadder();
    const mine = await enter(ladder, 'function onTick() {} // strength 5');
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect(p).toMatchObject({ status: 'done', done: 36, total: 36, note: null });
    const round = (await sql<{ status: string; done: number; total: number; entry_ids: string[] }>(`select * from ${S}.rounds where id = $1`, [p.roundId]))[0];
    expect(round).toMatchObject({ status: 'done', done: 36, total: 36 });
    // 4 entries (the 3 anchors and mine): 6 pairs, each on 3 maps with sides swapped.
    const matches = await sql<{ a_version_id: string; b_version_id: string; map_id: string; seed: string; a_side_first: boolean; winner: string }>(`select * from ${S}.matches where round_id = $1`, [p.roundId]);
    expect(matches).toHaveLength(36);
    expect(await sql(`select 1 from ${S}.replays r join ${S}.matches m on m.id = r.match_id where m.round_id = $1`, [p.roundId])).toHaveLength(36);
    // The ratings again, from what the database recorded, in the plan's order.
    const before = (await sql<{ id: string; version_id: string }>(`select id, version_id from ${S}.entries where ladder_id = $1`, [ladder])).filter((e) => round.entry_ids.includes(e.id));
    const plan = planRound(p.roundId!, before.map((e) => ({ entry_id: e.id, version_id: e.version_id, rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 0, house_key: null, source: null })));
    const byVersion = new Map(before.map((e) => [e.version_id, e.id]));
    const games: RatedGame[] = plan.map((pm) => {
      const m = matches.find((x) => x.a_version_id === pm.x.version_id && x.b_version_id === pm.y.version_id && x.map_id === pm.mapId && x.a_side_first === pm.xFirst)!;
      expect(Number(m.seed)).toBe(pm.seed);
      return { a: byVersion.get(m.a_version_id)!, b: byVersion.get(m.b_version_id)!, score: m.winner === 'a' ? 1 : m.winner === 'b' ? 0 : 0.5 };
    });
    const want = rateRound(new Map(before.map((e) => [e.id, 1000])), games);
    const now = await entries(ladder);
    for (const e of now) {
      expect(Number(e.rating), e.id).toBe(storedRating(want.get(e.id)!));
      expect(e.rounds).toBe(1);
      expect(e.status).toBe('active');
      expect(e.wins + e.draws + e.losses).toBe(18);
    }
    // Mine has strength 5: it beats every anchor, 18 wins; the sum of ratings is kept to within rounding.
    expect(now.find((e) => e.id === mine)).toMatchObject({ wins: 18, draws: 0, losses: 0 });
    expect(Math.abs(now.reduce((s, e) => s + Number(e.rating), 0) - 4000)).toBeLessThanOrEqual(1);
    // A finished round takes no more records and is not finished again (a repeat during a round: AC-55's test).
    const m0 = plan[0];
    await expect(db.recordMatch(KEY, { round: p.roundId!, aVersion: m0.x.version_id, bVersion: m0.y.version_id, mapId: m0.mapId, seed: m0.seed, aSideFirst: true, winner: 'a', ticks: 1, forfeit: null, replay: null })).rejects.toMatchObject({ code: '55006' });
    await expect(db.finishRound(KEY, p.roundId!, [])).rejects.toMatchObject({ code: '55006' });
  });

  it('AC-52: an entry that forfeits every match it plays is rejected with the reason its owner reads, and its games move no rating; one that forfeits some is not', async () => {
    const ladder = await classLadder();
    const bad = await enter(ladder, 'function onTick() {} // forfeit fuel');
    const some = await enter(ladder, 'function onTick() {} // strength 2');
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect(p.status).toBe('done');
    const now = await entries(ladder);
    expect(now.find((e) => e.id === bad)).toMatchObject({ status: 'rejected', reject_reason: forfeitReason(new Set(['over its time budget'])), rounds: 0, wins: 0 });
    expect(forfeitReason(new Set(['over its time budget']))).toMatch(/forfeited every match/);
    expect(now.find((e) => e.id === some)).toMatchObject({ status: 'active', rounds: 1 });
    // Its 24 forfeits are recorded as matches but counted for no one: each other entry's count is its 3 other pairs, 18 games.
    expect(now.filter((e) => e.id !== bad).every((e) => e.wins + e.draws + e.losses === 18)).toBe(true);
    // The owner reads the reason through the select policy on entries.
    const owner = now.find((e) => e.id === bad)!.owner_id!;
    const r = await rest.fetch()(`http://db.test/rest/v1/entries?select=status,reject_reason&id=eq.${bad}`, { headers: { authorization: `Bearer ${tokenFor(owner)}` } });
    expect(await r.json()).toEqual([{ status: 'rejected', reject_reason: forfeitReason(new Set(['over its time budget'])) }]);
    // A load error and memory are causes too.
    expect(forfeitReason(new Set(['out of memory', 'did not load: syntax']))).toBe('It forfeited every match of a round (did not load: syntax, out of memory). Enter a new version to play again.');
  });

  it('AC-52 with a bot that does not load: rejected, its matches recorded as its forfeits with no replay', async () => {
    const ladder = await classLadder();
    const bad = await enter(ladder, 'function onTick( { // load error');
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect((await entries(ladder)).find((e) => e.id === bad)).toMatchObject({ status: 'rejected', reject_reason: forfeitReason(new Set(['did not load: syntax'])) });
    const rows = await sql<{ forfeit: string; ticks: number; has: boolean }>(`select m.forfeit, m.ticks, exists (select 1 from ${S}.replays r where r.match_id = m.id) as has from ${S}.matches m join ${S}.entries e on e.version_id in (m.a_version_id, m.b_version_id) where e.id = $1`, [bad]);
    expect(rows).toHaveLength(18);
    for (const r of rows) expect(r).toMatchObject({ ticks: 0, has: false });
  });

  it('R4.1-3: two entries whose bots both fail to load are both rejected; their matches are no game (both forfeit), so neither rating moves, and the bot that loads gains nothing from them (D-123)', async () => {
    const ladder = await classLadder();
    const one = await enter(ladder, 'function onTick( { // load error', 'one');
    const two = await enter(ladder, 'function onTick() { 10n // load error', 'two');
    const good = await enter(ladder, 'function onTick() {} // strength 5', 'good');
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect(p.status).toBe('done');
    const now = await entries(ladder);
    const reason = forfeitReason(new Set(['did not load: syntax']));
    for (const id of [one, two]) {
      const e = now.find((x) => x.id === id)!;
      expect(e, id).toMatchObject({ status: 'rejected', reject_reason: reason, wins: 0, draws: 0, losses: 0, rounds: 0 });
      expect(Number(e.rating), id).toBe(1000);
    }
    // Another form: the bot that loads gets nothing from the matches against them, only its 18 games with the anchors.
    expect(now.find((e) => e.id === good)).toMatchObject({ status: 'active', wins: 18, draws: 0, losses: 0, rounds: 1 });
    for (const e of now.filter((x) => x.owner_id === null)) expect(e.wins + e.draws + e.losses, e.id).toBe(18);
    // Every planned match is still recorded: 6 entries, 15 pairs, 90 matches; the pair's 6 as forfeits.
    expect((await sql(`select 1 from ${S}.matches where round_id = $1`, [p.roundId]))).toHaveLength(90);
    // The pair's 6 matches: both bots tried, neither loaded, recorded as a draw with both forfeiting (D-123).
    const pair = await sql<{ forfeit: string; winner: string }>(`select m.forfeit, m.winner from ${S}.matches m join ${S}.entries a on a.version_id = m.a_version_id join ${S}.entries b on b.version_id = m.b_version_id where m.round_id = $1 and a.id in ($2, $3) and b.id in ($2, $3)`, [p.roundId, one, two]);
    expect(pair).toHaveLength(6);
    for (const r of pair) expect(r).toEqual({ forfeit: 'both', winner: 'draw' });
    // The nearest case the old code got right: one bot that does not load among loading ones is rejected (the test above).
  });

  it('R4.2-3: a bot that fails to load on the maps it would lose on is rated as losing them; the same bot that plays every map is no better off (D-123)', async () => {
    const ladder = await classLadder();
    const dodger = await enter(ladder, 'function onTick() {} // strength 0 // no load on corridor // no load on ore-rush', 'Dodger');
    const honest = await enter(ladder, 'function onTick() {} // strength 0', 'Honest');
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect(p.status).toBe('done');
    const now = await entries(ladder);
    const d = now.find((e) => e.id === dodger)!;
    const h = now.find((e) => e.id === honest)!;
    // Dodger: 6 losses on Open field and 12 load forfeits against the anchors, 2 draws and 4 forfeits against Honest.
    expect(d).toMatchObject({ status: 'active', wins: 0, draws: 2, losses: 22, rounds: 1 });
    expect(h).toMatchObject({ status: 'active', wins: 4, draws: 2, losses: 18, rounds: 1 });
    expect(Number(d.rating)).toBeLessThan(Number(h.rating));
    // Its forfeits are recorded with the other side the winner, as the standings count them.
    const rows = await sql<{ forfeit: string | null; winner: string }>(`select m.forfeit, m.winner from ${S}.matches m join ${S}.entries e on e.version_id in (m.a_version_id, m.b_version_id) where e.id = $1 and m.round_id = $2 and m.map_id <> 'open-field'`, [dodger, p.roundId]);
    expect(rows).toHaveLength(16);
    for (const r of rows) expect(r.forfeit === 'a' ? r.winner === 'b' : r.winner === 'a').toBe(true);
  });

  it('R4.2-3, another form: a bot that fails to load only as side B is rated as losing those matches and winning the others', async () => {
    const ladder = await classLadder();
    const bot = await enter(ladder, 'function onTick() {} // strength 5 // no load as b', 'Side A only');
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect((await entries(ladder)).find((e) => e.id === bot)).toMatchObject({ status: 'active', wins: 9, draws: 0, losses: 9, rounds: 1 });
  });

  it('R4.2-3: which load error is a game (recordOf): B not loading, or A not loading while B loads, is a rated forfeit; both, or B unknown, is no game', () => {
    const e = (i: number) => ({ entry_id: `00000000-0000-4000-8000-00000000000${i}`, version_id: `00000000-0000-4000-c000-00000000000${i}`, rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 0, house_key: null, source: 'x' });
    const pm = { x: e(1), y: e(2), mapId: 'corridor', seed: 1, xFirst: false } as PlannedMatch;
    const lost = (side: 0 | 1) => ({ kind: 'result', id: 'm', outcome: { kind: 'load-error', side, status: 'error', error: { message: 'x', line: 1 } } }) as unknown as Parameters<typeof recordOf>[2];
    // xFirst false: side A is y.
    expect(recordOf('r', pm, lost(1))).toMatchObject({ noGame: false, xScore: 0, forfeited: [{ who: 'x', cause: 'did not load: error' }], record: { winner: 'b', forfeit: 'a' } });
    expect(recordOf('r', pm, lost(0), { ok: true })).toMatchObject({ noGame: false, xScore: 1, forfeited: [{ who: 'y' }], record: { winner: 'a', forfeit: 'b' } });
    expect(recordOf('r', pm, lost(0), { ok: false, status: 'syntax' })).toMatchObject({ noGame: true, forfeited: [{ who: 'y', cause: 'did not load: error' }, { who: 'x', cause: 'did not load: syntax' }], record: { winner: 'draw', forfeit: 'both' } });
    expect(recordOf('r', pm, lost(0), null)).toMatchObject({ noGame: true, forfeited: [{ who: 'y' }] });
    expect(recordOf('r', pm, lost(0))).toMatchObject({ noGame: true, forfeited: [{ who: 'y' }] });
  });

  it('R4.1-5: a record that failed but was stored is counted when the retry says duplicate; one that fails twice is not counted, logged, and the round still finishes as done', async () => {
    const ladder = await classLadder();
    const mine = await enter(ladder, 'function onTick() {} // strength 5');
    let n = 0;
    const flaky: Db = {
      ...db,
      recordMatch: async (key, m) => {
        n++;
        // Match 1: stored, then the answer is lost (a timeout after the commit). Match 2: fails twice before the database.
        if (n === 1) {
          await db.recordMatch(key, m);
          throw new DbError('record_match_with_key: the database did not answer (timeout)', 0, null);
        }
        if (n === 3 || n === 4) throw new DbError('record_match_with_key: the database did not answer (ECONNRESET)', 0, null);
        return db.recordMatch(key, m);
      },
    };
    const before = lines.length;
    const p = progress(ladder);
    await runLadderRound(p, deps({ db: flaky }));
    expect(p).toMatchObject({ status: 'done', note: null, done: 36 });
    const mine1 = (await entries(ladder)).find((e) => e.id === mine)!;
    // Match 1 counted (the retry answered duplicate); match 2 not counted: 35 games, 17 or 18 of them mine.
    const all = await entries(ladder);
    expect(all.reduce((t, e) => t + e.wins + e.draws + e.losses, 0)).toBe(2 * 35);
    expect((await sql(`select 1 from ${S}.matches where round_id = $1`, [p.roundId]))).toHaveLength(35);
    expect(mine1.rounds).toBe(1);
    const said = lines.slice(before);
    expect(said.filter((l) => /recording failed .*; tried again/.test(l))).toHaveLength(2);
    expect(said.filter((l) => /recording failed .*; not counted/.test(l))).toHaveLength(1);
    expect(said.some((l) => /duplicate/.test(l))).toBe(true);
    expect(said.some((l) => /database refused/.test(l))).toBe(false);
  });

  it('R4.1-7: each match\'s lock is asked with the round\'s last heartbeat: its start, then the time of each stored record; a void match moves it not', async () => {
    const ladder = await classLadder();
    await enter(ladder, 'function onTick() {} // strength 5');
    // A clock that moves one step at each record the database is sent (and not when it is read, TR4-4's check reads it).
    let t = 0;
    const ticking: Db = { ...db, recordMatch: async (k, m) => (t++, db.recordMatch(k, m)) };
    const beats: number[] = [];
    const p = progress(ladder);
    await runLadderRound(p, deps({ db: ticking, now: () => t, beforeMatch: async (beat) => (beats.push(beat), true) }));
    expect(p.status).toBe('done');
    // 36 matches, each asked with the heartbeat of the record before it: 0 (the start), then 1, 2, ... 35.
    expect(beats).toEqual(Array.from({ length: 36 }, (_, i) => i));
    // Another form: a bot over the bound is voided (not recorded), so the match after a void is asked with the same heartbeat.
    const slow = await classLadder();
    await enter(slow, 'function onTick() {} // over the bound');
    t = 0;
    beats.length = 0;
    const q = progress(slow);
    await runLadderRound(q, deps({ db: ticking, now: () => t, beforeMatch: async (beat) => (beats.push(beat), true) }));
    expect(q.status).toBe('done');
    const repeats = beats.filter((b, i) => i > 0 && b === beats[i - 1]).length;
    // 37 plays (AC-46's test): its 18 matches void (the first one twice), the other 18 recorded. So 19 plays follow a
    // void and are asked with the heartbeat before it, less the round's last play: 18 repeats, 19 distinct heartbeats.
    expect(beats).toHaveLength(37);
    expect(repeats).toBe(18);
    expect(beats.every((b, i) => i === 0 || b >= beats[i - 1])).toBe(true);
    expect(new Set(beats).size).toBe(19);
  });

  it('R4.2-4 (2): an answer of duplicate does not move the heartbeat (the database\'s did not move); stored and stored without replay do', async () => {
    const ladder = await classLadder();
    // Its matches as side B do not load, so they are stored with no replay (a big replay is now stored as its mark, CR-20).
    await enter(ladder, 'function onTick() {} // strength 5 // no load as b');
    let n = 0;
    const flaky: Db = {
      ...db,
      recordMatch: async (k, m) => {
        t++;
        // Match 1: stored, then its answer lost; the retry answers duplicate.
        if (++n === 1) {
          await db.recordMatch(k, m);
          throw new DbError('record_match_with_key: the database did not answer (timeout)', 0, null);
        }
        return db.recordMatch(k, m);
      },
    };
    let t = 0;
    const beats: number[] = [];
    const said: string[] = [];
    const p = progress(ladder);
    await runLadderRound(p, deps({ db: flaky, now: () => t, beforeMatch: async (beat) => (beats.push(beat), true), log: (l) => void said.push(l) }));
    expect(p.status).toBe('done');
    // The case named: match 2 is asked with the start's heartbeat (0), not a new one; match 3 with match 2's record.
    expect(beats.slice(0, 3)).toEqual([0, 0, 3]);
    // Another form: the matches with no replay ("stored without replay") move it like any stored one.
    expect(said.filter((l) => /stored without replay/.test(l)).length).toBeGreaterThanOrEqual(8);
    expect(new Set(beats).size).toBe(35);
  });

  it('R4.1-8 (3): a forfeit whose reason is neither time nor memory is named "errors" in the reject reason', () => {
    const e = (i: number) => ({ entry_id: `00000000-0000-4000-8000-00000000000${i}`, version_id: `00000000-0000-4000-c000-00000000000${i}`, rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 0, house_key: null, source: 'x' });
    const pm: PlannedMatch = { x: e(1), y: e(2), mapId: 'open-field', seed: 1, xFirst: true } as PlannedMatch;
    const causeOf = (r: ReturnType<typeof recordOf>) => r.forfeited[0]?.cause ?? null;
    const end = (forfeit: 'a' | 'b' | null, forfeitReason: string | null) => ({ kind: 'result', id: 'm', outcome: { kind: 'replay', replay: { result: { winner: forfeit === 'a' ? 'b' : 'a', ticks: 9, forfeit, forfeitReason } } } }) as unknown as Parameters<typeof recordOf>[2];
    expect(causeOf(recordOf('r', pm, end('a', 'errors')))).toBe('errors');
    expect(causeOf(recordOf('r', pm, end('b', null)))).toBe('errors');
    // The nearest cases the old code got right: fuel and memory, and no forfeit at all.
    expect(causeOf(recordOf('r', pm, end('a', 'fuel')))).toBe('over its time budget');
    expect(causeOf(recordOf('r', pm, end('a', 'memory')))).toBe('out of memory');
    expect(causeOf(recordOf('r', pm, end(null, null)))).toBeNull();
    expect(forfeitReason(new Set(['errors', 'over its time budget']))).toMatch(/\(errors, over its time budget\)/);
  });

  /**
   * A round of 3 anchors and 7 people's entries (270 matches) on a virtual clock: each play, and each of the lock's
   * rests, moves the clock and moves the round's stored times back by as much, so the database's own 10-minute rule
   * sees the time pass. The entry `slow` picks (by id) voids every play, 20 s each; any other match takes 2 s.
   */
  async function slowRound(slow: (ids: string[]) => string) {
    const ladder = await classLadder();
    for (let i = 0; i < 7; i++) await enter(ladder, `function onTick() {} // strength ${i % 3} // slot ${i}`, `bot ${i}`);
    const people = (await sql<{ id: string; source: string }>(`select e.id, v.source from ${S}.entries e join ${S}.bot_versions v on v.id = e.version_id where e.ladder_id = $1 and e.owner_id is not null order by e.id`, [ladder]));
    const slowId = slow(people.map((x) => x.id));
    const slot = /\/\/ slot \d+/.exec(people.find((x) => x.id === slowId)!.source)![0];
    let t = 10_000_000;
    const shift = async (ms: number) => {
      t += ms;
      await sql(`update ${S}.rounds set heartbeat_at = heartbeat_at - make_interval(secs => $1), started_at = started_at - make_interval(secs => $1) where ladder_id = $2 and status = 'running'`, [ms / 1000, ladder]);
    };
    const clock = { now: () => t, sleep: shift };
    let owner: string | null = null;
    const heavy: HeavyLockLike = { startedAt: 0, holder: () => owner, checkerBusyAt: () => null, acquire: async (o) => (owner ? { ok: false, reason: 'busy' } : ((owner = o), { ok: true, release: () => (owner = null) })) };
    const lock = new MatchLock(heavy, clock);
    const inner = fakePlayer();
    const mark = <B extends { source: string }>(b: B): B => (b.source.includes(slot) ? { ...b, source: `${b.source} // over the bound` } : b);
    const play = (async (m: Parameters<Player>[0]) => {
      const r = await inner({ ...m, a: mark(m.a), b: mark(m.b) });
      await shift(r.kind === 'void' ? 20_000 : 2_000);
      return r;
    }) as Player;
    const p = progress(ladder);
    await runLadderRound(p, deps({ play, beforeMatch: (beat) => lock.take(beat), afterMatch: () => lock.free(), now: clock.now }));
    return { p, slowId, ladder, plays: inner.plays.length };
  }

  it('R4.2-1: a bot whose every play is void, at the lowest id of the people\'s entries, no longer stops the round: it finishes and the bot is rejected with AC-46\'s reason', async () => {
    const { p, slowId, ladder } = await slowRound((ids) => ids[0]);
    expect(p).toMatchObject({ status: 'done', done: 270, total: 270 });
    expect((await entries(ladder)).find((e) => e.id === slowId)).toMatchObject({ status: 'rejected', reject_reason: TIME_LIMIT_REASON });
  });

  it('R4.2-1: the nearest case the old order got right: the slow bot at the highest id of the people\'s entries', async () => {
    const { p, slowId, ladder } = await slowRound((ids) => ids[ids.length - 1]);
    expect(p).toMatchObject({ status: 'done', done: 270 });
    expect((await entries(ladder)).find((e) => e.id === slowId)).toMatchObject({ status: 'rejected', reject_reason: TIME_LIMIT_REASON });
  });

  it('AC-46 as stored: a bot over the bound in both plays is voided twice, rejected with "stopped by the server\'s time limit", and its void matches are not recorded', async () => {
    const ladder = await classLadder();
    const slow = await enter(ladder, 'function onTick() {} // over the bound');
    const player = fakePlayer();
    const p = progress(ladder);
    await runLadderRound(p, deps({ play: player }));
    expect(p.status).toBe('done');
    expect((await entries(ladder)).find((e) => e.id === slow)).toMatchObject({ status: 'rejected', reject_reason: TIME_LIMIT_REASON });
    const n = await sql<{ n: number }>(`select count(*)::int as n from ${S}.matches where round_id = $1`, [p.roundId]);
    // 36 planned; its 18 are void (the first voided twice rejects it, its other 17 are not played again).
    expect(n[0].n).toBe(18);
    expect(player.plays.length).toBe(36 + 1);
  });

  it('AC-88 (CR-20): a match whose replay is over 100 KB is recorded with its result and, in place of the replay, the mark with its size; the round goes on', async () => {
    const ladder = await classLadder();
    const big = await enter(ladder, 'function onTick() {} // big replay // strength 4');
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect(p.status).toBe('done');
    const rows = await sql<{ replay: Record<string, unknown> | null; winner: string }>(`select (select r.replay from ${S}.replays r where r.match_id = m.id) as replay, m.winner from ${S}.matches m join ${S}.entries e on e.version_id in (m.a_version_id, m.b_version_id) where e.id = $1 and m.round_id = $2`, [big, p.roundId]);
    expect(rows).toHaveLength(18);
    for (const r of rows) {
      expect(isTooLargeMark(r.replay)).toBe(true);
      expect(r.replay!.bytes as number).toBeGreaterThan(REPLAY_CAP_BYTES);
    }
    // The nearest case: the other 18 matches keep their replays, which are not marks.
    const others = await sql<{ replay: Record<string, unknown> }>(`select r.replay from ${S}.replays r join ${S}.matches m on m.id = r.match_id where m.round_id = $1`, [p.roundId]);
    expect(others).toHaveLength(36);
    expect(others.filter((r) => !isTooLargeMark(r.replay) && r.replay.v === 1)).toHaveLength(18);
    expect((await entries(ladder)).find((e) => e.id === big)).toMatchObject({ status: 'active', wins: 18 });
  });

  it('AC-55: a round that stops halfway keeps its matches, changes no rating, reads as failed after 10 minutes without a heartbeat, blocks nothing; a live one is refused (409 is only for a live round)', async () => {
    const ladder = await classLadder();
    await enter(ladder, 'function onTick() {} // strength 5');
    let n = 0;
    const p = progress(ladder);
    await runLadderRound(p, deps({ beforeMatch: async () => n++ < 10 }));
    expect(p.status).toBe('failed');
    expect(p.note).toMatch(/lock was not had for 8 minutes/);
    expect((await sql(`select 1 from ${S}.matches where round_id = $1`, [p.roundId]))).toHaveLength(10);
    expect((await entries(ladder)).every((e) => Number(e.rating) === 1000 && e.rounds === 0)).toBe(true);
    // AC-54: a repeated record_match_with_key for the same (round, pair, map, side) adds no row.
    const m0 = (await sql<{ a_version_id: string; b_version_id: string; map_id: string; seed: string; a_side_first: boolean }>(`select * from ${S}.matches where round_id = $1 limit 1`, [p.roundId]))[0];
    expect(await db.recordMatch(KEY, { round: p.roundId!, aVersion: m0.a_version_id, bVersion: m0.b_version_id, mapId: m0.map_id, seed: Number(m0.seed), aSideFirst: m0.a_side_first, winner: 'a', ticks: 1, forfeit: null, replay: null })).toBe('duplicate');
    expect((await sql(`select 1 from ${S}.matches where round_id = $1`, [p.roundId]))).toHaveLength(10);
    // Its heartbeat is fresh: a second round is refused while it is live.
    const q = progress(ladder);
    await runLadderRound(q, deps());
    expect(q).toMatchObject({ status: 'refused', note: 'A round is running for this ladder.', roundId: null });
    // Ten minutes without a heartbeat: failed, and the next round starts afresh and finishes.
    await sql(`update ${S}.rounds set heartbeat_at = now() - interval '11 minutes' where id = $1`, [p.roundId]);
    const due = (await db.dueLadders(KEY)) as { ladder_id: string; last_round_status: string }[];
    expect(due.find((d) => d.ladder_id === ladder)!.last_round_status).toBe('failed');
    const r = progress(ladder);
    await runLadderRound(r, deps());
    expect(r.status).toBe('done');
    expect((await sql<{ status: string }>(`select status from ${S}.rounds where id = $1`, [p.roundId]))[0].status).toBe('failed');
    expect((await sql(`select 1 from ${S}.matches where round_id = $1`, [p.roundId]))).toHaveLength(10);
    expect((await entries(ladder)).every((e) => e.rounds === 1)).toBe(true);
  });

  it('AC-56: after a fourth round the first round\'s replays are gone, its matches and the standings stay', async () => {
    const ladder = await classLadder();
    await enter(ladder, 'function onTick() {} // strength 5');
    const ids: string[] = [];
    let standings: unknown = null;
    for (let i = 0; i < 4; i++) {
      const p = progress(ladder);
      await runLadderRound(p, deps());
      expect(p.status).toBe('done');
      ids.push(p.roundId!);
      if (i === 3) standings = await entries(ladder);
    }
    const kept = async (round: string) => (await sql(`select 1 from ${S}.replays r join ${S}.matches m on m.id = r.match_id where m.round_id = $1`, [round])).length;
    expect(await kept(ids[0])).toBe(0);
    expect((await sql(`select 1 from ${S}.matches where round_id = $1`, [ids[0]]))).toHaveLength(36);
    for (const id of ids.slice(1)) expect(await kept(id)).toBe(36);
    expect(await entries(ladder)).toEqual(standings);
    expect((await entries(ladder)).every((e) => e.rounds === 4)).toBe(true);
  });

  it('AC-57: the key functions refuse a wrong or revoked key, and the round does not start', async () => {
    const ladder = await classLadder();
    await enter(ladder, 'function onTick() {} // strength 1');
    const p = progress(ladder);
    await runLadderRound(p, { ...deps(), key: 'a-wrong-key-0123456789abcdef' });
    expect(p.status).toBe('failed');
    await expect(db.dueLadders('a-wrong-key-0123456789abcdef')).rejects.toBeInstanceOf(DbError);
    expect((await sql(`select 1 from ${S}.rounds where ladder_id = $1`, [ladder]))).toHaveLength(0);
  });

  it('AC-51: a ladder with 16 entries (house bots not counted) refuses another with "This ladder is full"; the anchors of every ladder are Rusher, Turtler and Scout and counter, and Idle is in none; a round of 19 plays the capped plan with every entry rated', async () => {
    const ladder = await classLadder();
    for (let i = 0; i < 16; i++) await enter(ladder, `function onTick() {} // strength ${i % 5}`, `bot ${i}`);
    const user = randomUUID();
    const f = rest.fetch();
    const h = { authorization: `Bearer ${tokenFor(user)}`, 'content-type': 'application/json', prefer: 'return=representation' };
    const bot = (await (await f(`http://db.test/rest/v1/bots?select=id`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'one more' }) })).json()) as { id: string }[];
    const v = (await (await f(`http://db.test/rest/v1/bot_versions?select=id`, { method: 'POST', headers: h, body: JSON.stringify({ bot_id: bot[0].id, source: 'x' }) })).json()) as { id: string }[];
    await f(`http://db.test/rest/v1/rpc/join_ladder`, { method: 'POST', headers: h, body: JSON.stringify({ p_code: codes.get(ladder) }) });
    const full = await f(`http://db.test/rest/v1/rpc/enter_ladder`, { method: 'POST', headers: h, body: JSON.stringify({ p_ladder: ladder, p_version: v[0].id }) });
    expect(full.status).toBe(400);
    expect(((await full.json()) as { message: string }).message).toBe('This ladder is full');
    const keysOf = async (l: string) => (await sql<{ house_key: string }>(`select b.house_key from ${S}.entries e join ${S}.bots b on b.id = e.bot_id where e.ladder_id = $1 and b.house_key is not null order by 1`, [l])).map((r) => r.house_key);
    for (const l of [HUMAN, '00000000-0000-4000-a000-000000000002', ladder]) expect(await keysOf(l), l).toEqual(['rusher', 'scout', 'turtler']);
    expect(await sql(`select 1 from ${S}.entries e join ${S}.bots b on b.id = e.bot_id where b.house_key = 'idle'`)).toHaveLength(0);
    // The round: 19 entries, 171 pairs, over the cap of 300 matches: 50 pairs, every entry in at least one.
    const p = progress(ladder);
    await runLadderRound(p, deps());
    expect(p).toMatchObject({ status: 'done', total: 300, done: 300 });
    const now = await entries(ladder);
    expect(now).toHaveLength(19);
    for (const e of now) {
      expect(e.rounds, e.id).toBe(1);
      expect(e.wins + e.draws + e.losses, e.id).toBeGreaterThanOrEqual(6);
    }
    // The anchors' ratings moved like any entry's.
    expect(now.filter((e) => e.owner_id === null).some((e) => Number(e.rating) !== 1000)).toBe(true);
  });

  it('a ladder that does not exist is refused as not found; the public ladder\'s round plays its anchors and entries', async () => {
    const p = progress(randomUUID());
    await runLadderRound(p, deps());
    expect(p).toMatchObject({ status: 'refused', note: 'No such ladder.' });
    await enter(HUMAN, 'function onTick() {} // strength 1');
    const q = progress(HUMAN);
    await runLadderRound(q, deps());
    expect(q).toMatchObject({ status: 'done', total: 36 });
  });
});
