// @vitest-environment jsdom
/**
 * Milestone 3 under jsdom, with the real Data API calls (src/lib/api.ts on supabase-js) answered by test/pglite-rest.ts
 * over migrations 0001 and 0002, each request as the person its token names (or as anon): the board page (AC-31), the
 * share link and the shared board (AC-32), the CSV (AC-33), remove, leave and New code (AC-34), export and delete
 * (AC-35, AC-36), the purge's page triggers and note (AC-37), the admin panel (AC-38), the three events (AC-39), and a
 * change of person.
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { boardCsv, csvCell, csvFileName, CSV_HEADER, daysLabel, parseCsv, safeName, streaks } from '../src/core/board';
import { leaveConfirm, leaveWaitSentence, messageFor, purgedSentence, removeConfirm, TEXT } from '../src/core/messages';
import { formatInZone, puzzleStateText, TIME_NOT_SET } from '../src/core/zones';
import { SupabaseApi, type Api } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { mountApp, parseRoute, shareLink, type AppDeps, type Person } from '../src/ui/app';
import { insertPool, poolFixtures, S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';

vi.setConfig({ testTimeout: 60_000 });

let rest: PgRest;
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;

beforeAll(async () => {
  rest = await PgRest.start();
}, 60_000);

let next = 0xc000;
const newPerson = (): Person => ({ id: uid(next++), email: `m3-${next}@example.com` });
const clientFor = (token: string | null) =>
  createClient('https://auth.hintwise.org', 'anon-key', {
    ...CLIENT_OPTIONS,
    auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-m3-${token ?? 'anon'}` },
    global: { fetch: rest.fetch(), ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) },
  });
const apiOf = (p: Person): Api => new SupabaseApi(clientFor(tokenFor(p.id)));
const anonApi = (): Api => new SupabaseApi(clientFor(null));

async function until(check: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 40_000; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const text = () => document.querySelector('main')?.textContent ?? '';
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let destroyers: (() => void)[] = [];
let current: Harness | null = null;
const h0 = () => current as Harness;
afterEach(() => {
  for (const d of destroyers) d();
  destroyers = [];
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

interface Harness {
  setPerson(p: Person | null): void;
  downloads: { name: string; text: string }[];
  events: unknown[][];
  confirms: string[];
  answer: { confirm: boolean };
}

function mount(first: Person | null, opts: { apiFor?: (p: Person) => Api; publicApi?: Api | null; store?: Map<string, string> } = {}): Harness {
  for (const d of destroyers) d();
  destroyers = [];
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let cb: (p: Person | null) => void = () => undefined;
  const h: Harness = { setPerson: (p) => cb(p), downloads: [], events: [], confirms: [], answer: { confirm: true } };
  const deps: AppDeps = {
    onPerson: (c) => {
      cb = c;
      c(first);
    },
    apiFor: opts.apiFor ?? apiOf,
    mountSignIn: null,
    zones: () => ['America/Los_Angeles', 'Europe/Madrid', 'UTC'],
    defaultZone: () => 'America/Los_Angeles',
    download: (name, t) => void h.downloads.push({ name, text: t }),
    copy: async () => undefined,
    publicApi: opts.publicApi === undefined ? anonApi() : opts.publicApi,
    confirm: (t) => {
      h.confirms.push(t);
      return h.answer.confirm;
    },
    track: (...args: unknown[]) => void h.events.push(args),
  };
  const app = mountApp(root, deps);
  destroyers.push(app.destroy);
  current = h;
  return h;
}

async function person(email?: string): Promise<Person> {
  const p = newPerson();
  await rest.addUser(p.id, email ?? p.email ?? undefined);
  return { id: p.id, email: email ?? p.email };
}
async function groupOf(a: Person, name = 'Puzzle club') {
  const r = await apiOf(a).createGroup(name, 'America/Los_Angeles', true);
  if (!r.ok) throw new Error(r.code);
  return r;
}
async function joinAs(code: string, nick: string, who?: Person) {
  const p = who ?? (await person());
  const r = await apiOf(p).joinGroup(code, nick, true);
  if (!r.ok) throw new Error(r.code);
  return { p, member: r.member_id };
}
async function solveFor(g: { season_puzzle_id: string }, member: string, user: string, stage = 1) {
  await su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage) values ($1, $2, $3, $4)`, [g.season_puzzle_id, member, user, stage]);
}
const openSeason = async (g: { group_id: string; season_id: string }) => {
  location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
  await until(() => !!byId('board-heading'), 'the season page');
};
const boardDone = () =>
  until(() => {
    const b = document.querySelector('.board-body');
    return !!b && (b.textContent ?? '') !== '' && b.textContent !== TEXT.loadingBoard;
  }, 'the board');
const tableRows = () => [...document.querySelectorAll('table.board tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
const headers = () => [...document.querySelectorAll('table.board thead th')].map((t) => t.textContent);

describe('AC-31: the board page', () => {
  it('a member sees the table with its caption, columns, tied ranks, their own row marked "(you)", and the ranking sentence', async () => {
    const a = await person();
    const g = await groupOf(a);
    const ann = await joinAs(g.join_code, 'Ann');
    const bob = await joinAs(g.join_code, 'Bob');
    const cy = await joinAs(g.join_code, 'Cy');
    await solveFor(g, ann.member, ann.p.id);
    await solveFor(g, bob.member, bob.p.id);
    mount(bob.p);
    await openSeason(g);
    await boardDone();
    expect(document.querySelector('table.board caption')?.textContent).toBe('Warm-up');
    expect(headers()).toEqual(['Rank', 'Player', 'Days solved', 'Current streak', 'Longest streak', 'Stages solved']);
    expect([...document.querySelectorAll('table.board thead th')].every((t) => t.getAttribute('scope') === 'col')).toBe(true);
    expect(tableRows()).toEqual([
      ['1', 'Ann', '1', '1', '1', '1'],
      ['1', 'Bob (you)', '1', '1', '1', '1'],
      ['3', 'Cy', '0', '0', '0', '0'],
    ]);
    expect(text()).toContain(TEXT.rankingRule);
    expect(document.querySelector('tr.mine')?.textContent).toContain('(you)');
    void cy;
    // No "Last solved" while the season does not show times; the share and CSV tools are the organiser's only.
    expect(byId('board-csv')).toBeNull();
    expect(byId('share-on')).toBeNull();
  });

  it('"Last solved" shows only when the season shows times, in the group\'s zone; a weekly season says "Weeks solved"', async () => {
    const a = await person();
    const g = await groupOf(a);
    const ann = await joinAs(g.join_code, 'Ann');
    await su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage, solved_at) values ($1, $2, $3, 1, now() - interval '1 minute')`, [g.season_puzzle_id, ann.member, ann.p.id]);
    await su(`update ${S}.seasons set show_times = true, cadence = 'weekly' where id = $1`, [g.season_id]);
    mount(ann.p);
    await openSeason(g);
    await boardDone();
    expect(headers()).toEqual(['Rank', 'Player', 'Weeks solved', 'Current streak', 'Longest streak', 'Stages solved', 'Last solved']);
    const [{ solved_at }] = await su<{ solved_at: Date }>(`select solved_at from ${S}.solves where member_id = $1`, [ann.member]);
    expect(tableRows()[0][6]).toBe(formatInZone(solved_at.toISOString(), 'America/Los_Angeles'));
    expect(daysLabel('weekly')).toBe('Weeks solved');
    expect(daysLabel('daily')).toBe('Days solved');
  });

  it('the empty states: no players, players with no solves; loading; a failure with "Try again" that reads it again', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSeason(g);
    await boardDone();
    expect(document.querySelector('.board-empty')?.textContent).toBe(TEXT.noPlayers);
    expect(document.querySelector('table.board')).toBeNull();
    await joinAs(g.join_code, 'Ann');
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!byId('seasons-heading'), 'the group page');
    await openSeason(g);
    await boardDone();
    expect(document.querySelector('.board-empty')?.textContent).toBe(TEXT.noSolvesYet);
    // Loading, then a failure, then "Try again".
    let release: () => void = () => undefined;
    let fail = true;
    const held = (p: Person): Api => {
      const real = apiOf(p);
      return new Proxy(real, {
        get(target, key, recv) {
          const fn = Reflect.get(target, key, recv) as (...x: unknown[]) => Promise<unknown>;
          if (key !== 'seasonBoard') return typeof fn === 'function' ? fn.bind(target) : fn;
          return async (...args: unknown[]) => {
            if (fail) {
              await new Promise<void>((r) => (release = r));
              fail = false;
              throw new Error('lost');
            }
            return fn.apply(target, args);
          };
        },
      });
    };
    mount(a, { apiFor: held });
    location.hash = `#/g/${g.group_id}/season/${g.season_id}?x`;
    await openSeason(g);
    await until(() => document.querySelector('.board-body')?.textContent === TEXT.loadingBoard, 'loading');
    release();
    await until(() => document.querySelector('.board-body')?.textContent?.includes(TEXT.boardFailed) === true, 'the failure');
    [...document.querySelectorAll('.board-body button')].find((b) => b.textContent === 'Try again')!.dispatchEvent(new Event('click'));
    await boardDone();
    expect(document.querySelector('.board-empty')?.textContent).toBe(TEXT.noSolvesYet);
  });

  it('streaks: an M ends a run, an O is passed over', () => {
    expect(streaks(['S', 'S', 'M', 'S', 'O'])).toEqual({ longest: 2, current: 1 });
    expect(streaks(['S', 'O', 'S'])).toEqual({ longest: 2, current: 2 });
    expect(streaks(['S', 'M'])).toEqual({ longest: 1, current: 0 });
    expect(streaks([])).toEqual({ longest: 0, current: 0 });
  });
});

describe('AC-32: the share link on the page, and the shared board without sign-in', () => {
  it('the organiser turns sharing on, the link opens signed out; "New link" retires the old one; off retires it; a bad code says so', async () => {
    const a = await person();
    const g = await groupOf(a, 'Shared club');
    await su(`update ${S}.seasons set ai_policy = 'not_allowed' where id = $1`, [g.season_id]);
    const ann = await joinAs(g.join_code, 'Ann');
    await solveFor(g, ann.member, ann.p.id);
    mount(a);
    await openSeason(g);
    await boardDone();
    await until(() => !!byId('share-on'), 'the share switch');
    const toggle = byId<HTMLInputElement>('share-on');
    expect(toggle.checked).toBe(false);
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    await until(() => !!byId('share-url'), 'the link');
    const link = byId<HTMLAnchorElement>('share-url').textContent ?? '';
    const code = /#\/s\/([0-9a-f]{20})$/.exec(link)?.[1];
    expect(code).toMatch(/^[0-9a-f]{20}$/);
    expect(link).toBe(shareLink(code!));
    expect(new URL(link).search).toBe('');
    expect(new URL(link).pathname).not.toContain(code);
    // Signed out, through the anon key.
    mount(null);
    location.hash = `#/s/${code}`;
    await until(() => !!document.querySelector('table.board'), 'the shared board');
    expect(document.querySelector('main h2')?.textContent).toBe('Warm-up');
    expect(text()).toContain('A season of Shared club.');
    expect(text()).toContain('No AI help.');
    expect(text()).toContain(TEXT.rankingRule);
    expect(tableRows()).toEqual([['1', 'Ann', '1', '1', '1', '1']]);
    // New link: the old address says the link does not work.
    mount(a);
    await openSeason(g);
    await until(() => !!byId('share-new'), 'New link');
    byId('share-new').dispatchEvent(new Event('click'));
    await until(() => !(byId('share-url')?.textContent ?? '').endsWith(code!) && !!byId('share-url'), 'a new link');
    const code2 = /#\/s\/([0-9a-f]{20})$/.exec(byId('share-url').textContent ?? '')?.[1];
    expect(text()).toContain(TEXT.newLinkHint);
    mount(null);
    location.hash = `#/s/${code}`;
    await until(() => text() === TEXT.badLink, 'the old link refused');
    // Off: the new code is refused too.
    mount(a);
    await openSeason(g);
    await until(() => byId<HTMLInputElement>('share-on')?.checked === true, 'the switch on');
    byId<HTMLInputElement>('share-on').checked = false;
    byId('share-on').dispatchEvent(new Event('change'));
    await until(() => !byId('share-url'), 'the link gone');
    mount(null);
    location.hash = `#/s/${code2}`;
    await until(() => text() === TEXT.badLink, 'the second link refused');
    for (const bad of ['nothing', '%3Cb%3E', '0123456789abcdef0123']) {
      location.hash = `#/s/${bad}`;
      await until(() => text() === TEXT.badLink, `bad ${bad}`);
    }
  });

  it('routes: the share code and the admin panel live after #', () => {
    expect(parseRoute('#/s/0123456789abcdef0123')).toEqual({ name: 'shared', code: '0123456789abcdef0123' });
    expect(parseRoute('#/s/')).toEqual({ name: 'home', code: null });
    expect(parseRoute('#/s/a/b')).toEqual({ name: 'home', code: null });
    expect(parseRoute('#/admin')).toEqual({ name: 'admin' });
    expect(parseRoute('#/admin/x')).toEqual({ name: 'home', code: null });
  });

  it('a copy of the page built with no sign-in values says the link does not work rather than failing', async () => {
    mount(null, { publicApi: null });
    location.hash = '#/s/0123456789abcdef0123';
    await until(() => text() === TEXT.badLink, 'the sentence');
  });
});

describe('AC-33: Download CSV', () => {
  it('the organiser downloads "<season>-board.csv": the header, board order, ISO UTC times, quoting, formula guard; no email or id', async () => {
    const a = await person('csv-organiser@example.com');
    const g = await groupOf(a);
    // A nickname may begin with "-" (AC-8), one of the characters a spreadsheet reads as a formula.
    const eq = await joinAs(g.join_code, '-cmd');
    const ann = await joinAs(g.join_code, 'Ann');
    await su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage, solved_at) values ($1, $2, $3, 1, '2026-12-15T10:11:12.345Z')`, [g.season_puzzle_id, ann.member, ann.p.id]);
    mount(a);
    await openSeason(g);
    await until(() => !!byId('board-csv'), 'the CSV button');
    byId('board-csv').dispatchEvent(new Event('click'));
    expect(h0().downloads).toHaveLength(1);
    const { name, text: csv } = h0().downloads[0];
    expect(name).toBe('Warm-up-board.csv');
    expect(parseCsv(csv)).toEqual([
      [...CSV_HEADER],
      ['1', 'Ann', '1', '1', '1', '1', '2026-12-15T10:11:12.345Z'],
      ['2', `'-cmd`, '0', '0', '0', '0', ''],
    ]);
    expect(csv.split('\r\n')[2]).toBe(`2,'-cmd,0,0,0,0,`);
    for (const secret of ['csv-organiser@example.com', a.id, ann.p.id, eq.p.id, ann.member]) expect(csv).not.toContain(secret);
  });

  it('the pieces: RFC 4180 cells, the guard for = + - @, the file name, the parser', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    for (const c of ['=', '+', '-', '@']) expect(safeName(`${c}1+1`)).toBe(`'${c}1+1`);
    expect(safeName('Ann=1')).toBe('Ann=1');
    expect(csvFileName('Spring: term/2')).toBe('Spring- term-2-board.csv');
    expect(csvFileName('  ')).toBe('season-board.csv');
    const csv = boardCsv([{ rank: 1, nickname: 'a\r\nb', days_solved: 0, current_streak: 0, longest_streak: 0, stages_solved: 0, last_solved: null }]);
    expect(parseCsv(csv)).toEqual([[...CSV_HEADER], ['1', 'a\r\nb', '0', '0', '0', '0', '']]);
    expect(parseCsv('a,b')).toEqual([['a', 'b']]);
  });
});

const mountH = (p: Person | null, opts?: Parameters<typeof mount>[1]) => mount(p, opts);

describe('AC-34: remove a player, leave a group, New code', () => {
  it('the organiser removes a player after the confirmation that says what is lost; the roster and the board drop them; cancel does nothing', async () => {
    const a = await person();
    const g = await groupOf(a);
    const ben = await joinAs(g.join_code, 'Ben');
    await solveFor(g, ben.member, ben.p.id);
    await joinAs(g.join_code, 'Cy');
    const h = mountH(a);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!document.querySelector('ul.players'), 'the roster');
    const remove = () => document.querySelector<HTMLButtonElement>('button[aria-label="Remove Ben"]')!;
    h.answer.confirm = false;
    remove().click();
    expect(h.confirms).toEqual([removeConfirm('Ben')]);
    expect(h.confirms[0]).toBe('Remove Ben and the answers they gave in this group? This cannot be undone.');
    expect(await su(`select 1 from ${S}.members where id = $1`, [ben.member])).toHaveLength(1);
    h.answer.confirm = true;
    remove().click();
    await until(() => !!document.querySelector('ul.players') && !text().includes('Ben'), 'Ben gone');
    expect(await su(`select 1 from ${S}.solves where user_id = $1`, [ben.p.id])).toHaveLength(0);
    await openSeason(g);
    await boardDone();
    expect(tableRows().map((r) => r[1])).toEqual(['Cy']);
  });

  it('a player leaves after their own confirmation and goes home; the organiser has no Leave button', async () => {
    const a = await person();
    const g = await groupOf(a, 'Leavers');
    const pat = await joinAs(g.join_code, 'Pat');
    const h = mountH(pat.p);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!byId('leave-group'), 'the leave button');
    byId('leave-group').click();
    expect(h.confirms).toEqual([leaveConfirm('Leavers')]);
    await until(() => text().includes(TEXT.noGroups), 'home with no groups');
    expect(await su(`select 1 from ${S}.members where id = $1`, [pat.member])).toHaveLength(0);
    mountH(a);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!document.querySelector('ul.players') || text().includes(TEXT.noPlayers), 'the organiser page');
    expect(byId('leave-group')).toBeNull();
  });

  it('"New code" shows the new code with the sentence beside it; the old code is refused; members stay', async () => {
    const a = await person();
    const g = await groupOf(a);
    await joinAs(g.join_code, 'Stay');
    mountH(a);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!byId('new-code'), 'New code');
    expect(text()).toContain(TEXT.newCodeHint);
    byId('new-code').click();
    await until(() => byId('join-code-value').textContent !== g.join_code, 'the new code');
    const fresh = byId('join-code-value').textContent ?? '';
    expect(fresh).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(await apiOf(await person()).joinGroup(g.join_code, 'Late', true)).toEqual({ ok: false, code: 'no_such_group' });
    expect(text()).toContain('Stay');
  });
});

describe('AC-35 and AC-36: export and delete my data, on the page', () => {
  it('"Export my data" downloads term-puzzle-season-my-data.json with the person\'s rows', async () => {
    const a = await person();
    const g = await groupOf(a, 'Exported');
    const h = mountH(a);
    await until(() => !!byId('export-data'), 'the export button');
    byId('export-data').click();
    await until(() => h.downloads.length === 1, 'the download');
    expect(h.downloads[0].name).toBe('term-puzzle-season-my-data.json');
    const file = JSON.parse(h.downloads[0].text) as { ok: boolean; groups_run: { name: string }[] };
    expect(file.ok).toBe(true);
    expect(file.groups_run.map((x) => x.name)).toEqual(['Exported']);
    expect(byId('data-status').textContent).toBe(TEXT.exported);
    void g;
  });

  it('"Delete my data" asks with the sentence that names what goes; cancel keeps everything; yes deletes and keeps the account', async () => {
    const a = await person();
    await groupOf(a, 'Doomed');
    const h = mountH(a);
    await until(() => !!byId('delete-data'), 'the delete button');
    expect(text()).toContain(TEXT.deleteAccountNote);
    h.answer.confirm = false;
    byId('delete-data').click();
    expect(h.confirms).toEqual([TEXT.deleteDataConfirm]);
    expect(TEXT.deleteDataConfirm).toBe("This deletes the groups you run, with every player's progress in them, and your own progress in other groups. Your account stays.");
    expect(await su(`select 1 from ${S}.groups where user_id = $1`, [a.id])).toHaveLength(1);
    h.answer.confirm = true;
    byId('delete-data').click();
    await until(() => text().includes(TEXT.noGroups) && byId('data-status')?.textContent === TEXT.dataDeleted, 'deleted');
    expect(await su(`select 1 from ${S}.groups where user_id = $1`, [a.id])).toHaveLength(0);
    expect(await su(`select 1 from auth.users where id = $1`, [a.id])).toHaveLength(1);
  });
});

describe('AC-37: the purge from the page, and its note', () => {
  /** A group whose only puzzle closed `ago` before now, retention 7 days, with a player. */
  async function closed(ago: string) {
    const a = await person();
    const g = await groupOf(a, 'Old club');
    const p = await joinAs(g.join_code, 'Pip');
    await su(`update ${S}.groups set retention_days = 7 where id = $1`, [g.group_id]);
    await su(`update ${S}.season_puzzles set open_at = now() - $2::interval - interval '1 day', close_at = now() - $2::interval where id = $1`, [g.season_puzzle_id, ago]);
    return { a, g, p };
  }

  it('runs after a sign-in: a due group of someone else loses its players', async () => {
    const { g, p } = await closed('8 days');
    mountH(await person());
    await until(async_done(() => su(`select 1 from ${S}.members where id = $1`, [p.member])), 'the purge');
    expect((await su<{ purged_at: Date | null }>(`select purged_at from ${S}.groups where id = $1`, [g.group_id]))[0].purged_at).not.toBeNull();
  });

  it('an organiser opening a purged group sees the note and no code; a new season with a puzzle to come brings the join back', async () => {
    const { a, g } = await closed('8 days');
    await su(`select ${S}.purge_expired()`);
    mountH(a);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!document.querySelector('p.purged'), 'the note');
    const [{ purged_at }] = await su<{ purged_at: Date }>(`select purged_at from ${S}.groups where id = $1`, [g.group_id]);
    const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(purged_at);
    const parts = Object.fromEntries(date.map((x) => [x.type, x.value]));
    expect(document.querySelector('p.purged')?.textContent).toBe(purgedSentence(`${parts.weekday} ${parts.day} ${parts.month}`));
    expect(byId('join-code-value')).toBeNull();
    // A new season with a puzzle still to open: no note, the code is offered, a new player joins.
    const [s2] = await su<{ id: string }>(`insert into ${S}.seasons (group_id, user_id, name) values ($1, $2, 'Again') returning id`, [g.group_id, a.id]);
    await su(
      `insert into ${S}.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, open_at, close_at) values ($1, $2, 1, 'library', 'p01', 'Lantern Row', now() + interval '1 day', now() + interval '2 days')`,
      [s2.id, a.id],
    );
    location.hash = '#/';
    await until(() => !!byId('export-data'), 'home');
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!byId('join-code-value'), 'the code again');
    expect(document.querySelector('p.purged')).toBeNull();
    const code = byId('join-code-value').textContent ?? '';
    const quinn = await joinAs(code, 'Quinn');
    mountH(quinn.p);
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('Quinn'), 'the new player in');
    expect(document.querySelector('p.purged')).toBeNull();
  });

  it('an organiser opening a due group runs the purge and shows the note at once', async () => {
    const { a, g, p } = await closed('8 days');
    mountH(a);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!document.querySelector('p.purged'), 'the note');
    expect(await su(`select 1 from ${S}.members where id = $1`, [p.member])).toHaveLength(0);
  });

  it('the setup page says, next to the retention, that the CSV is the way to keep a copy', async () => {
    const a = await person();
    const g = await groupOf(a);
    mountH(a);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/setup`;
    await until(() => !!byId('setup-retention-hint'), 'the setup page');
    expect(byId('setup-retention-hint').textContent).toContain(TEXT.csvKeep);
  });
});

/** A check for `until` that reads the database: true once the query returns no row (polled one macrotask at a time). */
function async_done(q: () => Promise<unknown[]>): () => boolean {
  let done = false;
  let busy = false;
  return () => {
    if (!busy && !done) {
      busy = true;
      void q().then((rows) => {
        done = rows.length === 0;
        busy = false;
      });
    }
    return done;
  };
}

describe('AC-38: the admin panel', () => {
  it('an admin sees the people and the groups; a non-admin and a visitor see "Not found"; the home page links it for an admin only', async () => {
    const admin = await person('the-admin@example.com');
    await su(`insert into platform.admins (user_id) values ($1)`, [admin.id]);
    const org = await person('org-m3@example.com');
    await groupOf(org, 'Visible group');
    mountH(admin);
    await until(() => !!document.querySelector('p.admin-link a'), 'the admin link');
    location.hash = '#/admin';
    await until(() => !!document.querySelector('table.admin'), 'the panel');
    expect(text()).toContain('org-m3@example.com');
    expect(text()).toContain('Visible group');
    expect([...document.querySelectorAll('table.admin thead th')].map((t) => t.textContent)).toContain('Active days of the last 7');
    history.replaceState(null, '', '/#/');
    mountH(org);
    await until(() => !!byId('export-data'), 'home');
    expect(document.querySelector('p.admin-link')).toBeNull();
    location.hash = '#/admin';
    await until(() => document.querySelector('main h2')?.textContent === TEXT.notFound, 'not found');
    expect(text()).not.toContain('the-admin@example.com');
    mountH(null);
    location.hash = '#/admin';
    await until(() => document.querySelector('main h2')?.textContent === TEXT.notFound, 'not found signed out');
  });
});

describe('AC-39: the three events, with no property at all', () => {
  it('group_created, group_joined and stage_solved', async () => {
    const a = await person();
    const h = mountH(a);
    await until(() => !!byId('make-name'), 'home');
    byId<HTMLInputElement>('make-name').value = 'Tracked';
    byId<HTMLInputElement>('make-age').checked = true;
    byId<HTMLFormElement>('make-name').form!.requestSubmit();
    await until(() => !!document.querySelector('main h2') && document.querySelector('main h2')?.textContent === 'Tracked', 'the group page');
    expect(h.events).toEqual([['group_created']]);
    const [{ join_code }] = await su<{ join_code: string }>(`select join_code from ${S}.groups where name = 'Tracked'`);
    const [{ id: spId }] = await su<{ id: string }>(`select sp.id from ${S}.season_puzzles sp join ${S}.seasons s on s.id = sp.season_id join ${S}.groups g on g.id = s.group_id where g.name = 'Tracked'`);
    const b = await person();
    const hb = mountH(b);
    location.hash = `#/join/${join_code}`;
    await until(() => !!byId('join-nickname'), 'the join form');
    byId<HTMLInputElement>('join-nickname').value = 'Bea';
    byId<HTMLInputElement>('join-age').checked = true;
    byId<HTMLFormElement>('join-nickname').form!.requestSubmit();
    await until(() => text().includes('You joined as Bea.'), 'joined');
    expect(hb.events).toEqual([['group_joined']]);
    // The input and its answer, then the solve.
    const assigned = await apiOf(b).assignInput(spId);
    if (!assigned.ok || assigned.kind !== 'seed') throw new Error('no input');
    const [{ id: gid }] = await su<{ id: string }>(`select id from ${S}.groups where name = 'Tracked'`);
    const [{ id: sid }] = await su<{ id: string }>(`select id from ${S}.seasons where group_id = $1`, [gid]);
    location.hash = `#/g/${gid}/season/${sid}/p/1`;
    await until(() => !!byId('answer'), 'the puzzle');
    const { puzzleByKey } = await import('../src/engine');
    byId<HTMLInputElement>('answer').value = puzzleByKey('p01')!.generate(assigned.seed).answers[0];
    byId<HTMLFormElement>('answer').form!.requestSubmit();
    await until(() => byId('answer-result').textContent === TEXT.stage2Open, 'solved');
    expect(hb.events).toEqual([['group_joined'], ['stage_solved']]);
    expect(hb.events.every((e) => e.length === 1)).toBe(true);
  });

  it("the default sends through window.hintwise.track when the deploy's script is there, and nothing breaks when it is not", async () => {
    const seen: unknown[][] = [];
    (window as unknown as { hintwise?: unknown }).hintwise = { track: (...args: unknown[]) => void seen.push(args) };
    const a = await person();
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const app = mountApp(root, { onPerson: (c) => c(a), apiFor: apiOf, mountSignIn: null, zones: () => ['UTC'], defaultZone: () => 'UTC' });
    destroyers.push(app.destroy);
    await until(() => !!byId('make-name'), 'home');
    byId<HTMLInputElement>('make-name').value = 'Window tracked';
    byId<HTMLInputElement>('make-age').checked = true;
    byId<HTMLFormElement>('make-name').form!.requestSubmit();
    await until(() => document.querySelector('main h2')?.textContent === 'Window tracked', 'the group page');
    expect(seen).toEqual([['group_created']]);
    (window as unknown as { hintwise?: unknown }).hintwise = { track: () => { throw new Error('broken'); } };
    location.hash = '#/';
    await until(() => !!byId('make-name'), 'home again');
    byId<HTMLInputElement>('make-name').value = 'Still works';
    byId<HTMLInputElement>('make-age').checked = true;
    byId<HTMLFormElement>('make-name').form!.requestSubmit();
    await until(() => document.querySelector('main h2')?.textContent === 'Still works', 'the group page again');
    delete (window as unknown as { hintwise?: unknown }).hintwise;
  });
});

describe('a change of person: nothing of A reaches B', () => {
  it('A (an organiser with a shared board and their data) signs out, B signs in: B sees none of it, and B\'s export holds none of A', async () => {
    const a = await person('person-a@example.com');
    const g = await groupOf(a, 'A only');
    await apiOf(a).setShare(g.season_id, true);
    const fixtures = await poolFixtures('p01', [31337]);
    await insertPool({ su: (q: string, p?: unknown[]) => su(q, p) } as never, g.season_puzzle_id, a.id, fixtures);
    const h = mountH(a);
    await openSeason(g);
    await until(() => !!byId('share-url'), 'A\'s share link');
    const b = await person('person-b@example.com');
    h.setPerson(null);
    h.setPerson(b);
    await until(() => !!byId('export-data'), 'B\'s home');
    expect(text()).not.toContain('A only');
    expect(byId('share-url')).toBeNull();
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => text().includes(messageFor('not_member')), 'B refused');
    location.hash = '#/';
    await until(() => !!byId('export-data'), 'B\'s home again');
    byId('export-data').click();
    await until(() => h.downloads.length === 1, 'B\'s export');
    for (const secret of ['A only', 'person-a@example.com', a.id, '31337']) expect(h.downloads[0].text).not.toContain(secret);
  });
});

describe('TR-tps-9: a stored time that cannot be read is said, not thrown', () => {
  it('"time not set" in place of the time', () => {
    expect(formatInZone('infinity', 'UTC')).toBe(TIME_NOT_SET);
    expect(puzzleStateText({ open_at: '2026-01-01T00:00:00Z', close_at: 'infinity' }, 'UTC', Date.parse('2026-06-01T00:00:00Z'))).toBe(`Closed ${TIME_NOT_SET}`);
  });
});

/** Person `p`'s Api with some calls replaced; everyone else's as usual. */
function patched(p: Person, change: (base: Api) => Partial<Api>): (q: Person) => Api {
  return (q) => {
    const base = apiOf(q);
    if (q.id !== p.id) return base;
    const o = change(base) as Record<string | symbol, unknown>;
    return new Proxy(base, {
      get: (t, k) => {
        if (k in o) return o[k];
        const v = (t as unknown as Record<string | symbol, unknown>)[k];
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    }) as Api;
  };
}
/** A promise and the means to settle it later. */
function held<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}
const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const switchOf = () => byId<HTMLInputElement>('share-on');
const sharedCode = async (seasonId: string) => (await su<{ c: string | null }>(`select share_code as c from ${S}.seasons where id = $1`, [seasonId]))[0].c;

describe('review R3.1-1: the share switch is drawn only from what the database said', () => {
  async function sharedSeason(name: string) {
    const a = await person();
    const g = await groupOf(a, name);
    const on = await apiOf(a).setShare(g.season_id, true);
    if (!on.ok || !on.share_code) throw new Error('not shared');
    return { a, g, code: on.share_code };
  }

  it('the first read lost: the switch is neither on nor off and cannot be used; "Try again" reads it and shows it on', async () => {
    const { a, g, code } = await sharedSeason('Lost read');
    let fail = true;
    mount(a, { apiFor: patched(a, (b) => ({ shareCodeOf: (id) => (fail ? ((fail = false), lost()) : b.shareCodeOf(id)) })) });
    await openSeason(g);
    await until(() => byId('share-status')?.textContent === TEXT.shareUnknown, 'the sentence');
    expect(switchOf().checked).toBe(false);
    expect(switchOf().indeterminate).toBe(true);
    expect(switchOf().disabled).toBe(true);
    expect(byId('share-url')).toBeNull();
    byId('share-retry').click();
    await until(() => switchOf().checked, 'the switch on');
    expect(switchOf().indeterminate).toBe(false);
    expect(switchOf().disabled).toBe(false);
    expect(byId('share-url').textContent).toBe(shareLink(code));
    expect(byId('share-retry')).toBeNull();
    // A refusal of the read is said too, and the switch stays unusable.
    mount(a, { apiFor: patched(a, () => ({ shareCodeOf: async () => ({ ok: false as const, code: 'not_allowed' }) })) });
    await openSeason(g);
    await until(() => byId('share-status')?.textContent === messageFor('not_allowed'), 'the refusal');
    expect(switchOf().disabled).toBe(true);
    expect(switchOf().indeterminate).toBe(true);
  });

  it('the first read held: the switch waits for it; a change started meanwhile wins over its late answer', async () => {
    const { a, g } = await (async () => {
      const a0 = await person();
      return { a: a0, g: await groupOf(a0, 'Late read') };
    })();
    const first = held<Awaited<ReturnType<Api['shareCodeOf']>>>();
    let calls = 0;
    mount(a, { apiFor: patched(a, (b) => ({ shareCodeOf: (id) => (calls++ === 0 ? first.promise : b.shareCodeOf(id)) })) });
    await openSeason(g);
    await until(() => !!switchOf(), 'the switch');
    expect(switchOf().disabled).toBe(true);
    expect(byId('share-status').textContent).toBe(TEXT.shareChecking);
    // A change event reaches the switch anyway (a script, or an old browser): it turns sharing on.
    switchOf().checked = true;
    switchOf().dispatchEvent(new Event('change'));
    await until(() => !!byId('share-url'), 'the link');
    const code = await sharedCode(g.season_id);
    expect(code).toMatch(/^[0-9a-f]{20}$/);
    // The first read answers late, with what was true before (not shared): it is dropped.
    first.resolve({ ok: true, share_code: null });
    // The page's continuation was chained on the held promise before this one, so it has run after one more turn.
    await first.promise;
    await Promise.resolve();
    expect(switchOf().checked).toBe(true);
    expect(byId('share-url').textContent).toBe(shareLink(code!));
  });

  it('while the switch is changing, the link\'s buttons wait too; they come back with the answer', async () => {
    const { a, g } = await sharedSeason('Busy link');
    const pending = held<Awaited<ReturnType<Api['setShare']>>>();
    mount(a, { apiFor: patched(a, () => ({ setShare: () => pending.promise })) });
    await openSeason(g);
    await until(() => switchOf()?.checked === true && !switchOf().disabled && !!byId('share-new'), 'the switch on');
    const newLink = byId<HTMLButtonElement>('share-new');
    expect(newLink.disabled).toBe(false);
    switchOf().checked = false;
    switchOf().dispatchEvent(new Event('change'));
    expect(newLink.disabled).toBe(true);
    expect([...document.querySelectorAll<HTMLButtonElement>('.share-link button')].every((b) => b.disabled)).toBe(true);
    pending.resolve({ ok: false, code: 'not_allowed' });
    await until(() => byId('share-status')?.textContent === messageFor('not_allowed'), 'the refusal');
    expect(byId<HTMLButtonElement>('share-new').disabled).toBe(false);
  });

  it('"New link" lost: the switch stays on, with the link that works, and the reason is said', async () => {
    const { a, g, code } = await sharedSeason('Lost rotate');
    mount(a, { apiFor: patched(a, (b) => ({ setShare: (id, on, rotate) => (rotate ? lost() : b.setShare(id, on, rotate)) })) });
    await openSeason(g);
    await until(() => !!byId('share-new'), 'New link');
    byId('share-new').click();
    await until(() => byId('share-status')?.textContent === messageFor('network') && !switchOf().disabled, 'the reason, read again');
    expect(switchOf().checked).toBe(true);
    expect(byId('share-url').textContent).toBe(shareLink(code));
    expect(await sharedCode(g.season_id)).toBe(code);
  });

  it('a change lost after the database made it: the switch shows what the database holds', async () => {
    const { a, g } = await sharedSeason('Lost after');
    // Turning sharing off reaches the database, but its answer is lost.
    mount(a, { apiFor: patched(a, (b) => ({ setShare: async (id, on, rotate) => (await b.setShare(id, on, rotate), lost()) })) });
    await openSeason(g);
    await until(() => switchOf()?.checked === true && !switchOf().disabled, 'the switch on');
    switchOf().checked = false;
    switchOf().dispatchEvent(new Event('change'));
    await until(() => byId('share-status')?.textContent === messageFor('network') && !switchOf().disabled, 'read again');
    expect(switchOf().checked).toBe(false);
    expect(byId('share-url')).toBeNull();
    expect(await sharedCode(g.season_id)).toBeNull();
  });

  it('a change lost and the read after it lost too: not known, with "Try again"; a refusal puts the switch back', async () => {
    const { a, g, code } = await sharedSeason('Lost twice');
    let reads = 0;
    mount(a, { apiFor: patched(a, (b) => ({ setShare: () => lost(), shareCodeOf: (id) => (reads++ === 0 ? b.shareCodeOf(id) : lost()) })) });
    await openSeason(g);
    await until(() => switchOf()?.checked === true && !switchOf().disabled, 'the switch on');
    switchOf().checked = false;
    switchOf().dispatchEvent(new Event('change'));
    await until(() => byId('share-status')?.textContent === TEXT.shareUnknown, 'not known');
    expect(switchOf().indeterminate).toBe(true);
    expect(switchOf().disabled).toBe(true);
    expect(!!byId('share-retry')).toBe(true);
    expect(await sharedCode(g.season_id)).toBe(code);
    // Refused: back to what was known (on), with the reason.
    mount(a, { apiFor: patched(a, () => ({ setShare: async () => ({ ok: false as const, code: 'not_allowed' }) })) });
    await openSeason(g);
    await until(() => switchOf()?.checked === true && !switchOf().disabled, 'the switch on');
    switchOf().checked = false;
    switchOf().dispatchEvent(new Event('change'));
    await until(() => byId('share-status')?.textContent === messageFor('not_allowed'), 'the refusal');
    expect(switchOf().checked).toBe(true);
    expect(switchOf().disabled).toBe(false);
    expect(byId('share-url').textContent).toBe(shareLink(code));
  });
});

describe('review R3.1-4: the sentence after "Delete my data" is shown when the home page is read over a slow network', () => {
  it('myGroups taking 30 ms: the page is drawn again, then says the data is deleted, once', async () => {
    const a = await person();
    await groupOf(a, 'Slow home');
    const slow = patched(a, (b) => ({ myGroups: async () => (await new Promise((r) => setTimeout(r, 30)), b.myGroups()) }));
    mount(a, { apiFor: slow });
    await until(() => !!byId('delete-data'), 'the delete button');
    byId('delete-data').click();
    await until(() => text().includes(TEXT.noGroups) && byId('data-status')?.textContent === TEXT.dataDeleted, 'deleted, and said');
    // Said once: the next drawing of home says nothing.
    const said = byId('data-status');
    location.hash = '#/x';
    location.hash = '#/';
    // The next drawing of home: a new status element, on the page once the groups are read.
    await until(() => !!byId('data-status') && byId('data-status') !== said && text().includes(TEXT.noGroups), 'home drawn again');
    expect(byId('data-status').textContent).toBe('');
  });
});

describe('review R3.1-2 on the page: a leave or a deletion held by a recent wrong answer says until when', () => {
  const at = '2026-12-15T12:40:00Z';
  it('"Leave this group" answered wait: the sentence with the time; the player stays on the group page', async () => {
    const a = await person();
    const g = await groupOf(a, 'Held');
    const pat = await joinAs(g.join_code, 'Pat');
    mount(pat.p, { apiFor: patched(pat.p, () => ({ leaveGroup: async () => ({ ok: false as const, code: 'wait', retry_at: at }) })) });
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!byId('leave-group'), 'the leave button');
    byId('leave-group').click();
    await until(() => (byId('leave-status')?.textContent ?? '') !== '', 'the sentence');
    expect(byId('leave-status').textContent).toBe(leaveWaitSentence('leave', at));
    expect(byId<HTMLButtonElement>('leave-group').disabled).toBe(false);
    expect(await su(`select 1 from ${S}.members where id = $1`, [pat.member])).toHaveLength(1);
  });

  it('"Delete my data" answered wait: the sentence with the time; nothing is deleted; other refusals keep their sentence', async () => {
    const a = await person();
    await groupOf(a, 'Kept');
    let code = 'wait';
    mount(a, { apiFor: patched(a, () => ({ deleteMyData: async () => ({ ok: false as const, code, retry_at: at }) })) });
    await until(() => !!byId('delete-data'), 'the delete button');
    byId('delete-data').click();
    await until(() => (byId('data-status')?.textContent ?? '') !== '', 'the sentence');
    expect(byId('data-status').textContent).toBe(leaveWaitSentence('delete', at));
    expect(await su(`select 1 from ${S}.groups where user_id = $1`, [a.id])).toHaveLength(1);
    code = 'not_allowed';
    byId('delete-data').click();
    await until(() => byId('data-status').textContent === messageFor('not_allowed'), 'the other sentence');
  });

  it('the sentences, with a time and without', () => {
    const fmt = () => '12:40';
    expect(leaveWaitSentence('leave', at, fmt)).toBe('You gave a wrong answer in the last 10 minutes, so you can leave after 12:40.');
    expect(leaveWaitSentence('delete', at, fmt)).toBe('You gave a wrong answer in the last 10 minutes, so your data can be deleted after 12:40.');
    expect(leaveWaitSentence('leave')).toContain('after a few minutes.');
  });
});

describe("Manager's observation 3: the shared board's empty state speaks to a visitor", () => {
  it('a shared season with no players says "No players yet." without "Share the code."', async () => {
    const a = await person();
    const g = await groupOf(a, 'Empty shared');
    const on = await apiOf(a).setShare(g.season_id, true);
    if (!on.ok) throw new Error('not shared');
    mount(null);
    location.hash = `#/s/${on.share_code}`;
    await until(() => !!document.querySelector('.board-empty'), 'the empty state');
    expect(document.querySelector('.board-empty')?.textContent).toBe(TEXT.noPlayersShared);
    expect(text()).not.toContain('Share the code');
  });
});
