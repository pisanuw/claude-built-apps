/**
 * Milestone 3's functions (migration 0002) on a real Postgres (PGlite) with the stand-ins of test/pglite-rest.ts, each
 * called as the Data API would: the board (AC-29, AC-30 against the TypeScript reference), the share link (AC-32),
 * people and codes (AC-34), export and delete (AC-35, AC-36), retention (AC-37), the admin panel (AC-38), puzzle_phase
 * (D-56), pool_status's next_idx (R1.2-2 (b)) and the replaced triggers (TR-tps-1, TR-tps-5, TR-tps-9).
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { rankBoard, type BoardMember, type BoardPuzzle, type BoardSolve } from '../src/core/board';
import { policySentence } from '../src/core/policy';
import { failure, insertPool, poolFixtures, S, startDb, uid, type Db } from './db';

/** In the monorepo, where the platform's shared SQL is (a mirror of the package alone has no `../platform`). */
const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../CLAUDE.md');

type Made = { ok: true; group_id: string; season_id: string; season_puzzle_id: string; join_code: string };
interface BoardAnswer {
  ok: boolean;
  rows: { rank: number; nickname: string; days_solved: number; current_streak: number; longest_streak: number; stages_solved: number; mine: boolean; last_solved?: string | null }[];
  days_label: string;
  show_times: boolean;
}

let d: Db;
let n = 0x3000;
async function person(email?: string): Promise<string> {
  const id = uid(n++);
  await d.addUser(id, email);
  return id;
}
async function makeGroup(who: string, name = 'Club'): Promise<Made> {
  const r = await d.rpc<Made>(who, 'create_group', [name, 'America/Los_Angeles', true]);
  expect(r.ok).toBe(true);
  return r;
}
async function join(code: string, nick: string, who?: string): Promise<string> {
  const p = who ?? (await person());
  expect(await d.rpc(p, 'join_group', [code, nick, true])).toMatchObject({ ok: true });
  return p;
}
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * A season of seven daily puzzles (section 4's worked example): P1 to P5 closed, P6 open, P7 not yet open, at the
 * time of the call. Returns the season and its puzzle ids by position.
 */
async function sevenPuzzleSeason(g: Made, owner: string, cadence = 'daily'): Promise<{ season: string; puzzles: BoardPuzzle[] }> {
  const [s] = await d.su<{ id: string }>(`insert into ${S}.seasons (group_id, user_id, name, cadence) values ($1, $2, 'Spring', $3) returning id`, [g.group_id, owner, cadence]);
  const now = Date.now();
  const puzzles: BoardPuzzle[] = [];
  for (let k = 1; k <= 7; k++) {
    const open = now - (6 - k) * DAY - HOUR;
    const [p] = await d.su<{ id: string }>(
      `insert into ${S}.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, stages, open_at, close_at) values ($1, $2, $3, 'library', $4, $5, 2, $6, $7) returning id`,
      [s.id, owner, k, `k${k}`, `P${k}`, iso(open), iso(open + DAY)],
    );
    puzzles.push({ id: p.id, position: k, open_at: iso(open), close_at: iso(open + DAY) });
  }
  return { season: s.id, puzzles };
}

/** A member joined at `joinedAt`, written as the database owner (the join itself is AC-8's). */
async function member(g: Made, nickname: string, joinedAt: number): Promise<BoardMember & { user: string }> {
  const user = await person();
  const [m] = await d.su<{ id: string }>(`insert into ${S}.members (group_id, user_id, nickname, age_confirmed_at, joined_at) values ($1, $2, $3, now(), $4) returning id`, [g.group_id, user, nickname, iso(joinedAt)]);
  return { id: m.id, nickname, joined_at: iso(joinedAt), user };
}

/** Solves of `stages` for a puzzle, an hour after it opened (record_answer's own rules are AC-13's). */
async function solve(m: BoardMember & { user: string }, p: BoardPuzzle, stages: 1 | 2, minutes = 60): Promise<BoardSolve[]> {
  const out: BoardSolve[] = [];
  for (let st = 1; st <= stages; st++) {
    const at = iso(Date.parse(p.open_at) + minutes * 60_000 + st * 1000);
    await d.su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage, solved_at) values ($1, $2, $3, $4, $5)`, [p.id, m.id, m.user, st, at]);
    out.push({ member_id: m.id, season_puzzle_id: p.id, stage: st, solved_at: at });
  }
  return out;
}

const counts = (rows: BoardAnswer['rows']) => rows.map((r) => [r.nickname, r.rank, r.days_solved, r.current_streak, r.longest_streak, r.stages_solved]);

beforeAll(async () => {
  d = await startDb();
}, 60_000);

describe('AC-29: season_board on the worked example of section 4', () => {
  it('returns exactly the table: ranks, days, current and longest streaks and stages, ties by nickname', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Worked');
    const { season, puzzles } = await sevenPuzzleSeason(g, A);
    const before = Date.now() - 10 * DAY;
    const table: [string, string][] = [
      // P1..P6: "2" both stages, "x" stage 1, "." none, "n" not considered (joined later).
      ['Ana', '222xxx'],
      ['Cy', '.2xxxx'],
      ['Dee', 'xxxxx.'],
      ['Ivy', '.xxxxx'],
      ['Jo', 'nnxxxx'],
      ['Ben', 'xx.xx.'],
      ['Eli', 'x.x.x.'],
      ['Fay', '.....x'],
      ['Gus', '......'],
      ['Hal', '......'],
    ];
    // Shuffled insertion order: the order must come from the rules, not from the rows.
    for (const [name, marks] of [...table].reverse()) {
      // Jo joins during P3's window, after P2 closed.
      const m = await member(g, name, name === 'Jo' ? Date.parse(puzzles[2].open_at) + HOUR : before);
      for (let k = 0; k < 6; k++) if (marks[k] === 'x' || marks[k] === '2') await solve(m, puzzles[k], marks[k] === '2' ? 2 : 1, name === 'Hal' ? 1 : 300 - k);
    }
    const b = await d.rpc<BoardAnswer>(A, 'season_board', [season]);
    expect(b.ok).toBe(true);
    expect(b.days_label).toBe('Days solved');
    expect(counts(b.rows)).toEqual([
      ['Ana', 1, 6, 6, 6, 9],
      ['Cy', 2, 5, 5, 5, 6],
      ['Dee', 3, 5, 5, 5, 5],
      ['Ivy', 3, 5, 5, 5, 5],
      ['Jo', 5, 4, 4, 4, 4],
      ['Ben', 6, 4, 2, 2, 4],
      ['Eli', 7, 3, 1, 1, 3],
      ['Fay', 8, 1, 1, 1, 1],
      ['Gus', 9, 0, 0, 0, 0],
      ['Hal', 9, 0, 0, 0, 0],
    ]);
  });

  it('never ranks by the time of a solve: the same solves at other times give the same board', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Times');
    const { season, puzzles } = await sevenPuzzleSeason(g, A);
    const early = await member(g, 'Early', Date.now() - 10 * DAY);
    const late = await member(g, 'Late', Date.now() - 10 * DAY);
    for (const p of puzzles.slice(0, 3)) {
      await solve(early, p, 1, 1);
      await solve(late, p, 1, 1400);
    }
    const b = await d.rpc<BoardAnswer>(A, 'season_board', [season]);
    expect(counts(b.rows)).toEqual([
      ['Early', 1, 3, 0, 3, 3],
      ['Late', 1, 3, 0, 3, 3],
    ]);
  });

  it('a member reads it with their own row marked; a stranger and anon do not; a weekly season says "Weeks solved"', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Who');
    const { season, puzzles } = await sevenPuzzleSeason(g, A, 'weekly');
    const bee = await join(g.join_code, 'Bee');
    const [mid] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1`, [bee]);
    await solve({ id: mid.id, nickname: 'Bee', joined_at: '', user: bee }, puzzles[5], 1);
    const b = await d.rpc<BoardAnswer>(bee, 'season_board', [season]);
    expect(b.days_label).toBe('Weeks solved');
    expect(b.rows).toEqual([{ rank: 1, nickname: 'Bee', days_solved: 1, current_streak: 1, longest_streak: 1, stages_solved: 1, mine: true }]);
    expect((await d.rpc<BoardAnswer>(A, 'season_board', [season])).rows[0].mine).toBe(false);
    expect(await d.rpc(await person(), 'season_board', [season])).toEqual({ ok: false, code: 'not_member' });
    expect(await failure(d.rpc(null, 'season_board', [season]))).toMatch(/^42501/);
  });

  it('last solved: the organiser always; a member only when the season shows times (D-52)', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Shown');
    const bee = await join(g.join_code, 'Bee');
    const b0 = await d.rpc<BoardAnswer>(bee, 'season_board', [g.season_id]);
    expect(b0.rows[0]).not.toHaveProperty('last_solved');
    expect((await d.rpc<BoardAnswer>(A, 'season_board', [g.season_id])).rows[0]).toHaveProperty('last_solved', null);
    await d.su(`update ${S}.seasons set show_times = true where id = $1`, [g.season_id]);
    expect((await d.rpc<BoardAnswer>(bee, 'season_board', [g.season_id])).rows[0]).toHaveProperty('last_solved', null);
  });
});

describe('AC-30: season_board in SQL and rankBoard in TypeScript agree', () => {
  /** A fixed-seed generator (xorshift32), so the fixture is the same on every run. */
  function rng(seed: number) {
    let x = seed >>> 0 || 1;
    return () => {
      x ^= x << 13;
      x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5;
      x >>>= 0;
      return x / 0x100000000;
    };
  }
  const sqlRows = async (who: string, season: string) => counts((await d.rpc<BoardAnswer>(who, 'season_board', [season])).rows);
  const tsRows = (puzzles: BoardPuzzle[], members: BoardMember[], solves: BoardSolve[]) =>
    rankBoard(puzzles, members, solves, Date.now()).map((r) => [r.nickname, r.rank, r.days_solved, r.current_streak, r.longest_streak, r.stages_solved]);

  it('20 players over 7 puzzles from a fixed seed: full, partial, late, absent, three exact ties, one who solved only the open puzzle', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Twenty');
    const { season, puzzles } = await sevenPuzzleSeason(g, A);
    const r = rng(20261215);
    const members: (BoardMember & { user: string })[] = [];
    const solves: BoardSolve[] = [];
    const early = Date.now() - 10 * DAY;
    const names = ['Avi', 'bo', 'Cai', 'Dana', 'eve', 'Finn', 'Gia', 'Hugo', 'Isa', 'Jae', 'Kit', 'Lu', 'Max', 'Nia', 'Oz', 'Pia', 'Quin', 'Rae', 'Sol', 'Tam'];
    const plans: string[] = [];
    for (let i = 0; i < names.length; i++) {
      let plan: string;
      if (i === 0) plan = '222222'; // full
      else if (i === 1) plan = '......'; // absent
      else if (i === 2) plan = '.....x'; // only the open puzzle, in its window
      else if (i >= 17) plan = plans[i - 14]; // three exact ties: copies of players 3, 4 and 5
      else plan = [...Array(6)].map(() => ['.', 'x', '2'][Math.floor(r() * 3)]).join('');
      plans.push(plan);
    }
    for (let i = 0; i < names.length; i++) {
      // Players 6 and 7 join late: during P3's window and during P5's.
      const joined = i === 6 ? Date.parse(puzzles[2].open_at) + HOUR : i === 7 ? Date.parse(puzzles[4].open_at) + 2 * HOUR : early;
      const m = await member(g, names[i], joined);
      members.push(m);
      for (let k = 0; k < 6; k++) {
        if (Date.parse(puzzles[k].close_at) <= joined) continue;
        const c = plans[i][k];
        if (c !== '.') solves.push(...(await solve(m, puzzles[k], c === '2' ? 2 : 1, 120 + i)));
      }
    }
    const fromSql = await sqlRows(A, season);
    expect(fromSql).toEqual(tsRows(puzzles, members, solves));
    expect(fromSql).toHaveLength(20);
    // The ties share a rank.
    for (const [a, b] of [[3, 17], [4, 18], [5, 19]]) {
      const ra = fromSql.find((x) => x[0] === names[a]);
      const rb = fromSql.find((x) => x[0] === names[b]);
      expect(ra?.slice(1)).toEqual(rb?.slice(1));
    }
    // The player with no solves is last with zeros, the full player first.
    expect(fromSql[0]).toEqual(['Avi', 1, 6, 6, 6, 12]);
    expect(fromSql.find((x) => x[0] === 'bo')).toEqual(['bo', fromSql[fromSql.length - 1][1], 0, 0, 0, 0]);
  });

  it('edge cases: no players, a puzzle closed before the player joined, an open unsolved puzzle, no puzzle open yet', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Edges');
    const { season, puzzles } = await sevenPuzzleSeason(g, A);
    // No players.
    expect(await sqlRows(A, season)).toEqual([]);
    expect(tsRows(puzzles, [], [])).toEqual([]);
    // One player joined after P1 to P5 closed, who solved nothing: P6 is open, so nothing counts and nothing breaks.
    const late = await member(g, 'Late', Date.parse(puzzles[5].open_at) + 60_000);
    const members: BoardMember[] = [late];
    expect(await sqlRows(A, season)).toEqual([['Late', 1, 0, 0, 0, 0]]);
    expect(tsRows(puzzles, members, [])).toEqual([['Late', 1, 0, 0, 0, 0]]);
    // A player who solved P1 to P5 and not the open P6 keeps a current streak of 5.
    const run = await member(g, 'Run', Date.now() - 10 * DAY);
    members.push(run);
    const solves: BoardSolve[] = [];
    for (const p of puzzles.slice(0, 5)) solves.push(...(await solve(run, p, 1)));
    expect(await sqlRows(A, season)).toEqual(tsRows(puzzles, members, solves));
    expect((await sqlRows(A, season))[0]).toEqual(['Run', 1, 5, 5, 5, 5]);
    // No puzzle open yet: every puzzle in the future, zeros for everyone.
    await d.su(`update ${S}.season_puzzles set open_at = open_at + interval '30 days', close_at = close_at + interval '30 days' where season_id = $1`, [season]);
    const future = puzzles.map((p) => ({ ...p, open_at: iso(Date.parse(p.open_at) + 30 * DAY), close_at: iso(Date.parse(p.close_at) + 30 * DAY) }));
    expect(await sqlRows(A, season)).toEqual([
      ['Late', 1, 0, 0, 0, 0],
      ['Run', 1, 0, 0, 0, 5],
    ].sort((x, y) => (y[5] as number) - (x[5] as number)).map((x, i, all) => (i > 0 && x[5] === all[i - 1][5] ? [x[0], all[i - 1][1], ...x.slice(2)] : [x[0], i + 1, ...x.slice(2)])));
    expect(await sqlRows(A, season)).toEqual(tsRows(future, members, solves));
  });
});

describe('AC-32: the share link', () => {
  it('set_share makes a 20-character code; shared_board gives anon the board and nothing private; New link and off retire it', async () => {
    const A = await person('organiser@example.com');
    const g = await makeGroup(A, 'Shared group');
    await d.su(`update ${S}.seasons set ai_policy = 'with_credit', show_times = true where id = $1`, [g.season_id]);
    const bee = await join(g.join_code, 'Bee');
    await insertPool(d, g.season_puzzle_id, A, await poolFixtures('p01', [4242]));
    expect(await d.rpc(bee, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true, seed: 4242 });
    expect(await d.rpc(A, 'share_code_of', [g.season_id])).toEqual({ ok: true, share_code: null });
    const on = await d.rpc<{ ok: boolean; share_code: string }>(A, 'set_share', [g.season_id, true, false]);
    expect(on.share_code).toMatch(/^[0-9a-f]{20}$/);
    expect(await d.rpc(A, 'share_code_of', [g.season_id])).toEqual({ ok: true, share_code: on.share_code });
    // Turning it on again keeps the code.
    expect(await d.rpc(A, 'set_share', [g.season_id, true, false])).toEqual({ ok: true, share_code: on.share_code });
    const shared = await d.rpc<Record<string, unknown>>(null, 'shared_board', [on.share_code]);
    expect(shared).toEqual({
      ok: true,
      group_name: 'Shared group',
      season_name: 'Warm-up',
      days_label: 'Days solved',
      policy_sentence: policySentence('with_credit'),
      rows: [{ rank: 1, nickname: 'Bee', days_solved: 0, current_streak: 0, longest_streak: 0, stages_solved: 0 }],
    });
    const text = JSON.stringify(shared);
    for (const secret of ['organiser@example.com', A, bee, g.join_code, '4242', 'last_solved', 'mine']) expect(text).not.toContain(secret);
    // Signed in, the same.
    expect(await d.rpc(bee, 'shared_board', [on.share_code])).toEqual(shared);
    // New link: the old code stops working.
    const rotated = await d.rpc<{ share_code: string }>(A, 'set_share', [g.season_id, true, true]);
    expect(rotated.share_code).toMatch(/^[0-9a-f]{20}$/);
    expect(rotated.share_code).not.toBe(on.share_code);
    expect(await d.rpc(null, 'shared_board', [on.share_code])).toEqual({ ok: false, code: 'no_such_share' });
    expect(await d.rpc(null, 'shared_board', [rotated.share_code])).toMatchObject({ ok: true });
    // Off: no code works.
    expect(await d.rpc(A, 'set_share', [g.season_id, false, false])).toEqual({ ok: true, share_code: null });
    expect(await d.rpc(null, 'shared_board', [rotated.share_code])).toEqual({ ok: false, code: 'no_such_share' });
  });

  it('a wrong code, in any shape, is no_such_share; only the organiser sets or reads the code', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Codes');
    const bee = await join(g.join_code, 'Bee');
    for (const code of ['0123456789abcdef0123', 'ABCDEF0123456789ABCD', 'x', '', `${'a'.repeat(20)} `, 'a'.repeat(100000)])
      expect(await d.rpc(null, 'shared_board', [code]), code.slice(0, 30)).toEqual({ ok: false, code: 'no_such_share' });
    expect(await d.rpc(null, 'shared_board', [null])).toEqual({ ok: false, code: 'no_such_share' });
    for (const who of [bee, await person()]) {
      expect(await d.rpc(who, 'set_share', [g.season_id, true, false])).toEqual({ ok: false, code: 'not_allowed' });
      expect(await d.rpc(who, 'share_code_of', [g.season_id])).toEqual({ ok: false, code: 'not_allowed' });
    }
    expect(await failure(d.rpc(null, 'set_share', [g.season_id, true, false]))).toMatch(/^42501/);
    expect((await d.su<{ c: string | null }>(`select share_code as c from ${S}.seasons where id = $1`, [g.season_id]))[0].c).toBeNull();
  });
});

describe('AC-34: remove a player, leave a group, New code', () => {
  it('remove_member deletes the member with their assignments, attempts and solves; the freed input goes to a new player', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Remove');
    const fixtures = await poolFixtures('p01', [501]);
    await insertPool(d, g.season_puzzle_id, A, fixtures);
    const ben = await join(g.join_code, 'Ben');
    expect(await d.rpc(ben, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true, seed: 501 });
    expect(await d.rpc(ben, 'record_answer', [g.season_puzzle_id, 1, 'nope'])).toEqual({ ok: true, correct: false });
    expect(await d.rpc(ben, 'record_answer', [g.season_puzzle_id, 1, fixtures[0].answers[0]])).toMatchObject({ ok: true, correct: true });
    const [mid] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1 and group_id = $2`, [ben, g.group_id]);
    const cy = await join(g.join_code, 'Cy');
    const [cyMid] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1`, [cy]);
    // Another player and a stranger are refused, and nothing changes.
    for (const who of [cy, await person()]) expect(await d.rpc(who, 'remove_member', [mid.id])).toEqual({ ok: false, code: 'not_allowed' });
    expect(await d.rpc(A, 'remove_member', [mid.id])).toEqual({ ok: true });
    for (const t of ['members', 'assignments', 'attempts', 'solves']) expect(await d.su(`select 1 from ${S}.${t} where user_id = $1`, [ben]), t).toHaveLength(0);
    // The freed input goes to the next player.
    expect(await d.rpc(cy, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true, seed: 501 });
    expect(await d.rpc(A, 'remove_member', [cyMid.id])).toEqual({ ok: true });
    expect(await d.rpc(A, 'remove_member', [cyMid.id])).toEqual({ ok: false, code: 'not_allowed' });
  });

  it('leave_group: a player leaves with their rows; the organiser cannot; a stranger is refused', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Leave');
    await insertPool(d, g.season_puzzle_id, A, await poolFixtures('p01', [601]));
    const p = await join(g.join_code, 'Pat');
    await d.rpc(p, 'assign_input', [g.season_puzzle_id]);
    expect(await d.rpc(A, 'leave_group', [g.group_id])).toEqual({ ok: false, code: 'owner_cannot_leave' });
    // The organiser who also plays still cannot leave.
    await join(g.join_code, 'Organiser', A);
    expect(await d.rpc(A, 'leave_group', [g.group_id])).toEqual({ ok: false, code: 'owner_cannot_leave' });
    expect(await d.rpc(await person(), 'leave_group', [g.group_id])).toEqual({ ok: false, code: 'not_allowed' });
    expect(await d.rpc(p, 'leave_group', [g.group_id])).toEqual({ ok: true });
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [p])).toHaveLength(0);
    expect(await d.su(`select 1 from ${S}.assignments where user_id = $1`, [p])).toHaveLength(0);
    expect(await d.rpc(p, 'leave_group', [g.group_id])).toEqual({ ok: false, code: 'not_allowed' });
  });

  it('new_join_code: the organiser draws a new code, every member stays, the old code is no_such_group', async () => {
    const A = await person();
    const g = await makeGroup(A, 'New code');
    const bee = await join(g.join_code, 'Bee');
    for (const who of [bee, await person()]) expect(await d.rpc(who, 'new_join_code', [g.group_id])).toEqual({ ok: false, code: 'not_allowed' });
    const r = await d.rpc<{ ok: boolean; join_code: string }>(A, 'new_join_code', [g.group_id]);
    expect(r.join_code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(r.join_code).not.toBe(g.join_code);
    expect(await d.rpc(A, 'join_code_of', [g.group_id])).toEqual({ ok: true, join_code: r.join_code });
    expect(await d.su(`select 1 from ${S}.members where group_id = $1`, [g.group_id])).toHaveLength(1);
    expect(await d.rpc(await person(), 'join_group', [g.join_code, 'Late', true])).toEqual({ ok: false, code: 'no_such_group' });
    expect(await d.rpc(await person(), 'join_group', [r.join_code, 'Later', true])).toMatchObject({ ok: true });
    const def = (await d.su<{ src: string }>(`select pg_get_functiondef('${S}.new_join_code(uuid)'::regprocedure) as src`))[0].src;
    expect(def).toMatch(/new_code\(\)/);
  });
});

/** Every table of the schema that has a user_id column, with the rows that carry `who`. */
async function rowsOf(who: string): Promise<Record<string, number>> {
  const tables = await d.su<{ t: string }>(`select table_name as t from information_schema.columns where table_schema = $1 and column_name = 'user_id' order by 1`, [S]);
  const out: Record<string, number> = {};
  for (const { t } of tables) out[t] = Number((await d.su<{ c: number }>(`select count(*)::int as c from ${S}.${t} where user_id = $1`, [who]))[0].c);
  return out;
}

/** A person who runs a group with a player and inputs, and plays in another group with an input, a wrong answer and a solve. */
async function busyPerson() {
  const X = await person('x-person@example.com');
  const own = await makeGroup(X, 'X runs this');
  await d.su(`update ${S}.seasons set ai_policy = 'not_allowed', ai_note = 'Be fair' where id = $1`, [own.season_id]);
  const ownFixtures = await poolFixtures('p01', [701, 702]);
  await insertPool(d, own.season_puzzle_id, X, ownFixtures);
  const other = await person('other-player@example.com');
  await join(own.join_code, 'Otto', other);
  await d.rpc(other, 'assign_input', [own.season_puzzle_id]);
  const B = await person('b-organiser@example.com');
  const theirs = await makeGroup(B, 'B runs this');
  const fixtures = await poolFixtures('p01', [801, 802]);
  await insertPool(d, theirs.season_puzzle_id, B, fixtures);
  await join(theirs.join_code, 'Xan', X);
  expect(await d.rpc(X, 'assign_input', [theirs.season_puzzle_id])).toMatchObject({ seed: 801 });
  await d.rpc(X, 'record_answer', [theirs.season_puzzle_id, 1, 'wrong']);
  await d.rpc(X, 'record_answer', [theirs.season_puzzle_id, 1, 'wrong again']);
  await d.rpc(X, 'record_answer', [theirs.season_puzzle_id, 1, fixtures[0].answers[0]]);
  await d.rpc(X, 'touch_visit');
  await d.rpc(X, 'join_group', ['ZZZZ2222', 'Nobody', true]);
  return { X, own, ownFixtures, other, B, theirs, fixtures };
}

describe('AC-35: export_my_data', () => {
  it('holds every row that carries the person, and never a hash, a salt or another person', async () => {
    const { X, ownFixtures, fixtures } = await busyPerson();
    const rows = await rowsOf(X);
    const file = await d.rpc<Record<string, unknown> & { groups_run: { seasons: { puzzles: { inputs: unknown[] }[] }[] }[] }>(X, 'export_my_data');
    expect(file.ok).toBe(true);
    const seasons = file.groups_run.flatMap((g) => g.seasons);
    const puzzles = seasons.flatMap((s) => s.puzzles);
    expect({
      groups: file.groups_run.length,
      seasons: seasons.length,
      season_puzzles: puzzles.length,
      pool: puzzles.flatMap((p) => p.inputs).length,
      members: (file.memberships as unknown[]).length,
      assignments: (file.inputs as unknown[]).length,
      attempts: (file.wrong_answers as { count: number }[]).reduce((x, y) => x + y.count, 0),
      solves: (file.solves as unknown[]).length,
      visits: file.visits ? 1 : 0,
      join_failures: (file.unknown_join_codes as unknown[]).length,
    }).toEqual(rows);
    expect(Object.values(rows).every((c) => c > 0)).toBe(true);
    expect(file.inputs).toEqual([expect.objectContaining({ group_name: 'B runs this', kind: 'library', seed: 801 })]);
    expect(file.memberships).toEqual([expect.objectContaining({ group_name: 'B runs this', nickname: 'Xan' })]);
    const text = JSON.stringify(file);
    for (const f of [...ownFixtures, ...fixtures]) {
      expect(text).not.toContain(f.salt);
      expect(text).not.toContain(f.hash1);
    }
    for (const secret of ['other-player@example.com', 'b-organiser@example.com', 'Otto', '"702"', ':702', ':802', '"salt"', '"hash1"']) expect(text).not.toContain(secret);
    expect(await failure(d.rpc(null, 'export_my_data'))).toMatch(/^42501/);
  });
});

describe('AC-36: delete_my_data and account deletion', () => {
  it('delete_my_data removes every row with the person, their groups with their players, keeps the account and other groups', async () => {
    const { X, other, B, theirs } = await busyPerson();
    // X's wrong answers are older than 10 minutes, so nothing holds the deletion (review R3.1-2 is tested below).
    await d.su(`update ${S}.attempts set at = now() - interval '11 minutes' where user_id = $1`, [X]);
    const bBefore = await rowsOf(B);
    const r = await d.rpc(X, 'delete_my_data');
    expect(r).toEqual({ ok: true, groups: 1, memberships: 1 });
    expect(Object.values(await rowsOf(X)).every((c) => c === 0)).toBe(true);
    // Their group's player has nothing left there; the account stays.
    expect(Object.values(await rowsOf(other)).every((c) => c === 0)).toBe(true);
    expect(await d.su(`select 1 from auth.users where id = $1`, [X])).toHaveLength(1);
    // The other organiser's group is unchanged (X's own rows there are gone, B's are not).
    expect(await rowsOf(B)).toEqual(bBefore);
    expect(await d.su(`select 1 from ${S}.groups where id = $1`, [theirs.group_id])).toHaveLength(1);
    expect(await failure(d.rpc(null, 'delete_my_data'))).toMatch(/^42501/);
  });

  it('deleting the auth.users row leaves no row with the person, their groups and players gone, other groups unchanged', async () => {
    const { X, other, B } = await busyPerson();
    const bBefore = await rowsOf(B);
    await d.su(`delete from auth.users where id = $1`, [X]);
    expect(Object.values(await rowsOf(X)).every((c) => c === 0)).toBe(true);
    expect(Object.values(await rowsOf(other)).every((c) => c === 0)).toBe(true);
    expect(await rowsOf(B)).toEqual(bBefore);
  });

  // The platform's file is in the monorepo only: a mirror of the package alone skips this test (review R6.1-3, D-118).
  it.skipIf(!MONOREPO)("the platform's delete_hintwise_data (a copy of shared/0004) does the same for an organiser with players", async () => {
    const shared = fs.readFileSync(path.join('..', 'platform', 'supabase', 'shared', '0004_account_deletion.sql'), 'utf8');
    await d.db.exec(shared);
    const { X, other, B } = await busyPerson();
    const bBefore = await rowsOf(B);
    const out = await d.su<{ r: { deleted: Record<string, number>; other_schemas: string[] } }>(`select platform.delete_hintwise_data($1) as r`, [X]);
    expect(out[0].r.other_schemas).toEqual([]);
    expect(Object.keys(out[0].r.deleted).some((k) => k.startsWith(`${S}.`))).toBe(true);
    expect(Object.values(await rowsOf(X)).every((c) => c === 0)).toBe(true);
    expect(Object.values(await rowsOf(other)).every((c) => c === 0)).toBe(true);
    expect(await rowsOf(B)).toEqual(bBefore);
    // Every table with a person's rows refers to auth.users on delete cascade, and none forces row level security.
    const fks = await d.su<{ t: string; del: string }>(
      `select c.relname as t, con.confdeltype as del from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and con.contype = 'f' and con.confrelid = 'auth.users'::regclass`,
      [S],
    );
    expect(fks.map((f) => f.t).sort()).toEqual(Object.keys(await rowsOf(X)).sort());
    expect(fks.every((f) => f.del === 'c')).toBe(true);
  });
});

describe('AC-37: purge_expired', () => {
  /** A group whose one puzzle closed `closedAgo` before now, with a player, an input, a wrong answer and a solve. */
  async function closedGroup(closedAgo: string, retention = 7) {
    const A = await person();
    const g = await makeGroup(A, 'Purge me');
    const fixtures = await poolFixtures('p01', [901, 902]);
    await insertPool(d, g.season_puzzle_id, A, fixtures);
    const p = await join(g.join_code, 'Pip');
    await d.rpc(p, 'assign_input', [g.season_puzzle_id]);
    await d.rpc(p, 'record_answer', [g.season_puzzle_id, 1, 'no']);
    await d.rpc(p, 'record_answer', [g.season_puzzle_id, 1, fixtures[0].answers[0]]);
    await d.su(`update ${S}.groups set retention_days = $2 where id = $1`, [g.group_id, retention]);
    await d.su(`update ${S}.season_puzzles set open_at = now() - $2::interval - interval '1 day', close_at = now() - $2::interval where id = $1`, [g.season_puzzle_id, closedAgo]);
    return { A, g, p };
  }
  const left = async (g: Made, p: string) => ({
    members: (await d.su(`select 1 from ${S}.members where group_id = $1`, [g.group_id])).length,
    pool: (await d.su(`select 1 from ${S}.pool where season_puzzle_id = $1`, [g.season_puzzle_id])).length,
    player: Object.values(await rowsOf(p)).reduce((x, y) => x + y, 0),
    group: (await d.su(`select 1 from ${S}.groups where id = $1`, [g.group_id])).length,
    seasons: (await d.su(`select 1 from ${S}.seasons where group_id = $1`, [g.group_id])).length,
    puzzles: (await d.su(`select 1 from ${S}.season_puzzles where id = $1`, [g.season_puzzle_id])).length,
  });

  it('leaves a group the day before and the minute before its limit, and purges it the minute after; a second run changes nothing', async () => {
    const dayBefore = await closedGroup('6 days');
    const minuteBefore = await closedGroup('7 days - 1 minute');
    const minuteAfter = await closedGroup('7 days 1 minute');
    const open = await closedGroup('-1 hour'); // still open
    const r = await d.rpc<{ ok: boolean; groups: number; members: number; inputs: number }>(null, 'purge_expired');
    expect(r.ok).toBe(true);
    expect(Object.keys(r).sort()).toEqual(['groups', 'inputs', 'join_failures', 'members', 'ok']);
    for (const kept of [dayBefore, minuteBefore, open]) {
      expect(await left(kept.g, kept.p)).toEqual({ members: 1, pool: 2, player: 4, group: 1, seasons: 1, puzzles: 1 });
      expect((await d.su<{ purged_at: Date | null }>(`select purged_at from ${S}.groups where id = $1`, [kept.g.group_id]))[0].purged_at).toBeNull();
    }
    expect(await left(minuteAfter.g, minuteAfter.p)).toEqual({ members: 0, pool: 0, player: 0, group: 1, seasons: 1, puzzles: 1 });
    const [{ purged_at }] = await d.su<{ purged_at: Date }>(`select purged_at from ${S}.groups where id = $1`, [minuteAfter.g.group_id]);
    expect(purged_at).toBeInstanceOf(Date);
    const again = await d.rpc<{ groups: number; members: number; inputs: number }>(await person(), 'purge_expired');
    expect(again).toMatchObject({ groups: 0, members: 0, inputs: 0 });
    expect((await d.su<{ purged_at: Date }>(`select purged_at from ${S}.groups where id = $1`, [minuteAfter.g.group_id]))[0].purged_at).toEqual(purged_at);
  });

  it('a purged group can be used again and purged again; a group with a puzzle still to open is untouched', async () => {
    const { A, g, p } = await closedGroup('8 days');
    await d.rpc(null, 'purge_expired');
    expect(await left(g, p)).toMatchObject({ members: 0, player: 0 });
    // A new season with a future puzzle: the group is not due, a new player joins.
    const [s2] = await d.su<{ id: string }>(`insert into ${S}.seasons (group_id, user_id, name) values ($1, $2, 'Again') returning id`, [g.group_id, A]);
    const [sp2] = await d.su<{ id: string }>(
      `insert into ${S}.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, open_at, close_at) values ($1, $2, 1, 'library', 'p01', 'Lantern Row', now() + interval '1 day', now() + interval '2 days') returning id`,
      [s2.id, A],
    );
    const q = await join(g.join_code, 'Quinn');
    await d.rpc(null, 'purge_expired');
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [q])).toHaveLength(1);
    // Time passes (the stored times move back): the first purge 20 days ago, the old season long closed; then the new
    // season's puzzle closes and its retention passes: purged again.
    await d.su(`update ${S}.groups set purged_at = now() - interval '20 days' where id = $1`, [g.group_id]);
    await d.su(`update ${S}.season_puzzles set open_at = now() - interval '31 days', close_at = now() - interval '30 days' where id = $1`, [g.season_puzzle_id]);
    await d.su(`update ${S}.season_puzzles set open_at = now() - interval '10 days', close_at = now() - interval '9 days' where id = $1`, [sp2.id]);
    expect(await d.rpc(null, 'purge_expired')).toMatchObject({ groups: 1, members: 1 });
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [q])).toHaveLength(0);
  });

  it('also removes unknown join codes older than 10 minutes, for anyone (review R1.2-3), and keeps newer ones', async () => {
    const a = await person();
    const b = await person();
    await d.su(`insert into ${S}.join_failures (user_id, at) values ($1, now() - interval '11 minutes'), ($2, now() - interval '9 minutes')`, [a, b]);
    await d.rpc(null, 'purge_expired');
    expect(await d.su(`select 1 from ${S}.join_failures where user_id = $1`, [a])).toHaveLength(0);
    expect(await d.su(`select 1 from ${S}.join_failures where user_id = $1`, [b])).toHaveLength(1);
  });
});

describe('AC-38: admin_users and admin_groups', () => {
  it('an admin sees people and groups newest first, with active days in the last 7; others get not_admin', async () => {
    const admin = await person('admin@example.com');
    await d.su(`insert into platform.admins (user_id) values ($1)`, [admin]);
    const org = await person('org-admin-test@example.com');
    await d.su(`insert into platform.profiles (id, email, display_name) values ($1, 'org-admin-test@example.com', 'Olga')`, [org]);
    await d.rpc(org, 'touch_visit');
    await d.su(`update ${S}.visits set first_seen = now() + interval '1 hour' where user_id = $1`, [org]);
    const g = await makeGroup(org, 'Admin view');
    await insertPool(d, g.season_puzzle_id, org, await poolFixtures('p01', [1001]));
    const pl = await join(g.join_code, 'Plyr');
    const [m] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1`, [pl]);
    // Solves on 3 different days in the last week (stage 1 and 2 of one player, stage 1 of another), and one 9 days ago
    // (not counted).
    const solveAt = (mid: string, stage: number, ago: string) =>
      d.su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage, solved_at) select $1, id, user_id, $3, now() - $4::interval from ${S}.members where id = $2`, [g.season_puzzle_id, mid, stage, ago]);
    await solveAt(m.id, 1, '2 days');
    await solveAt(m.id, 2, '1 day');
    const [m2] = await d.su<{ id: string }>(`insert into ${S}.members (group_id, user_id, nickname, age_confirmed_at) values ($1, $2, 'Plyr2', now()) returning id`, [g.group_id, await person()]);
    await solveAt(m2.id, 1, '3 days');
    const [m3] = await d.su<{ id: string }>(`insert into ${S}.members (group_id, user_id, nickname, age_confirmed_at) values ($1, $2, 'Plyr3', now()) returning id`, [g.group_id, await person()]);
    await solveAt(m3.id, 1, '9 days');
    const users = await d.rpc<{ ok: boolean; users: Record<string, unknown>[] }>(admin, 'admin_users');
    expect(users.ok).toBe(true);
    expect(users.users[0]).toEqual({ email: 'org-admin-test@example.com', display_name: 'Olga', first_seen: expect.any(String), last_seen: expect.any(String), groups_run: 1, groups_joined: 0 });
    expect(users.users.find((u) => u.groups_joined === 1 && u.groups_run === 0)).toBeTruthy();
    const firsts = users.users.map((u) => u.first_seen).filter((x): x is string => typeof x === 'string');
    expect(firsts).toEqual([...firsts].sort().reverse());
    const groups = await d.rpc<{ ok: boolean; groups: Record<string, unknown>[] }>(admin, 'admin_groups');
    const row = groups.groups.find((x) => x.name === 'Admin view');
    expect(row).toEqual({ name: 'Admin view', organiser_email: 'org-admin-test@example.com', created_at: expect.any(String), players: 3, puzzles: 1, active_days: 3, purged_at: null });
    expect(groups.groups[0].name).toBe('Admin view');
    const text = JSON.stringify([users, groups]);
    for (const secret of ['1001', 'seed', 'salt', 'hash', g.join_code, 'attempt']) expect(text).not.toContain(secret);
    for (const who of [org, pl]) {
      expect(await d.rpc(who, 'admin_users')).toEqual({ ok: false, code: 'not_admin' });
      expect(await d.rpc(who, 'admin_groups')).toEqual({ ok: false, code: 'not_admin' });
      expect(await d.rpc(who, 'is_admin')).toBe(false);
    }
    expect(await d.rpc(admin, 'is_admin')).toBe(true);
    expect(await failure(d.rpc(null, 'admin_users'))).toMatch(/^42501/);
  });

  it('lists at most 2,000 people; a zone the database does not know counts days in UTC (TR-tps-6)', async () => {
    const admin = await person();
    await d.su(`insert into platform.admins (user_id) values ($1)`, [admin]);
    await d.su(`insert into auth.users (id, email) select gen_random_uuid(), 'bulk' || i || '@example.com' from generate_series(1, 2100) i`);
    await d.su(`insert into ${S}.visits (user_id) select id from auth.users where email like 'bulk%'`);
    expect((await d.rpc<{ users: unknown[] }>(admin, 'admin_users')).users).toHaveLength(2000);
    const org = await person();
    const g = await makeGroup(org, 'Odd zone');
    await d.su(`update ${S}.groups set tz = 'ABC+25' where id = $1`, [g.group_id]);
    const groups = await d.rpc<{ groups: { name: string; active_days: number }[] }>(admin, 'admin_groups');
    expect(groups.groups.find((x) => x.name === 'Odd zone')?.active_days).toBe(0);
  });
});

describe('puzzle_phase (D-56): the database says whether a puzzle is open, writing nothing', () => {
  it('not_open, open and closed by the stored times, for a member and the organiser; not_member for anyone else', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Phase');
    const p = await join(g.join_code, 'Pho');
    const set = (o: string, c: string) => d.su(`update ${S}.season_puzzles set open_at = now() + $2::interval, close_at = now() + $3::interval where id = $1`, [g.season_puzzle_id, o, c]);
    await set('1 hour', '2 hours');
    expect(await d.rpc(p, 'puzzle_phase', [g.season_puzzle_id])).toMatchObject({ ok: true, phase: 'not_open' });
    await set('-1 hour', '1 minute');
    expect(await d.rpc(A, 'puzzle_phase', [g.season_puzzle_id])).toMatchObject({ ok: true, phase: 'open' });
    await set('-2 hours', '-1 second');
    expect(await d.rpc(p, 'puzzle_phase', [g.season_puzzle_id])).toMatchObject({ ok: true, phase: 'closed' });
    expect(await d.rpc(await person(), 'puzzle_phase', [g.season_puzzle_id])).toEqual({ ok: false, code: 'not_member' });
    expect(await d.su(`select 1 from ${S}.attempts where user_id = $1`, [p])).toHaveLength(0);
    const def = (await d.su<{ v: string }>(`select provolatile as v from pg_proc where proname = 'puzzle_phase'`))[0].v;
    expect(def).toBe('s'); // stable: it cannot write
  });
});

describe('season_stats: per puzzle, the solvers of each stage and how many solved nothing (organiser only)', () => {
  it('counts', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Stats');
    const fixtures = await poolFixtures('p01', [1101, 1102]);
    await insertPool(d, g.season_puzzle_id, A, fixtures);
    const p = await join(g.join_code, 'Sol');
    await join(g.join_code, 'Nob');
    await d.rpc(p, 'assign_input', [g.season_puzzle_id]);
    await d.rpc(p, 'record_answer', [g.season_puzzle_id, 1, fixtures[0].answers[0]]);
    expect(await d.rpc(A, 'season_stats', [g.season_id])).toEqual({ ok: true, puzzles: [{ position: 1, title: 'Lantern Row', stage1: 1, stage2: 0 }], solved_nothing: 1 });
    expect(await d.rpc(p, 'season_stats', [g.season_id])).toEqual({ ok: false, code: 'not_allowed' });
  });
});

describe('the triggers replaced in 0002', () => {
  const insertAs = (who: string | null, table: string, row: Record<string, unknown>) => {
    const cols = Object.keys(row);
    // pool has no select grant, so its inserts read nothing back (as the page's do).
    const sql = `insert into ${S}.${table} (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})${table === 'pool' ? '' : ' returning id'}`;
    return who ? d.as<{ id: string }>(who, sql, Object.values(row)) : d.su<{ id: string }>(sql, Object.values(row));
  };
  const upload = (season: string, position: number, extra: Record<string, unknown> = {}) => ({
    season_id: season,
    position,
    kind: 'upload',
    title: `Mine ${position}`,
    stages: 1,
    open_at: '2027-01-01T00:00:00Z',
    close_at: '2027-01-02T00:00:00Z',
    ...extra,
  });
  const sha = async (text: string) => (await d.su<{ h: string }>(`select encode(sha256(convert_to($1, 'UTF8')), 'hex') as h`, [text]))[0].h;
  const textRow = async (sp: string, idx: number, text: string) => ({ season_puzzle_id: sp, idx, input_text: text, input_hash: await sha(text), salt: 'a'.repeat(32), hash1: 'b'.repeat(64) });

  it('TR-tps-9: a time of infinity is refused on insert and update; real times are accepted', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Finite');
    for (const [o, c] of [['-infinity', '2027-01-02T00:00:00Z'], ['2027-01-01T00:00:00Z', 'infinity']])
      expect(await failure(insertAs(A, 'season_puzzles', { ...upload(g.season_id, 2), open_at: o, close_at: c })), `${o} ${c}`).toMatch(/^23514 bad_times/);
    expect(await failure(d.as(A, `update ${S}.season_puzzles set close_at = 'infinity' where id = $1`, [g.season_puzzle_id]))).toMatch(/^23514 bad_times/);
    expect(await d.as(A, `update ${S}.season_puzzles set close_at = now() + interval '3 days' where id = $1 returning id`, [g.season_puzzle_id])).toHaveLength(1);
    expect(await insertAs(A, 'season_puzzles', upload(g.season_id, 2))).toHaveLength(1);
  });

  it('TR-tps-1: no input text under a library puzzle; at most 2 MB of text a puzzle', async () => {
    const A = await person();
    const g = await makeGroup(A, 'Budget');
    expect(await failure(insertAs(A, 'pool', await textRow(g.season_puzzle_id, 0, 'x')))).toMatch(/^23514 pool_kind_mismatch/);
    const [sp] = await insertAs(A, 'season_puzzles', upload(g.season_id, 2));
    const big = 'a'.repeat(20000);
    // 104 rows of 20,000 bytes (2,080,000) fit; the next row of 20,000 passes 2,097,152.
    await d.su(
      `insert into ${S}.pool (season_puzzle_id, user_id, idx, input_text, input_hash, salt, hash1) select $1, $2, i, t, encode(sha256(convert_to(t, 'UTF8')), 'hex'), $3, $4 from (select i, $5 || i::text as t from generate_series(0, 103) i) x`,
      [sp.id, A, 'a'.repeat(32), 'b'.repeat(64), big.slice(0, 19990)],
    );
    expect(await failure(insertAs(A, 'pool', await textRow(sp.id, 200, `${big}!`)))).toMatch(/^23514 too_much_upload/);
    expect(await insertAs(A, 'pool', await textRow(sp.id, 200, 'small enough'))).toHaveLength(0);
    // A seed row under an upload puzzle is still allowed (AC-3's rows); the budget is about text.
    expect(await insertAs(A, 'pool', { season_puzzle_id: sp.id, idx: 300, seed: 9, salt: 'a'.repeat(32), hash1: 'b'.repeat(64) })).toHaveLength(0);
    expect(await d.su(`select 1 from ${S}.pool where season_puzzle_id = $1`, [sp.id])).toHaveLength(106);
  });

  describe('D-57 as amended: at most 60 puzzles of their own holding input text at a time, an organiser', () => {
    /** A group of A's with `seasons` seasons of 30 upload puzzles each (the made group's library puzzle taken out). */
    async function ownSeasons(A: string, seasons: number, name: string) {
      const g = await makeGroup(A, name);
      await d.su(`delete from ${S}.season_puzzles where id = $1`, [g.season_puzzle_id]);
      const ids: string[][] = [];
      for (let k = 0; k < seasons; k++) {
        const sid = k === 0 ? g.season_id : (await d.su<{ id: string }>(`insert into ${S}.seasons (group_id, user_id, name) values ($1, $2, $3) returning id`, [g.group_id, A, `T${k + 1}`]))[0].id;
        const made: string[] = [];
        for (let i = 1; i <= 30; i++) made.push((await insertAs(A, 'season_puzzles', upload(sid, i)))[0].id);
        ids.push(made);
      }
      return { g, ids };
    }
    const fill = async (A: string, sp: string, idx = 0) => insertAs(A, 'pool', await textRow(sp, idx, `input ${sp} ${idx}`));

    it('a season of 30 puzzles of their own is accepted, and so is a second; the 61st puzzle with text is refused', async () => {
      const A = await person();
      const { g, ids } = await ownSeasons(A, 2, 'Own term');
      // Empty puzzles cost nothing: 60 made, none refused; then each takes text.
      for (const sp of ids.flat()) await fill(A, sp);
      // More text in a puzzle that already holds some is not a new puzzle.
      expect(await fill(A, ids[0][0], 1)).toHaveLength(0);
      const [s3] = await d.su<{ id: string }>(`insert into ${S}.seasons (group_id, user_id, name) values ($1, $2, 'T3') returning id`, [g.group_id, A]);
      const [sp61] = await insertAs(A, 'season_puzzles', upload(s3.id, 1));
      expect(await failure(fill(A, sp61.id))).toMatch(/^23514 too_many_uploads/);
      expect(await d.su(`select 1 from ${S}.pool where season_puzzle_id = $1`, [sp61.id])).toHaveLength(0);
      // A seed row in that puzzle is not text, and a library puzzle of the same organiser is untouched by the cap.
      expect(await insertAs(A, 'pool', { season_puzzle_id: sp61.id, idx: 0, seed: 9, salt: 'a'.repeat(32), hash1: 'b'.repeat(64) })).toHaveLength(0);
      const lib = await makeGroup(A, 'Library still');
      await insertPool(d, lib.season_puzzle_id, A, await poolFixtures('p01', [11]));
      // Another organiser is not counted with A.
      const B = await person();
      const other = await makeGroup(B, 'B own');
      const [bsp] = await insertAs(B, 'season_puzzles', upload(other.season_id, 2));
      expect(await fill(B, bsp.id)).toHaveLength(0);
    }, 60_000);

    it("the purge frees them: after term 1's purge, term 2's puzzles of their own take text", async () => {
      const A = await person();
      const term1 = await ownSeasons(A, 2, 'Term 1');
      for (const sp of term1.ids.flat()) await fill(A, sp);
      const term2 = await makeGroup(A, 'Term 2');
      const [t2] = await insertAs(A, 'season_puzzles', upload(term2.season_id, 2));
      expect(await failure(fill(A, t2.id))).toMatch(/^23514 too_many_uploads/);
      // Term 1 closes and its retention passes.
      await d.su(`update ${S}.season_puzzles set open_at = now() - interval '40 days', close_at = now() - interval '39 days' where season_id in (select id from ${S}.seasons where group_id = $1)`, [term1.g.group_id]);
      await d.rpc(null, 'purge_expired');
      expect(await d.su(`select 1 from ${S}.pool p join ${S}.season_puzzles sp on sp.id = p.season_puzzle_id join ${S}.seasons s on s.id = sp.season_id where s.group_id = $1`, [term1.g.group_id])).toHaveLength(0);
      expect(await fill(A, t2.id)).toHaveLength(0);
      // Term 1's 60 puzzles are still there, without text.
      expect(await d.su(`select 1 from ${S}.season_puzzles sp join ${S}.seasons s on s.id = sp.season_id where s.group_id = $1`, [term1.g.group_id])).toHaveLength(60);
    }, 60_000);

    it('empty puzzles made first and filled later still meet the cap, also two in one statement; reset_pool frees a place', async () => {
      const A = await person();
      const { g, ids } = await ownSeasons(A, 2, 'Empty first');
      const [s3] = await d.su<{ id: string }>(`insert into ${S}.seasons (group_id, user_id, name) values ($1, $2, 'T3') returning id`, [g.group_id, A]);
      const extra: string[] = [];
      for (let i = 1; i <= 5; i++) extra.push((await insertAs(A, 'season_puzzles', upload(s3.id, i)))[0].id);
      // 65 empty puzzles: fill 59 one by one, then the 60th and 61st in one statement: the 61st refuses the statement.
      const all = [...ids.flat(), ...extra];
      for (const sp of all.slice(0, 59)) await fill(A, sp);
      const two = [await textRow(all[59], 0, 'sixtieth'), await textRow(all[60], 0, 'sixty-first')];
      const cols = Object.keys(two[0]);
      const values = two.map((_, r) => `(${cols.map((__, c) => `$${r * cols.length + c + 1}`).join(', ')})`).join(', ');
      expect(await failure(d.as(A, `insert into ${S}.pool (${cols.join(', ')}) values ${values}`, two.flatMap((row) => Object.values(row))))).toMatch(/^23514 too_many_uploads/);
      expect(await d.su(`select 1 from ${S}.pool where season_puzzle_id = any($1::uuid[])`, [[all[59], all[60]]])).toHaveLength(0);
      // The 60th alone is accepted, the 61st alone is refused.
      expect(await fill(A, all[59])).toHaveLength(0);
      expect(await failure(fill(A, all[60]))).toMatch(/^23514 too_many_uploads/);
      // Removing a puzzle's unclaimed inputs (reset_pool) frees its place.
      expect(await d.rpc(A, 'reset_pool', [all[0]])).toMatchObject({ ok: true });
      expect(await fill(A, all[60])).toHaveLength(0);
    }, 60_000);

    it('a stranger is still answered by row level security (TR-tps-5), whatever the organiser holds', async () => {
      const A = await person();
      const D = await person();
      const { ids } = await ownSeasons(A, 2, 'Stranger');
      for (const sp of ids.flat()) await fill(A, sp);
      expect(await failure(fill(D, ids[0][1], 5))).toMatch(/^42501/);
      const [s] = await d.su<{ id: string }>(`select season_id as id from ${S}.season_puzzles where id = $1`, [ids[0][0]]);
      expect(await failure(insertAs(D, 'season_puzzles', upload(s.id, 31)))).toMatch(/^42501/);
    }, 60_000);
  });

  it('TR-tps-5: a stranger learns nothing from a full pool, season or group: row level security answers first', async () => {
    const A = await person();
    const D = await person();
    const g = await makeGroup(A, 'Full');
    await d.su(`insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1) select $1, $2, i, i + 1, $3, $4 from generate_series(0, 499) i`, [g.season_puzzle_id, A, 'a'.repeat(32), 'b'.repeat(64)]);
    const seedRow = { season_puzzle_id: g.season_puzzle_id, idx: 600, seed: 99999, salt: 'a'.repeat(32), hash1: 'b'.repeat(64) };
    expect(await failure(insertAs(D, 'pool', seedRow))).toMatch(/^42501/);
    expect(await failure(insertAs(A, 'pool', seedRow))).toMatch(/^23514 too_many_inputs/);
    for (let i = 2; i <= 5; i++) await d.su(`insert into ${S}.seasons (group_id, user_id, name) values ($1, $2, $3)`, [g.group_id, A, `S${i}`]);
    expect(await failure(insertAs(D, 'seasons', { group_id: g.group_id, name: 'S6' }))).toMatch(/^42501/);
    expect(await failure(insertAs(A, 'seasons', { group_id: g.group_id, name: 'S6' }))).toMatch(/^23514 too_many_seasons/);
    const notFull = await makeGroup(await person(), 'Not full');
    expect(await failure(insertAs(D, 'pool', { ...seedRow, season_puzzle_id: notFull.season_puzzle_id }))).toMatch(/^42501/);
  });
});

describe("review R3.1-2 (D-69): leaving or deleting one's data never resets the wrong-answer limit", () => {
  /** A group with one input, and a player holding it. */
  async function holding(name: string) {
    const A = await person();
    const g = await makeGroup(A, name);
    const fixtures = await poolFixtures('p01', [1201, 1202]);
    await insertPool(d, g.season_puzzle_id, A, fixtures);
    const p = await join(g.join_code, 'Mallory');
    expect(await d.rpc(p, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true, seed: 1201 });
    return { A, g, p, fixtures };
  }
  const wrong = (p: string, g: Made) => d.rpc<{ ok: boolean; code?: string; retry_at?: string }>(p, 'record_answer', [g.season_puzzle_id, 1, 'guess']);

  it('20 cycles of join, five wrong answers and leave meet wait by the 6th answer: the leave itself waits', async () => {
    const { g, p } = await holding('Cycles');
    let judged = 0;
    let waited = 0;
    for (let cycle = 0; cycle < 20; cycle++) {
      if (cycle > 0) {
        // Join again only when the last leave was allowed.
        if ((await d.su(`select 1 from ${S}.members where user_id = $1`, [p])).length === 0) {
          await join(g.join_code, 'Mallory', p);
          await d.rpc(p, 'assign_input', [g.season_puzzle_id]);
        }
      }
      for (let i = 0; i < 5; i++) {
        const r = await wrong(p, g);
        if (r.ok) judged += 1;
        else if (r.code === 'wait') waited += 1;
      }
      const left = await d.rpc<{ ok: boolean; code?: string; retry_at?: string }>(p, 'leave_group', [g.group_id]);
      if (cycle === 0) {
        expect(left.code).toBe('wait');
        expect(Date.parse(left.retry_at ?? '')).toBeGreaterThan(Date.now() + 9 * 60_000);
      }
    }
    // Five judged in the first membership, then every answer waits: the membership never ended.
    expect(judged).toBe(5);
    expect(waited).toBe(95);
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [p])).toHaveLength(1);
  });

  it('the nearest case the old code got right: with no wrong answer, or one older than 10 minutes, the player leaves', async () => {
    const { g, p } = await holding('Leave freely');
    expect(await d.rpc(p, 'leave_group', [g.group_id])).toEqual({ ok: true });
    await join(g.join_code, 'Mallory', p);
    await d.rpc(p, 'assign_input', [g.season_puzzle_id]);
    expect((await wrong(p, g)).ok).toBe(true);
    expect(await d.rpc(p, 'leave_group', [g.group_id])).toMatchObject({ ok: false, code: 'wait' });
    await d.su(`update ${S}.attempts set at = now() - interval '10 minutes 1 second' where user_id = $1`, [p]);
    expect(await d.rpc(p, 'leave_group', [g.group_id])).toEqual({ ok: true });
    // AC-34's freed input still goes to the next player.
    const next = await join(g.join_code, 'Next');
    expect(await d.rpc(next, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true, seed: 1201 });
  });

  it('a wrong answer in another group does not hold a leave; a correct answer holds nothing', async () => {
    const one = await holding('One');
    const two = await holding('Two');
    await join(two.g.join_code, 'Mallory2', one.p);
    await d.rpc(one.p, 'assign_input', [two.g.season_puzzle_id]);
    expect((await wrong(one.p, two.g)).ok).toBe(true);
    expect(await d.rpc(one.p, 'record_answer', [one.g.season_puzzle_id, 1, one.fixtures[0].answers[0]])).toMatchObject({ ok: true, correct: true });
    expect(await d.rpc(one.p, 'leave_group', [one.g.group_id])).toEqual({ ok: true });
    expect(await d.rpc(one.p, 'leave_group', [two.g.group_id])).toMatchObject({ ok: false, code: 'wait' });
  });

  it('delete_my_data waits while any wrong answer is less than 10 minutes old, then deletes; a join after it starts afresh only then', async () => {
    const { g, p } = await holding('Delete and back');
    for (let i = 0; i < 5; i++) expect((await wrong(p, g)).ok).toBe(true);
    expect((await wrong(p, g)).code).toBe('wait');
    const r = await d.rpc<{ ok: boolean; code?: string; retry_at?: string }>(p, 'delete_my_data');
    expect(r).toMatchObject({ ok: false, code: 'wait' });
    expect(Date.parse(r.retry_at ?? '')).toBeGreaterThan(Date.now());
    // Nothing was deleted.
    expect(await d.su(`select 1 from ${S}.attempts where user_id = $1`, [p])).toHaveLength(5);
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [p])).toHaveLength(1);
    // Ten minutes on, the deletion goes through (AC-36: no row left).
    await d.su(`update ${S}.attempts set at = now() - interval '11 minutes' where user_id = $1`, [p]);
    expect(await d.rpc(p, 'delete_my_data')).toMatchObject({ ok: true, memberships: 1 });
    for (const t of ['members', 'assignments', 'attempts', 'solves']) expect(await d.su(`select 1 from ${S}.${t} where user_id = $1`, [p]), t).toHaveLength(0);
  });

  it('an organiser\'s remove_member is not held (the organiser can rig their own group anyway, SPEC section 9)', async () => {
    const { A, g, p } = await holding('Remove anyway');
    expect((await wrong(p, g)).ok).toBe(true);
    const [m] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1`, [p]);
    expect(await d.rpc(A, 'remove_member', [m.id])).toEqual({ ok: true });
  });
});

describe('review R3.1-3 (D-71): a group whose limit has passed is due again while it holds a player or an input', () => {
  async function purgedGroup() {
    const A = await person();
    const g = await makeGroup(A, 'Old term');
    await insertPool(d, g.season_puzzle_id, A, await poolFixtures('p01', [1301, 1302]));
    await join(g.join_code, 'First');
    await d.su(`update ${S}.season_puzzles set open_at = now() - interval '40 days', close_at = now() - interval '39 days' where id = $1`, [g.season_puzzle_id]);
    expect(await d.rpc(null, 'purge_expired')).toMatchObject({ groups: expect.any(Number) });
    expect(await d.su(`select 1 from ${S}.members where group_id = $1`, [g.group_id])).toHaveLength(0);
    return { A, g };
  }

  it('a player who joins with the old code after the purge is deleted at the next run; so is an input made again', async () => {
    const { A, g } = await purgedGroup();
    const late = await join(g.join_code, 'Late');
    await insertPool(d, g.season_puzzle_id, A, await poolFixtures('p01', [1303]));
    const [{ purged_at: first }] = await d.su<{ purged_at: Date }>(`select purged_at from ${S}.groups where id = $1`, [g.group_id]);
    const r = await d.rpc<{ groups: number; members: number; inputs: number }>(null, 'purge_expired');
    expect(r.members).toBeGreaterThanOrEqual(1);
    expect(r.inputs).toBeGreaterThanOrEqual(1);
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [late])).toHaveLength(0);
    expect(await d.su(`select 1 from ${S}.pool where season_puzzle_id = $1`, [g.season_puzzle_id])).toHaveLength(0);
    const [{ purged_at: second }] = await d.su<{ purged_at: Date }>(`select purged_at from ${S}.groups where id = $1`, [g.group_id]);
    expect(second.getTime()).toBeGreaterThanOrEqual(first.getTime());
  });

  it('the nearest case kept: an emptied purged group is not purged again, and a reused one waits for its new limit', async () => {
    const { A, g } = await purgedGroup();
    const [{ purged_at: first }] = await d.su<{ purged_at: Date }>(`select purged_at from ${S}.groups where id = $1`, [g.group_id]);
    await d.rpc(null, 'purge_expired');
    expect((await d.su<{ purged_at: Date }>(`select purged_at from ${S}.groups where id = $1`, [g.group_id]))[0].purged_at).toEqual(first);
    const [s2] = await d.su<{ id: string }>(`insert into ${S}.seasons (group_id, user_id, name) values ($1, $2, 'Next term') returning id`, [g.group_id, A]);
    await d.su(
      `insert into ${S}.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, open_at, close_at) values ($1, $2, 1, 'library', 'p01', 'Lantern Row', now() + interval '1 day', now() + interval '2 days')`,
      [s2.id, A],
    );
    const q = await join(g.join_code, 'Next');
    await d.rpc(null, 'purge_expired');
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [q])).toHaveLength(1);
  });

  it('a group with no puzzle is never due: its players stay (D-71, for the privacy text of milestone 6)', async () => {
    const A = await person();
    const g = await makeGroup(A, 'No puzzle');
    await d.su(`delete from ${S}.season_puzzles where id = $1`, [g.season_puzzle_id]);
    const p = await join(g.join_code, 'Waiting');
    await d.rpc(null, 'purge_expired');
    expect(await d.su(`select 1 from ${S}.members where user_id = $1`, [p])).toHaveLength(1);
  });
});

describe('review R3.2-3 (D-76): "active days of the last 7" counts the last seven dates in the group\'s zone', () => {
  it('solves on each of the last eight dates count 7; the date seven days back is outside', async () => {
    const admin = await person();
    await d.su(`insert into platform.admins (user_id) values ($1)`, [admin]);
    const org = await person();
    const g = await makeGroup(org, 'Every day');
    await d.su(`update ${S}.groups set tz = 'UTC' where id = $1`, [g.group_id]);
    // The reviewer's instants: the oldest 6 days and 23 hours ago (the date seven days back, unless it is after 23:00
    // UTC now), then one a day up to now.
    const agos = ['6 days 23 hours', '6 days', '5 days', '4 days', '3 days', '2 days', '1 day', '0 seconds'];
    for (const [i, ago] of agos.entries()) {
      const m = await member(g, `Daily ${i}`, Date.now() - 30 * DAY);
      await d.su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage, solved_at) values ($1, $2, $3, 1, now() - $4::interval)`, [g.season_puzzle_id, m.id, m.user, ago]);
    }
    const groups = await d.rpc<{ groups: { name: string; active_days: number }[] }>(admin, 'admin_groups');
    expect(groups.groups.find((x) => x.name === 'Every day')?.active_days).toBe(7);
  });
});
