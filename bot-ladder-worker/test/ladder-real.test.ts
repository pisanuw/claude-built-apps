/**
 * A ladder's round on the real schema (migration 0001 in PGlite, behind bot-ladder's stand-in for the Data API) with
 * the runner's real threads for every match a person's bot plays: AC-88 with the spammer fixture of AC-6 (CR-20), and
 * AC-52 with a bot that throws in `onStart` (CR-22). The house bots' matches among themselves are decided by the
 * stand-in (ladder-fakes.ts), as they say nothing about either case; every other match is played.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgRest, tokenFor } from '../../bot-ladder/test/pglite-rest.ts';
import { SPAMMER } from '../../bot-ladder/test/fixtures/spammer.ts';
import { createDb, isTooLargeMark, REPLAY_CAP_BYTES, type Db } from '../src/db.ts';
import { runLadderRound, type RoundProgress } from '../src/ladder.ts';
import type { MatchSpec } from '../src/protocol.ts';
import { threadLoader, threadPlayer, type Player } from '../src/runner.ts';
import { fakePlayer } from './ladder-fakes.ts';

const S = 'app_bot_ladder';
const KEY = 'test-runner-key-real-0123456789abcdef';
let rest: PgRest;
let db: Db;
const sql = async <T = Record<string, unknown>>(q: string, params: unknown[] = []) => (await rest.db.query<T>(q, params)).rows;

beforeAll(async () => {
  rest = await PgRest.start();
  await sql(`insert into ${S}.runner_keys (key_sha256) values ($1)`, [createHash('sha256').update(KEY).digest('hex')]);
  db = createDb({ url: 'http://db.test/', anonKey: 'anon-key', fetch: rest.fetch() });
}, 60_000);
afterAll(async () => {
  await rest?.db.close();
});

/** A class ladder of its own (it gets the three anchors), with these bots entered by people of their own. */
async function ladderWith(bots: [string, string][]): Promise<{ ladder: string; ids: Map<string, string>; owners: Map<string, string> }> {
  const f = rest.fetch();
  const call = async (who: string, path: string, body: unknown) => {
    const r = await f(`http://db.test/rest/v1/${path}`, { method: 'POST', headers: { authorization: `Bearer ${tokenFor(who)}`, apikey: 'anon', 'content-type': 'application/json', prefer: 'return=representation' }, body: JSON.stringify(body) });
    expect(r.status, await r.clone().text()).toBeLessThan(300);
    return r.json();
  };
  const row = ((await call(randomUUID(), 'rpc/create_class_ladder', { p_name: `Real ${randomUUID().slice(0, 6)}` })) as { ladder_id: string; join_code: string }[])[0];
  const ids = new Map<string, string>();
  const owners = new Map<string, string>();
  for (const [name, source] of bots) {
    const u = randomUUID();
    owners.set(name, u);
    const b = (await call(u, 'bots?select=id', { name })) as { id: string }[];
    const v = (await call(u, 'bot_versions?select=id', { bot_id: b[0].id, source })) as { id: string }[];
    await call(u, 'rpc/join_ladder', { p_code: row.join_code });
    ids.set(name, (await call(u, 'rpc/enter_ladder', { p_ladder: row.ladder_id, p_version: v[0].id })) as string);
  }
  return { ladder: row.ladder_id, ids, owners };
}

/** The real thread player for a match with a person's bot in it; the stand-in for two house bots. */
function mixedPlayer(): Player & { sizes: Map<MatchSpec, number> } {
  const real = threadPlayer();
  const fake = fakePlayer();
  const sizes = new Map<MatchSpec, number>();
  const p = (async (m: MatchSpec) => {
    if (m.a.house && m.b.house) return fake(m);
    const r = await real(m);
    if (r.kind === 'done' && r.outcome.kind === 'replay') sizes.set(m, Buffer.byteLength(JSON.stringify(r.outcome.replay)));
    return r;
  }) as Player & { sizes: Map<MatchSpec, number> };
  p.sizes = sizes;
  return p;
}

const progress = (ladderId: string): RoundProgress => ({ id: 'hub-real', ladderId, by: 'admin', status: 'queued', roundId: null, done: 0, total: 0, note: null });
const entry = async (id: string) => (await sql<{ status: string; rating: string; wins: number; draws: number; losses: number; rounds: number }>(`select * from ${S}.entries where id = $1`, [id]))[0];

describe('a ladder round with real plays', () => {
  it('AC-88 (CR-20), with the spammer fixture of AC-6: each match whose replay is over 100 KB is recorded with its result and the mark with the replay\'s size in bytes, never the replay; the others keep their replays; the round finishes', async () => {
    const { ladder, ids, owners } = await ladderWith([['Spammer', SPAMMER]]);
    const play = mixedPlayer();
    const p = progress(ladder);
    await runLadderRound(p, { db, key: KEY, play, loads: threadLoader(), log: () => {} });
    expect(p).toMatchObject({ status: 'done', done: 36, total: 36 });
    const rows = await sql<{ map_id: string; seed: string; a_side_first: boolean; winner: string; ticks: number; replay: Record<string, unknown> | null; a_version_id: string; b_version_id: string }>(
      `select m.*, (select r.replay from ${S}.replays r where r.match_id = m.id) as replay from ${S}.matches m join ${S}.entries e on e.version_id in (m.a_version_id, m.b_version_id) where e.id = $1 and m.round_id = $2`, [ids.get('Spammer'), p.roundId]);
    expect(rows).toHaveLength(18);
    // The sizes the real plays gave, found by the match's map and seed.
    const spec = [...play.sizes.keys()];
    const sizeOf = (r: (typeof rows)[number]) => spec.filter((m) => m.mapId === r.map_id && m.seed === Number(r.seed)).map((m) => play.sizes.get(m)!);
    let marked = 0;
    for (const r of rows) {
      expect(['a', 'b', 'draw']).toContain(r.winner);
      expect(r.ticks).toBeGreaterThan(0);
      expect(r.replay).not.toBeNull();
      if (isTooLargeMark(r.replay)) {
        marked++;
        expect(r.replay.bytes as number).toBeGreaterThan(REPLAY_CAP_BYTES);
        expect(sizeOf(r)).toContain(r.replay.bytes);
        // Never the replay itself: the mark is its two keys.
        expect(JSON.stringify(r.replay).length).toBeLessThan(60);
      } else {
        // The nearest case: a spammer replay within the cap is kept whole.
        expect(r.replay).toMatchObject({ v: 1, mapId: r.map_id });
        expect(Buffer.byteLength(JSON.stringify(r.replay))).toBeLessThanOrEqual(REPLAY_CAP_BYTES);
      }
    }
    console.log(`AC-88 with the spammer: ${marked} of 18 matches marked too large; sizes ${[...play.sizes.values()].sort((a, b) => a - b).join(', ')}`);
    expect(marked).toBeGreaterThanOrEqual(6);
    // A reader of the ladder (a class ladder: a member, here the spammer's owner) gets the mark through the function
    // that returns the match (AC-26's part, with a public ladder's visitor, is in bot-ladder's schema test).
    const one = rows.find((r) => isTooLargeMark(r.replay))!;
    const mid = (await sql<{ id: string }>(`select id from ${S}.matches where round_id = $1 and map_id = $2 and seed = $3 and a_version_id = $4 and b_version_id = $5 and a_side_first = $6`, [p.roundId, one.map_id, one.seed, one.a_version_id, one.b_version_id, one.a_side_first]))[0].id;
    const got = await rest.fetch()(`http://db.test/rest/v1/rpc/match_replay`, { method: 'POST', headers: { authorization: `Bearer ${tokenFor(owners.get('Spammer')!)}`, apikey: 'anon', 'content-type': 'application/json' }, body: JSON.stringify({ p_match: mid }) });
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual({ tooLarge: true, bytes: one.replay!.bytes });
    expect(await entry(ids.get('Spammer')!)).toMatchObject({ status: 'active', rounds: 1 });
  }, 300_000);

  it('AC-52 (CR-22): a bot that throws in onStart on two of the three maps loses those matches, rated and counted; its rating is below the same bot\'s without the throw; neither is rejected', async () => {
    const PLAIN = 'function onTick(view, api) {}';
    const DODGER = `${PLAIN}\nfunction onStart(info) { if (info.map.id !== 'open-field') throw new Error('not this map'); }`;
    const { ladder, ids } = await ladderWith([['Plain', PLAIN], ['Dodger', DODGER]]);
    const p = progress(ladder);
    await runLadderRound(p, { db, key: KEY, play: mixedPlayer(), loads: threadLoader(), log: () => {} });
    expect(p).toMatchObject({ status: 'done', done: 60, total: 60 });
    const dodger = await entry(ids.get('Dodger')!);
    const plain = await entry(ids.get('Plain')!);
    // 24 matches each. Dodger's 16 off Open field are all losses by its forfeit, counted.
    expect(dodger.status).toBe('active');
    expect(plain.status).toBe('active');
    expect(dodger.wins + dodger.draws + dodger.losses).toBe(24);
    expect(plain.wins + plain.draws + plain.losses).toBe(24);
    expect(dodger.losses).toBeGreaterThanOrEqual(16);
    expect(Number(dodger.rating)).toBeLessThan(Number(plain.rating));
    const rows = await sql<{ map_id: string; winner: string; forfeit: string | null; ticks: number; dodger: string }>(
      `select m.map_id, m.winner, m.forfeit, m.ticks, case when va.id = e.version_id then 'a' else 'b' end as dodger from ${S}.matches m join ${S}.entries e on e.id = $1 join ${S}.bot_versions va on va.id = m.a_version_id where m.round_id = $2 and e.version_id in (m.a_version_id, m.b_version_id)`, [ids.get('Dodger'), p.roundId]);
    expect(rows).toHaveLength(24);
    const off = rows.filter((r) => r.map_id !== 'open-field');
    expect(off).toHaveLength(16);
    for (const r of off) expect(r, r.map_id).toMatchObject({ forfeit: r.dodger, winner: r.dodger === 'a' ? 'b' : 'a', ticks: 0 });
    // The nearest case: on Open field it loads and plays, and none of those is a load forfeit.
    for (const r of rows.filter((x) => x.map_id === 'open-field')) expect(r.ticks).toBeGreaterThan(0);
  }, 300_000);
});
