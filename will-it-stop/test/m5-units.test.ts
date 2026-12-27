/**
 * Milestone 5's pieces without the page: the rows a settled bet becomes and the account's queue (lib/saves.ts), the
 * database calls through a fake supabase-js query builder (lib/cloud.ts, with S3-1's paged reads), the numbers of
 * "My record" and the admin panel's list (core/stats.ts, AC-41 and AC-46), and the guest's bets at a sign-in
 * (lib/history.ts, AC-40 "Guest bets").
 */
import { describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { dayDate, dayOfDate, todaysFive } from '../src/core/day';
import { mostWrong, percent, statsOf, type StatRow } from '../src/core/stats';
import { MAX_PAGES, NotAdmin, PAGE, readPaged, ROW_COLUMNS, supabaseCloud, type DbClient, type Query } from '../src/lib/cloud';
import { dayKeyOf, keepPast, pastKeyOf, readDay, readPast, storedDay, writeDay, type Bet, type KV } from '../src/lib/day-store';
import { ASKED_KEY, historyRows, markAsked, moveGuestToAccount, readAsked, unaskedGuestRows } from '../src/lib/history';
import { moreKeyOf, readMore, writeMore, type MoreBet } from '../src/lib/more-store';
import { asRow, betOfRow, dequeue, enqueue, queueKeyOf, readQueue, rowKey, rowOfDaily, rowOfMore, writeQueue, type ResultRow } from '../src/lib/saves';

const bank = loadBank();
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
};
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const bet = (id: number, over: Partial<Bet> = {}): Bet => ({
  id,
  side: 'stops',
  stake: 10,
  correct: true,
  bonus: null,
  bonusCorrect: null,
  chipsDelta: 10,
  at: '2026-12-26T10:00:00.000Z',
  ...over,
});
const moreBet = (id: number, over: Partial<MoreBet> = {}): MoreBet => ({ id, side: 'forever', correct: false, at: '2026-12-28T09:00:00.000Z', ...over });
const row = (over: Partial<ResultRow> = {}): ResultRow => ({
  day: '2026-12-26',
  puzzle_id: 7,
  mode: 'daily',
  side: 'stops',
  stake: 10,
  bonus: null,
  correct: true,
  bonus_correct: null,
  chips_delta: 10,
  ...over,
});

describe('day numbers and dates', () => {
  it('dayOfDate is the inverse of dayDate, across a month and a year', () => {
    for (const n of [1, 6, 7, 37, 60, 61, 400]) expect(dayOfDate(dayDate(n))).toBe(n);
    expect(dayOfDate('2026-12-26')).toBe(1);
    expect(dayOfDate('2027-01-01')).toBe(7);
  });
});

describe('lib/saves.ts: rows and the queue (AC-40, "Saving")', () => {
  it('a settled daily bet becomes its row: the set\'s date, stake, bonus and chips as played', () => {
    expect(rowOfDaily(bet(42, { side: 'forever', stake: 25, correct: true, bonus: 'grows', bonusCorrect: true, chipsDelta: 35 }), 3)).toEqual({
      day: '2026-12-28',
      puzzle_id: 42,
      mode: 'daily',
      side: 'forever',
      stake: 25,
      bonus: 'grows',
      correct: true,
      bonus_correct: true,
      chips_delta: 35,
    });
  });

  it('a "More programs" bet becomes a more row: no stake, bonus or chips, on the UTC day of its time', () => {
    expect(rowOfMore(moreBet(9, { at: '2027-01-02T23:59:59.000Z', correct: true, side: 'stops' }))).toEqual({
      day: '2027-01-02',
      puzzle_id: 9,
      mode: 'more',
      side: 'stops',
      stake: 0,
      bonus: null,
      correct: true,
      bonus_correct: null,
      chips_delta: 0,
    });
  });

  it('rowKey: a daily row per day and program, a more row per program (as the database\'s unique rules)', () => {
    expect(rowKey(row())).toBe('daily:2026-12-26:7');
    expect(rowKey(row({ day: '2026-12-27' }))).not.toBe(rowKey(row()));
    expect(rowKey(row({ mode: 'more', day: '2026-12-27' }))).toBe(rowKey(row({ mode: 'more', day: '2026-12-30' })));
    expect(rowKey(row({ mode: 'more' }))).not.toBe(rowKey(row()));
  });

  it('betOfRow: the database\'s row as the browser\'s bet, with its time, or the one given', () => {
    expect(betOfRow(row({ bonus: 'short', bonus_correct: false, created_at: '2026-12-26T11:00:00Z' }), 'x')).toEqual(
      bet(7, { bonus: 'short', bonusCorrect: false, at: '2026-12-26T11:00:00Z' }),
    );
    expect(betOfRow(row({ bonus: null, bonus_correct: true }), 'given').bonusCorrect).toBeNull();
    expect(betOfRow(row(), 'given').at).toBe('given');
  });

  it('asRow keeps a well-formed row (and its id and time) and drops anything else', () => {
    expect(asRow({ ...row(), id: 'u', created_at: 't', user_id: 'dropped' })).toEqual({ ...row(), id: 'u', created_at: 't' });
    expect(asRow(row({ bonus: 'circle', bonus_correct: false }))).toEqual(row({ bonus: 'circle', bonus_correct: false }));
    for (const bad of [
      null,
      7,
      'row',
      { ...row(), day: '2026-1-2' },
      { ...row(), day: 20261226 },
      { ...row(), puzzle_id: 1.5 },
      { ...row(), puzzle_id: '7' },
      { ...row(), mode: 'challenge' },
      { ...row(), side: 'maybe' },
      { ...row(), stake: 5 },
      { ...row(), correct: 'yes' },
      { ...row(), bonus: 'huge' },
      { ...row(), bonus_correct: 1 },
      { ...row(), chips_delta: '10' },
    ])
      expect(asRow(bad)).toBeNull();
    expect(asRow({ ...row(), id: 5, created_at: 6 })).toEqual(row());
  });

  it('the queue is per account, keeps one row of a kind, oldest first, and survives a broken store', () => {
    const s = memory();
    enqueue(s, A, row({ puzzle_id: 1 }));
    enqueue(s, A, row({ puzzle_id: 2 }));
    enqueue(s, A, row({ puzzle_id: 1, side: 'forever' }));
    enqueue(s, B, row({ puzzle_id: 3 }));
    expect(readQueue(s, A).map((r) => [r.puzzle_id, r.side])).toEqual([
      [1, 'stops'],
      [2, 'stops'],
    ]);
    expect(readQueue(s, B).map((r) => r.puzzle_id)).toEqual([3]);
    expect(queueKeyOf(A)).toBe(`wis.saves.${A}`);
    dequeue(s, A, row({ puzzle_id: 1, side: 'forever' }));
    expect(readQueue(s, A).map((r) => r.puzzle_id)).toEqual([2]);
    const before = s.map.get(queueKeyOf(A));
    dequeue(s, A, row({ puzzle_id: 99 }));
    expect(s.map.get(queueKeyOf(A))).toBe(before);
    s.set(queueKeyOf(A), '{not json');
    expect(readQueue(s, A)).toEqual([]);
    s.set(queueKeyOf(A), '{"a":1}');
    expect(readQueue(s, A)).toEqual([]);
    writeQueue(s, A, [row(), { bad: true } as unknown as ResultRow]);
    expect(readQueue(s, A)).toEqual([row()]);
  });
});

/** A fake of the supabase-js calls cloud.ts makes: it records each chain and answers from `answer`. */
function fakeDb(answer: (chain: { table: string; calls: [string, unknown[]][] }) => { data: unknown; error: { code?: string; message?: string } | null } | Promise<never>) {
  const chains: { table: string; calls: [string, unknown[]][] }[] = [];
  const rpcs: string[] = [];
  let rpcAnswer: (fn: string) => { data: unknown; error: { code?: string; message?: string } | null } = () => ({ data: null, error: null });
  const query = (chain: { table: string; calls: [string, unknown[]][] }): Query => {
    const step =
      (name: string) =>
      (...args: unknown[]) => {
        chain.calls.push([name, args]);
        return q;
      };
    const q: Query = {
      select: step('select'),
      insert: step('insert'),
      delete: step('delete'),
      eq: step('eq'),
      order: step('order'),
      range: step('range'),
      limit: step('limit'),
      maybeSingle: step('maybeSingle'),
      then: (ok, bad) => Promise.resolve().then(() => answer(chain)).then(ok, bad),
    };
    return q;
  };
  const client: DbClient = {
    from(table) {
      const chain = { table, calls: [] as [string, unknown[]][] };
      chains.push(chain);
      return query(chain);
    },
    rpc(fn) {
      rpcs.push(fn);
      return Promise.resolve(rpcAnswer(fn));
    },
  };
  return { client, chains, rpcs, setRpc: (f: typeof rpcAnswer) => (rpcAnswer = f) };
}
const called = (chain: { calls: [string, unknown[]][] }, name: string) => chain.calls.filter(([n]) => n === name).map(([, a]) => a);

describe('lib/cloud.ts through a fake query builder', () => {
  it('save: the row with its account, and nothing the page did not set (id, time)', async () => {
    const db = fakeDb(() => ({ data: null, error: null }));
    expect(await supabaseCloud(db.client, A).save({ ...row(), id: 'x', created_at: 'y' })).toEqual({ kind: 'saved' });
    expect(db.chains[0].table).toBe('results');
    expect(called(db.chains[0], 'insert')).toEqual([[{ user_id: A, ...row() }]]);
  });

  it('save refused as a duplicate (23505): the database\'s row is read back (daily by day and program, more by program)', async () => {
    const theirs = { ...row({ side: 'forever', correct: false, chips_delta: -10 }), id: 'r1', created_at: '2026-12-26T09:00:00Z' };
    const db = fakeDb((c) => (called(c, 'insert').length ? { data: null, error: { code: '23505', message: 'duplicate key' } } : { data: [theirs], error: null }));
    const cloud = supabaseCloud(db.client, A);
    expect(await cloud.save(row())).toEqual({ kind: 'duplicate', row: theirs });
    expect(called(db.chains[1], 'select')).toEqual([[ROW_COLUMNS]]);
    expect(called(db.chains[1], 'eq')).toEqual([
      ['user_id', A],
      ['mode', 'daily'],
      ['puzzle_id', 7],
      ['day', '2026-12-26'],
    ]);
    expect(called(db.chains[1], 'limit')).toEqual([[1]]);
    await cloud.save(row({ mode: 'more', day: '2026-12-29' }));
    expect(called(db.chains[3], 'eq')).toEqual([
      ['user_id', A],
      ['mode', 'more'],
      ['puzzle_id', 7],
    ]);
  });

  it('a duplicate whose row cannot be read is still a duplicate, with no row', async () => {
    let n = 0;
    const db = fakeDb(() => (n++ === 0 ? { data: null, error: { code: '23505' } } : Promise.reject(new Error('offline'))));
    expect(await supabaseCloud(db.client, A).save(row())).toEqual({ kind: 'duplicate', row: null });
    let m = 0;
    const db2 = fakeDb(() => (m++ === 0 ? { data: null, error: { code: '23505' } } : { data: [], error: null }));
    expect(await supabaseCloud(db2.client, A).save(row())).toEqual({ kind: 'duplicate', row: null });
  });

  it('daily_limit (P0001) is a limit; another P0001, the network, the session and a refused policy are failures', async () => {
    const answer = async (error: { code?: string; message?: string } | null | 'throw') => {
      const db = fakeDb(() => (error === 'throw' ? Promise.reject(new Error('offline')) : { data: null, error }));
      return (await supabaseCloud(db.client, A).save(row())).kind;
    };
    expect(await answer({ code: 'P0001', message: 'daily_limit' })).toBe('limit');
    expect(await answer({ code: 'P0001', message: 'something else' })).toBe('failed');
    expect(await answer({ code: 'P0001' })).toBe('failed');
    expect(await answer({ code: '42501', message: 'new row violates row-level security policy' })).toBe('failed');
    expect(await answer({ code: 'PGRST301', message: 'JWT expired' })).toBe('failed');
    expect(await answer({ message: 'Failed to fetch' })).toBe('failed');
    expect(await answer('throw')).toBe('failed');
    // A row the database can never take leaves the queue (it would otherwise be sent at every load).
    expect(await answer({ code: '23514', message: 'check constraint' })).toBe('rejected');
    expect(await answer({ code: '22P02', message: 'invalid input' })).toBe('rejected');
    expect(await answer({ code: '23502' })).toBe('rejected');
  });

  it('daily(day): the person\'s daily rows of that date, in the order made; a failed read throws', async () => {
    const db = fakeDb(() => ({ data: [row(), { junk: 1 }], error: null }));
    expect(await supabaseCloud(db.client, A).daily('2026-12-26')).toEqual([row()]);
    expect(called(db.chains[0], 'eq')).toEqual([
      ['user_id', A],
      ['mode', 'daily'],
      ['day', '2026-12-26'],
    ]);
    expect(called(db.chains[0], 'order')).toEqual([['created_at'], ['id']]);
    const bad = fakeDb(() => ({ data: null, error: { message: 'down' } }));
    await expect(supabaseCloud(bad.client, A).daily('2026-12-26')).rejects.toThrow('down');
    const bare = fakeDb(() => ({ data: null, error: {} }));
    await expect(supabaseCloud(bare.client, A).daily('2026-12-26')).rejects.toThrow('read failed');
    const none = fakeDb(() => ({ data: null, error: null }));
    expect(await supabaseCloud(none.client, A).daily('2026-12-26')).toEqual([]);
  });

  /** A Data API holding `n` rows that answers a range with at most `cap` of them. */
  const capped = (n: number, cap: number) => {
    const all = Array.from({ length: n }, (_, i) => ({ ...row({ mode: 'more', puzzle_id: i + 1 }), id: `r${i}` }));
    return fakeDb((c) => {
      const [[from, to]] = called(c, 'range') as [number, number][];
      return { data: all.slice(from, Math.min(to + 1, from + cap)), error: null };
    });
  };

  it.each([
    [1001, 1000, 3],
    [1001, 500, 4],
    [1000, 1000, 2],
    [0, 1000, 1],
    [2500, 1000, 4],
  ])('S3-1: all() with %i rows and a cap of %i reads every row, in %i pages, asking for 1,000 each', async (n, cap, pages) => {
    const db = capped(n, cap);
    const got = await supabaseCloud(db.client, A).all();
    expect(got.map((r) => r.puzzle_id)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    expect(db.chains).toHaveLength(pages);
    for (const c of db.chains) {
      expect(called(c, 'select')).toEqual([[ROW_COLUMNS]]);
      expect(called(c, 'eq')).toEqual([['user_id', A]]);
      expect(called(c, 'order')).toEqual([['created_at'], ['id']]);
      const [[from, to]] = called(c, 'range') as [number, number][];
      expect(to - from + 1).toBe(PAGE);
    }
    // The next page starts after the rows received, not after the rows asked for.
    expect(db.chains.map((c) => (called(c, 'range')[0] as number[])[0])).toEqual(Array.from({ length: pages }, (_, k) => Math.min(k * cap, n)));
  });

  it('readPaged: a page that fails throws; a reader that never ends is stopped after MAX_PAGES', async () => {
    await expect(readPaged(async () => ({ data: null, error: { message: 'no' } }))).rejects.toThrow('no');
    await expect(readPaged(async () => ({ data: null, error: {} }))).rejects.toThrow('read failed');
    let n = 0;
    await expect(
      readPaged(async () => {
        n++;
        return { data: [row()], error: null };
      }),
    ).rejects.toThrow('too many pages');
    expect(n).toBe(MAX_PAGES);
    // Rows that are not rows are dropped, but still move the reader on.
    let k = 0;
    expect(await readPaged(async () => ({ data: k++ === 0 ? [{ junk: true }, row()] : [], error: null }))).toEqual([row()]);
  });

  it('person(): the person\'s first and last seen, or null; deleteAll() only this account\'s rows', async () => {
    const db = fakeDb((c) => (c.table === 'people' ? { data: { first_seen: 'f', last_seen: 'l', user_id: A }, error: null } : { data: null, error: null }));
    const cloud = supabaseCloud(db.client, A);
    expect(await cloud.person()).toEqual({ first_seen: 'f', last_seen: 'l' });
    expect(called(db.chains[0], 'select')).toEqual([['first_seen,last_seen']]);
    expect(called(db.chains[0], 'eq')).toEqual([['user_id', A]]);
    expect(called(db.chains[0], 'maybeSingle')).toEqual([[]]);
    await cloud.deleteAll();
    expect(db.chains[1].table).toBe('results');
    expect(called(db.chains[1], 'delete')).toEqual([[]]);
    expect(called(db.chains[1], 'eq')).toEqual([['user_id', A]]);
    const none = fakeDb(() => ({ data: null, error: null }));
    expect(await supabaseCloud(none.client, A).person()).toBeNull();
    const odd = fakeDb(() => ({ data: { first_seen: 1, last_seen: 'l' }, error: null }));
    expect(await supabaseCloud(odd.client, A).person()).toBeNull();
    const bad = fakeDb(() => ({ data: null, error: { message: 'x' } }));
    await expect(supabaseCloud(bad.client, A).person()).rejects.toThrow('x');
    await expect(supabaseCloud(bad.client, A).deleteAll()).rejects.toThrow('x');
    const bare = fakeDb(() => ({ data: null, error: {} }));
    await expect(supabaseCloud(bare.client, A).person()).rejects.toThrow('read failed');
    await expect(supabaseCloud(bare.client, A).deleteAll()).rejects.toThrow('delete failed');
  });

  it('touch(): touch_person; the admin calls: their data, NotAdmin for 42501, an error otherwise', async () => {
    const db = fakeDb(() => ({ data: null, error: null }));
    const cloud = supabaseCloud(db.client, A);
    await cloud.touch();
    expect(db.rpcs).toEqual(['touch_person']);
    db.setRpc((fn) => ({ data: fn === 'admin_stats' ? { people: 1, new_7_days: 0, saved_bets: 2, crowd_bets: 3 } : fn === 'admin_users' ? null : [{ puzzle_id: 1, stops: 1, forever: 2 }], error: null }));
    expect(await cloud.adminStats()).toEqual({ people: 1, new_7_days: 0, saved_bets: 2, crowd_bets: 3 });
    expect(await cloud.adminUsers()).toEqual([]);
    expect(await cloud.adminTallies()).toEqual([{ puzzle_id: 1, stops: 1, forever: 2 }]);
    db.setRpc(() => ({ data: null, error: null }));
    expect(await cloud.adminTallies()).toEqual([]);
    db.setRpc(() => ({ data: null, error: { code: '42501', message: 'not_admin' } }));
    await expect(cloud.adminStats()).rejects.toBeInstanceOf(NotAdmin);
    db.setRpc(() => ({ data: null, error: { code: '500', message: 'boom' } }));
    await expect(cloud.adminUsers()).rejects.toThrow('boom');
    await expect(cloud.adminUsers()).rejects.not.toBeInstanceOf(NotAdmin);
    db.setRpc(() => ({ data: null, error: {} }));
    await expect(cloud.adminTallies()).rejects.toThrow('admin_tallies');
  });
});

describe('core/stats.ts: AC-41\'s numbers on a fixture history', () => {
  const five = (n: number) => todaysFive(bank, n);
  const daily = (n: number, k: number, stake: number, correct: boolean, bonusCorrect: boolean | null = null): StatRow => ({
    day: dayDate(n),
    puzzle_id: five(n)[k].id,
    mode: 'daily',
    stake,
    correct,
    bonus_correct: bonusCorrect,
  });
  const more = (id: number, correct: boolean): StatRow => ({ day: dayDate(9), puzzle_id: id, mode: 'more', stake: 0, correct, bonus_correct: null });
  // Day 10 (today): all five at 10: right (with the bonus), right, wrong, right, wrong: 120.
  // Day 9: all five at 25, all right: 225 (the best day).
  // Day 8: four bets at 10: right, right, wrong, wrong: 100 (and the streak stops there).
  // Day 5, the loan: lose 50, lose 50, the house lends 10, win 10 with the bonus: 30.
  const fixture: StatRow[] = [
    daily(10, 0, 10, true, true),
    daily(10, 1, 10, true),
    daily(10, 2, 10, false),
    daily(10, 3, 10, true),
    daily(10, 4, 10, false),
    ...[0, 1, 2, 3, 4].map((k) => daily(9, k, 25, true)),
    daily(8, 0, 10, true),
    daily(8, 1, 10, true),
    daily(8, 2, 10, false),
    daily(8, 3, 10, false),
    // Out of set order on purpose: the replay goes by tier.
    daily(5, 2, 10, true, true),
    daily(5, 1, 50, false),
    daily(5, 0, 50, false),
    more(900, true),
    more(901, false),
    more(902, true),
  ];

  it('days played, the streak, the best day, bets and percent right, and each stake: equal to the numbers worked by hand', () => {
    expect(statsOf(fixture, bank, 10)).toEqual({
      daysPlayed: 4,
      streak: 2,
      bestDay: 225,
      daily: { bets: 17, right: 11 },
      more: { bets: 3, right: 2 },
      stakes: { 10: { bets: 10, right: 6 }, 25: { bets: 5, right: 5 }, 50: { bets: 2, right: 0 } },
    });
    expect(percent({ bets: 17, right: 11 })).toBe(65);
    expect(percent({ bets: 3, right: 2 })).toBe(67);
    expect(percent({ bets: 0, right: 0 })).toBeNull();
  });

  it('the loan day replays to 30 in set order; out of order it would be 20', () => {
    const loan = fixture.filter((r) => r.day === dayDate(5));
    expect(statsOf(loan, bank, 5).bestDay).toBe(30);
    // The nearest case: the same bets with the win first, as if played so (100 + 20 - 50 - 50 = 20).
    const winFirst = [daily(5, 0, 10, true, true), daily(5, 1, 50, false), daily(5, 2, 50, false)];
    expect(statsOf(winFirst, bank, 5).bestDay).toBe(20);
  });

  it('the streak ends today or yesterday, and counts only days with all five', () => {
    expect(statsOf(fixture, bank, 11).streak).toBe(2);
    expect(statsOf(fixture, bank, 12).streak).toBe(0);
    expect(statsOf(fixture.filter((r) => r.day !== dayDate(10)), bank, 10).streak).toBe(1);
    expect(statsOf(fixture.filter((r) => r.day !== dayDate(10)), bank, 11).streak).toBe(0);
    expect(statsOf([], bank, 10)).toEqual({ daysPlayed: 0, streak: 0, bestDay: null, daily: { bets: 0, right: 0 }, more: { bets: 0, right: 0 }, stakes: { 10: { bets: 0, right: 0 }, 25: { bets: 0, right: 0 }, 50: { bets: 0, right: 0 } } });
  });

  it('"More programs" bets count apart and never in days, the best day or the stakes; a program not in the bank goes last', () => {
    const s = statsOf([more(1, true), more(2, true)], bank, 10);
    expect(s).toMatchObject({ daysPlayed: 0, bestDay: null, daily: { bets: 0 }, more: { bets: 2, right: 2 } });
    const odd = statsOf([{ ...daily(5, 0, 50, false), puzzle_id: 99999 }, daily(5, 1, 10, true)], bank, 5);
    expect(odd.bestDay).toBe(60);
  });

  it('1,001 rows from the paged read count in full', () => {
    const rows = Array.from({ length: 1001 }, (_, i) => more(i + 1, i % 2 === 0));
    expect(statsOf(rows, bank, 10).more).toEqual({ bets: 1001, right: 501 });
  });
});

describe('core/stats.ts mostWrong (AC-46)', () => {
  const stopsIds = bank.filter((p) => p.verdict === 'stops').map((p) => p.id);
  const foreverIds = bank.filter((p) => p.verdict !== 'stops').map((p) => p.id);

  it('at least 10 bets; by the share on the wrong side, then more bets, then the lower id; up to 10', () => {
    const [s1, s2, s3, s4] = stopsIds;
    const [f1, f2] = foreverIds;
    const tallies = [
      { puzzle_id: s1, stops: 2, forever: 8 }, // 80% wrong, 10 bets
      { puzzle_id: s2, stops: 4, forever: 16 }, // 80% wrong, 20 bets: before s1
      { puzzle_id: f1, stops: 9, forever: 0 }, // 9 bets: left out
      { puzzle_id: f2, stops: 9, forever: 1 }, // 90% wrong (a never-stopper called "stops")
      { puzzle_id: s3, stops: 10, forever: 0 }, // 0% wrong
      { puzzle_id: s4, stops: 2, forever: 8 }, // ties s1: the lower id first
      { puzzle_id: 99999, stops: 0, forever: 50 }, // not in the bank
    ];
    const got = mostWrong(tallies, bank);
    const tie = [s1, s4].sort((a, b) => a - b);
    expect(got).toEqual([
      { id: f2, bets: 10, wrong: 9 },
      { id: s2, bets: 20, wrong: 16 },
      { id: tie[0], bets: 10, wrong: 8 },
      { id: tie[1], bets: 10, wrong: 8 },
      { id: s3, bets: 10, wrong: 0 },
    ]);
    const many = stopsIds.slice(0, 15).map((id, i) => ({ puzzle_id: id, stops: 10, forever: i }));
    expect(mostWrong(many, bank)).toHaveLength(10);
    expect(mostWrong(many, bank)[0].wrong).toBe(14);
    expect(mostWrong(many, bank, 3)).toHaveLength(3);
  });

  it('shares are compared exactly: 1 of 3 is above 33 of 100', () => {
    const [a, b] = stopsIds;
    expect(mostWrong([{ puzzle_id: a, stops: 67, forever: 33 }, { puzzle_id: b, stops: 20, forever: 10 }], bank).map((f) => f.id)).toEqual([b, a]);
  });
});

describe('lib/history.ts: the guest\'s bets at a sign-in (AC-40, "Guest bets")', () => {
  const ids = todaysFive(bank, 3).map((p) => p.id);
  const day3 = (bets: Bet[], owner = 'guest', at = bets.length) => ({ v: 1 as const, owner, day: 3, ids, bets, at });
  const t = Date.parse('2026-12-28T12:00:00Z');

  it('historyRows: past days, the stored day (not twice, never an open bet) and "More programs"', () => {
    const s = memory();
    keepPast(s, { v: 1, owner: 'guest', day: 1, ids: [], bets: [bet(1), bet(2, { open: true })], at: 0 });
    writeDay(s, day3([bet(ids[0]), bet(ids[1], { open: true })], 'guest', 1), t);
    writeMore(s, { v: 1, owner: 'guest', played: [moreBet(500)] });
    expect(historyRows(s, 'guest').map(rowKey)).toEqual(['daily:2026-12-26:1', `daily:2026-12-28:${ids[0]}`, 'more:500']);
    expect(historyRows(s, A)).toEqual([]);
  });

  it('unaskedGuestRows and markAsked: "No" leaves them as guest results, not asked again; a broken list reads empty', () => {
    const s = memory();
    writeDay(s, day3([bet(ids[0]), bet(ids[1])]), t);
    expect(unaskedGuestRows(s)).toHaveLength(2);
    markAsked(s, unaskedGuestRows(s));
    expect(unaskedGuestRows(s)).toEqual([]);
    expect(historyRows(s, 'guest')).toHaveLength(2);
    writeDay(s, day3([bet(ids[0]), bet(ids[1]), bet(ids[2])]), t);
    expect(unaskedGuestRows(s).map((r) => r.puzzle_id)).toEqual([ids[2]]);
    s.set(ASKED_KEY, 'nope');
    expect(readAsked(s).size).toBe(0);
    s.set(ASKED_KEY, '{"a":1}');
    expect(readAsked(s).size).toBe(0);
    s.set(ASKED_KEY, '["x", 3]');
    expect([...readAsked(s)]).toEqual(['x']);
  });

  it('"Yes" with no account record here: the guest\'s day becomes the account\'s, queued; the guest starts afresh', () => {
    const s = memory();
    keepPast(s, { v: 1, owner: 'guest', day: 1, ids: [], bets: [bet(1)], at: 0 });
    writeDay(s, day3([bet(ids[0]), bet(ids[1])]), t);
    writeMore(s, { v: 1, owner: 'guest', played: [moreBet(500)] });
    const queued = moveGuestToAccount(s, A, t);
    expect(queued.map(rowKey)).toEqual(['daily:2026-12-26:1', `daily:2026-12-28:${ids[0]}`, `daily:2026-12-28:${ids[1]}`, 'more:500']);
    expect(readQueue(s, A).map(rowKey)).toEqual(queued.map(rowKey));
    expect(readDay(s, 3, A)?.bets.map((b) => b.id)).toEqual([ids[0], ids[1]]);
    expect(readPast(s, A).days.map((d) => d.day)).toEqual([1]);
    expect(readMore(s, A).played.map((b) => b.id)).toEqual([500]);
    expect(s.get(dayKeyOf('guest'))).toBeNull();
    expect(s.get(pastKeyOf('guest'))).toBeNull();
    expect(s.get(moreKeyOf('guest'))).toBeNull();
    expect(storedDay(s, 'guest')).toBeNull();
    expect(historyRows(s, 'guest')).toEqual([]);
  });

  it('"Yes" when the account already has a day record here: the account\'s bet wins; the guest\'s fills only what it has not bet', () => {
    const s = memory();
    // The account bet programs 1 and 2 of day 3 on this computer; the guest bet 1, 2 and 3 (differently).
    writeDay(s, day3([bet(ids[0], { side: 'forever', correct: false, chipsDelta: -10 }), bet(ids[1])], A), t);
    writeDay(s, day3([bet(ids[0]), bet(ids[1], { stake: 25, chipsDelta: 25 }), bet(ids[2])]), t);
    const queued = moveGuestToAccount(s, A, t);
    expect(queued.map((r) => r.puzzle_id)).toEqual([ids[2]]);
    const mine = readDay(s, 3, A)!;
    expect(mine.bets.map((b) => [b.id, b.side, b.stake])).toEqual([
      [ids[0], 'forever', 10],
      [ids[1], 'stops', 10],
      [ids[2], 'stops', 10],
    ]);
    expect(mine.at).toBe(3);
    // The nearest case: the guest bet nothing the account has not: nothing changes, nothing queued.
    const s2 = memory();
    writeDay(s2, day3([bet(ids[0]), bet(ids[1])], A), t);
    writeDay(s2, day3([bet(ids[0], { side: 'forever' })]), t);
    const before = s2.get(dayKeyOf(A));
    expect(moveGuestToAccount(s2, A, t)).toEqual([]);
    expect(s2.get(dayKeyOf(A))).toBe(before);
  });

  it('"Yes": an older account day stays in its past results; a newer account day takes the guest\'s day as past results', () => {
    const s = memory();
    writeDay(s, { v: 1, owner: A, day: 2, ids: todaysFive(bank, 2).map((p) => p.id), bets: [bet(todaysFive(bank, 2)[0].id)], at: 1 }, t);
    writeDay(s, day3([bet(ids[0])]), t);
    moveGuestToAccount(s, A, t);
    expect(readDay(s, 3, A)?.bets.map((b) => b.id)).toEqual([ids[0]]);
    expect(readPast(s, A).days.map((d) => d.day)).toEqual([2]);

    const s2 = memory();
    const ids4 = todaysFive(bank, 4).map((p) => p.id);
    writeDay(s2, { v: 1, owner: A, day: 4, ids: ids4, bets: [bet(ids4[0])], at: 1 }, t + 86_400_000);
    keepPast(s2, { v: 1, owner: A, day: 3, ids, bets: [bet(ids[1], { side: 'forever' })], at: 0 });
    writeDay(s2, day3([bet(ids[0]), bet(ids[1])]), t);
    const queued = moveGuestToAccount(s2, A, t);
    expect(queued.map((r) => r.puzzle_id)).toEqual([ids[0]]);
    expect(readDay(s2, 4, A)?.bets.map((b) => b.id)).toEqual([ids4[0]]);
    const past3 = readPast(s2, A).days.find((d) => d.day === 3)!;
    expect(past3.bets.map((b) => [b.id, b.side])).toEqual([
      [ids[1], 'forever'],
      [ids[0], 'stops'],
    ]);
  });

  it('"Yes" moves past days and More bets only where the account has none; results answered "No" before stay the guest\'s', () => {
    const s = memory();
    keepPast(s, { v: 1, owner: 'guest', day: 1, ids: [], bets: [bet(1), bet(2)], at: 0 });
    keepPast(s, { v: 1, owner: A, day: 1, ids: [], bets: [bet(1, { side: 'forever' })], at: 0 });
    writeMore(s, { v: 1, owner: 'guest', played: [moreBet(500), moreBet(501)] });
    writeMore(s, { v: 1, owner: A, played: [moreBet(500, { side: 'stops', correct: true })] });
    // Day 1's bet on 2 and More 501 were answered "No" at an earlier sign-in.
    markAsked(s, [rowOfDaily(bet(2), 1), rowOfMore(moreBet(501))]);
    // A guest day with only bets answered "No".
    writeDay(s, day3([bet(ids[0])]), t);
    markAsked(s, [rowOfDaily(bet(ids[0]), 3)]);
    expect(moveGuestToAccount(s, A, t)).toEqual([]);
    expect(readPast(s, A).days[0].bets.map((b) => [b.id, b.side])).toEqual([[1, 'forever']]);
    expect(readMore(s, A).played.map((b) => [b.id, b.side])).toEqual([[500, 'stops']]);
    expect(readPast(s, 'guest').days.map((d) => [d.day, d.bets.map((b) => b.id)])).toEqual([
      [1, [2]],
      [3, [ids[0]]],
    ]);
    expect(readMore(s, 'guest').played.map((b) => b.id)).toEqual([501]);
    expect(unaskedGuestRows(s)).toEqual([]);
  });

  it('"Yes" with a guest day that is not the newest for the account and no account day for it: the day goes to past results', () => {
    const s = memory();
    // The account's newest day is 4; the guest played day 3 and the account has nothing of day 3.
    const ids4 = todaysFive(bank, 4).map((p) => p.id);
    writeDay(s, { v: 1, owner: A, day: 4, ids: ids4, bets: [], at: 0 }, t + 86_400_000);
    writeDay(s, day3([bet(ids[0]), bet(ids[1], { open: true })], 'guest', 1), t);
    expect(moveGuestToAccount(s, A, t).map((r) => r.puzzle_id)).toEqual([ids[0]]);
    expect(readPast(s, A).days.find((d) => d.day === 3)?.bets.map((b) => b.id)).toEqual([ids[0]]);
  });
});
