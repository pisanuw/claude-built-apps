// @vitest-environment jsdom
/**
 * Milestone 2 under jsdom, with the real Data API calls (src/lib/api.ts on supabase-js) answered by test/pglite-rest.ts
 * over migration 0001, each request as the person its token names: the season setup (AC-21, AC-22, AC-26, AC-27), the
 * season page with a clock passed in (AC-23), the stage-2 reveal (AC-24), the closed page (AC-25), the policy on every
 * page (AC-26), another season (AC-27), and the carried findings R1.2-2 (a stale puzzle row on "Try again") and R1.2-4
 * (a failed "Try again" says so).
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { answerHash } from '../src/core/answers';
import { CODE_MESSAGES, messageFor, TEXT } from '../src/core/messages';
import { NO_POLICY } from '../src/core/policy';
import { forwardSlots } from '../src/core/plan';
import { buildSchedule, localText } from '../src/core/schedule';
import { puzzleByKey } from '../src/engine';
import { SupabaseApi, type Api } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { topUp } from '../src/ui/inputs';
import { mountApp, parseRoute, type AppDeps, type Person } from '../src/ui/app';
import { pendingKey, UNFINISHED } from '../src/ui/setup';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';
import { pinClock } from './clock-shift';

// Review R5.1-4: this file's dates are written as of December 2026 (a schedule around the change of the clocks in
// March 2027, a puzzle that has not opened, one closed in December), so its clock, and the stand-in database's, is
// pinned there; the dates stay as written whenever it runs. The other files run with TPS_CLOCK_AT moved freely.
pinClock('2026-12-17T12:00:00Z');

// Saving a season prepares up to 300 inputs in the page (900 SHA-256 digests): more than vitest's default 5 s cap on a
// slow machine. The steps still wait for conditions, never for time (D-31).
vi.setConfig({ testTimeout: 60_000 });

/**
 * The next slot the page gives a puzzle not yet open, from its own first opening (review R4.1-6): the schedule keeps the
 * wall time, so on the days Los Angeles changes its clocks it is 22 or 24 hours on, not 23.
 */
const nextSlotOf = (firstOpenAt: Date) =>
  forwardSlots({ tz: 'America/Los_Angeles', firstOpen: localText('America/Los_Angeles', firstOpenAt.toISOString()), cadence: 'daily', windowHours: 24 }, Date.now(), 1)[0];

let rest: PgRest;
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;

beforeAll(async () => {
  rest = await PgRest.start();
}, 60_000);

let next = 0xa000;
const newPerson = (): Person => ({ id: uid(next++), email: `m2-${next}@example.com` });
const apiOf = (p: Person): Api =>
  new SupabaseApi(
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-m2-${p.id}` },
      global: { fetch: rest.fetch(), headers: { Authorization: `Bearer ${tokenFor(p.id)}` } },
    }),
  );

/** Waits for a condition the page reaches after its replies (no clock: one macrotask at a time). */
async function until(check: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 40_000; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const text = () => document.querySelector('main')?.textContent ?? '';
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const buttonNamed = (name: string) => [...document.querySelectorAll('main button')].find((b) => b.textContent === name) as HTMLButtonElement | undefined;
/** The puzzles picked, in order: the setup page's order control (AC-44). */
const picked = () => byId<HTMLInputElement>('setup-puzzle-order').value.split(',').filter((k) => k !== '');
const check = (id: string, on = true) => {
  // A puzzle of the library (from milestone 4, AC-44): "Add to the season" puts it last; the list's "Remove" takes it out.
  const key = /^setup-puzzle-(p\d\d)$/.exec(id)?.[1];
  if (key) {
    if (on && !picked().includes(key)) byId<HTMLButtonElement>(`pick-add-${key}`).click();
    if (!on && picked().includes(key)) byId<HTMLButtonElement>(`order-remove-${key}`).click();
    return;
  }
  const el = byId<HTMLInputElement>(id);
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const setValue = (id: string, value: string) => {
  const el = byId<HTMLInputElement>(id);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

let clock: number | null = null;
let destroyers: (() => void)[] = [];
afterEach(() => {
  for (const d of destroyers) d();
  destroyers = [];
  clock = null;
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

function mount(first: Person, apiFor: (p: Person) => Api = apiOf, store?: Map<string, string>) {
  for (const d of destroyers) d();
  destroyers = [];
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let cb: (p: Person | null) => void = () => undefined;
  const deps: AppDeps = {
    onPerson: (c) => {
      cb = c;
      c(first);
    },
    apiFor,
    mountSignIn: null,
    zones: () => ['America/Los_Angeles', 'Europe/Madrid', 'UTC'],
    defaultZone: () => 'America/Los_Angeles',
    now: () => clock ?? Date.now(),
    storage: store
      ? {
          getItem: (k) => store.get(k) ?? null,
          setItem: (k, v) => void store.set(k, v),
          removeItem: (k) => void store.delete(k),
          get length() {
            return store.size;
          },
          key: (i) => [...store.keys()][i] ?? null,
        }
      : null,
  };
  const app = mountApp(root, deps);
  destroyers.push(app.destroy);
  return { setPerson: (p: Person | null) => cb(p) };
}

async function person(): Promise<Person> {
  const p = newPerson();
  await rest.addUser(p.id, p.email ?? undefined);
  return p;
}

/** A group made through the API (create_group), its Warm-up season, and the page on the organiser's setup of it. */
async function groupOf(a: Person, tz = 'America/Los_Angeles') {
  const r = await apiOf(a).createGroup('Puzzle club', tz, true);
  if (!r.ok) throw new Error(r.code);
  return r;
}

async function openSetup(groupId: string, seasonId: string) {
  location.hash = `#/g/${groupId}/season/${seasonId}/setup`;
  await until(() => !!byId('setup-save'), 'the setup page');
}

/** Fills the setup form: three library puzzles, daily from a local time in Los Angeles, a policy. */
function fillSetup(opts: { first?: string; keys?: string[]; policy?: string | null; note?: string; cadence?: string; window?: string } = {}) {
  setValue('setup-name', 'Winter term');
  check(`setup-cadence-${opts.cadence ?? 'daily'}`);
  setValue('setup-zone', 'America/Los_Angeles');
  setValue('setup-first', opts.first ?? '2027-03-13T09:00');
  setValue('setup-window', opts.window ?? (opts.cadence === 'weekly' ? '168' : '24'));
  for (const k of ['p01', 'p02', 'p03']) check(`setup-puzzle-${k}`, (opts.keys ?? ['p01', 'p02', 'p03']).includes(k));
  if (opts.policy) check(`setup-ai-${opts.policy}`);
  if (opts.note !== undefined) byId<HTMLTextAreaElement>('setup-ai-note').value = opts.note;
}

const save = () => byId<HTMLFormElement>('setup-form').requestSubmit();
const puzzlesOf = (seasonId: string) =>
  su<{ id: string; position: number; puzzle_key: string; title: string; open_at: Date; close_at: Date; stages: number }>(
    `select id, position, puzzle_key, title, open_at, close_at, stages from ${S}.season_puzzles where season_id = $1 order by position`,
    [seasonId],
  );
const poolCount = async (spId: string) => Number((await su<{ n: string }>(`select count(*) as n from ${S}.pool where season_puzzle_id = $1`, [spId]))[0].n);

describe('AC-21 and AC-22: the season setup page writes the season from buildSchedule, and makes the inputs', () => {
  it('saves three library puzzles with positions 1 to 3 and the schedule, shows the zone and its offset, and prepares 100 inputs each', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'not_allowed' });
    expect(byId('setup-zone-hint').textContent).toBe('America/Los_Angeles, UTC-8');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    const rows = await puzzlesOf(g.season_id);
    const sched = buildSchedule({ tz: 'America/Los_Angeles', firstOpen: '2027-03-13T09:00', cadence: 'daily', count: 3 });
    expect(sched.ok).toBe(true);
    expect(rows.map((r) => [r.position, r.puzzle_key, r.title, r.open_at.toISOString(), r.close_at.toISOString()])).toEqual(
      (sched.ok ? sched.slots : []).map((s, i) => [i + 1, ['p01', 'p02', 'p03'][i], ['Lantern Row', 'Bakery Queue', 'Seed Trays'][i], s.open_at, s.close_at]),
    );
    expect(rows[0].id).toBe(g.season_puzzle_id); // the Warm-up's row is kept, not made again
    for (const r of rows) expect(await poolCount(r.id)).toBe(100);
    expect(byId('inputs-ready').textContent).toBe('Inputs ready: 100 for each puzzle');
    const [season] = await su<{ name: string; ai_policy: string; cadence: string }>(`select name, ai_policy, cadence from ${S}.seasons where id = $1`, [g.season_id]);
    expect(season).toEqual({ name: 'Winter term', ai_policy: 'not_allowed', cadence: 'daily' });
    // Every pool row of p02 and p03 was hashed by its own puzzle's generator.
    for (const r of rows.slice(1)) {
      const pool = await su<{ seed: number; salt: string; hash1: string; hash2: string }>(`select seed, salt, hash1, hash2 from ${S}.pool where season_puzzle_id = $1 limit 5`, [r.id]);
      for (const row of pool) {
        const answers = puzzleByKey(r.puzzle_key)!.generate(Number(row.seed)).answers;
        expect(row.hash1).toBe(await answerHash(row.salt, 1, answers[0]));
        expect(row.hash2).toBe(await answerHash(row.salt, 2, answers[1]));
      }
    }
  });

  it('a weekly season in another zone; a bad window and a missing first opening are refused in the page', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p02'], cadence: 'weekly' });
    // The window follows the cadence while it holds the other cadence's default.
    check('setup-cadence-daily');
    expect(byId<HTMLInputElement>('setup-window').value).toBe('24');
    check('setup-cadence-weekly');
    expect(byId<HTMLInputElement>('setup-window').value).toBe('168');
    setValue('setup-window', '0');
    save();
    expect(byId('setup-status').textContent).toBe(CODE_MESSAGES.bad_window);
    setValue('setup-window', '168');
    setValue('setup-first', '');
    save();
    expect(byId('setup-status').textContent).toBe(CODE_MESSAGES.bad_first_open);
    setValue('setup-zone', 'Europe/Madrid');
    setValue('setup-first', '2027-03-27T02:30');
    expect(byId('setup-zone-hint').textContent).toBe('Europe/Madrid, UTC+1');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    const rows = await puzzlesOf(g.season_id);
    expect(rows.map((r) => [r.puzzle_key, r.open_at.toISOString(), r.close_at.toISOString()])).toEqual([['p02', '2027-03-27T01:30:00.000Z', '2027-04-03T01:30:00.000Z']]);
    const [grp] = await su<{ tz: string }>(`select tz from ${S}.groups where id = $1`, [g.group_id]);
    expect(grp.tz).toBe('Europe/Madrid');
  });

  it("each puzzle's times can be edited by hand; the database refuses a close before the open; the inputs handed out do not change; a later save of the policy keeps the hand-edited times", async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    const h = mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'with_credit', first: '2026-01-05T09:00' });
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    // B joins and takes an input for puzzle 1 (open since 2026).
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    await su(`update ${S}.season_puzzles set close_at = now() + interval '1 day' where id = $1`, [g.season_puzzle_id]);
    const got = await apiOf(b).assignInput(g.season_puzzle_id);
    expect(got.ok).toBe(true);
    await openSetup(g.group_id, g.season_id);
    setValue('times-open-1', '2026-01-06T10:00');
    setValue('times-close-1', '2026-01-06T09:00');
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('times-status-1')?.textContent === CODE_MESSAGES.bad_times, 'bad_times');
    setValue('times-close-1', '2030-01-06T09:00');
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.timesSaved}`, 'times saved');
    const [row] = await puzzlesOf(g.season_id);
    expect([row.open_at.toISOString(), row.close_at.toISOString()]).toEqual(['2026-01-06T18:00:00.000Z', '2030-01-06T17:00:00.000Z']);
    expect(await apiOf(b).assignInput(g.season_puzzle_id)).toEqual(got);
    // A save that changes only the policy leaves the hand-edited times.
    check('setup-ai-allowed');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved again');
    const [again] = await puzzlesOf(g.season_id);
    expect(again.close_at.toISOString()).toBe('2030-01-06T17:00:00.000Z');
    // Dropping the claimed puzzle is refused before anything is written.
    check('setup-puzzle-p01', false);
    setValue('setup-window', '24');
    save();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.claimedNoRemove}`, 'the refusal of a removal');
    expect((await puzzlesOf(g.season_id)).map((r) => r.puzzle_key)).toEqual(['p01', 'p02', 'p03']);
    h.setPerson(null);
  });

  it('a puzzle with no input handed out is replaced: reset_pool first, then the new key, and new inputs from its own generator', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'] });
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    expect(await poolCount(g.season_puzzle_id)).toBe(100);
    check('setup-puzzle-p01', false);
    check('setup-puzzle-p03');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved with p03');
    const rows = await puzzlesOf(g.season_id);
    expect(rows.map((r) => [r.id, r.puzzle_key, r.title])).toEqual([[g.season_puzzle_id, 'p03', 'Seed Trays']]);
    const pool = await su<{ seed: number; salt: string; hash1: string }>(`select seed, salt, hash1 from ${S}.pool where season_puzzle_id = $1`, [g.season_puzzle_id]);
    expect(pool).toHaveLength(100);
    for (const r of pool.slice(0, 10)) expect(r.hash1).toBe(await answerHash(r.salt, 1, puzzleByKey('p03')!.generate(Number(r.seed)).answers[0]));
  });

  it('"Make more inputs" raises max_players and adds the difference to every library puzzle', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await until(() => byId('inputs-ready')?.textContent === 'Inputs ready: 100 for each puzzle', 'ready');
    setValue('setup-max-players', '201');
    buttonNamed('Make more inputs')!.click();
    expect(byId('inputs-status').textContent).toBe(CODE_MESSAGES.bad_max_players);
    setValue('setup-max-players', '130');
    buttonNamed('Make more inputs')!.click();
    await until(() => byId('inputs-ready')?.textContent === 'Inputs ready: 130 for each puzzle', 'more');
    const [grp] = await su<{ max_players: number }>(`select max_players from ${S}.groups where id = $1`, [g.group_id]);
    expect(grp.max_players).toBe(130);
    const idx = await su<{ idx: number }>(`select idx from ${S}.pool where season_puzzle_id = $1 order by idx`, [g.season_puzzle_id]);
    expect(idx.map((r) => r.idx)).toEqual(Array.from({ length: 130 }, (_, i) => i));
  });

  it('the season name and the note follow the database rules; a player and a stranger get no setup page', async () => {
    const a = await person();
    const b = await person();
    const d = await person();
    const g = await groupOf(a);
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    const h = mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed' });
    setValue('setup-name', '　 ​');
    save();
    expect(byId('setup-status').textContent).toBe(CODE_MESSAGES.bad_season_name);
    setValue('setup-name', 'Fine');
    setValue('setup-retention', '6');
    save();
    expect(byId('setup-status').textContent).toBe(CODE_MESSAGES.bad_retention);
    for (const who of [b, d]) {
      h.setPerson(who);
      location.hash = `#/g/${g.group_id}/season/${g.season_id}/setup`;
      await until(() => text().includes(CODE_MESSAGES.not_allowed) || text().includes(CODE_MESSAGES.not_member), 'refused');
      expect(byId('setup-save')).toBeNull();
    }
  });
});

describe('AC-21: through the Data API, only the organiser writes seasons and season puzzles; the constraints refuse the rest', () => {
  it('B (a player) and D (a stranger) are refused every insert, update and delete; A is allowed; the codes map to sentences', async () => {
    const a = await person();
    const b = await person();
    const d = await person();
    const g = await groupOf(a);
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    const slot = { open_at: '2027-01-04T17:00:00Z', close_at: '2027-01-05T17:00:00Z' };
    const newPuzzle = { season_id: g.season_id, position: 2, kind: 'library' as const, puzzle_key: 'p02', title: 'Bakery Queue', stages: 2, ...slot };
    for (const who of [b, d]) {
      const api = apiOf(who);
      await expect(api.insertSeason({ group_id: g.group_id, name: 'Mine', cadence: 'daily', ai_policy: null, ai_note: null })).rejects.toMatchObject({ code: 'not_allowed' });
      await expect(api.updateSeason(g.season_id, { name: 'Taken' })).rejects.toMatchObject({ code: 'not_allowed' });
      await expect(api.insertPuzzles([newPuzzle])).rejects.toMatchObject({ code: 'not_allowed' });
      await expect(api.updatePuzzle(g.season_puzzle_id, { open_at: slot.open_at })).rejects.toMatchObject({ code: 'not_allowed' });
      await expect(api.deletePuzzle(g.season_puzzle_id)).rejects.toMatchObject({ code: 'not_allowed' });
      await expect(api.updateGroup(g.group_id, { retention_days: 9 })).rejects.toMatchObject({ code: 'not_allowed' });
    }
    const [unchanged] = await su<{ name: string; n: string }>(`select s.name, (select count(*) from ${S}.season_puzzles p where p.season_id = s.id)::text as n from ${S}.seasons s where s.id = $1`, [g.season_id]);
    expect(unchanged).toEqual({ name: 'Warm-up', n: '1' });
    const api = apiOf(a);
    await api.insertPuzzles([newPuzzle]);
    await api.updateSeason(g.season_id, { name: 'Mine now' });
    await expect(api.updatePuzzle(g.season_puzzle_id, { open_at: '2030-01-01T00:00:00Z', close_at: '2029-01-01T00:00:00Z' })).rejects.toMatchObject({ code: 'bad_times' });
    await expect(api.insertPuzzles([{ ...newPuzzle, position: 3 }])).rejects.toMatchObject({ code: 'puzzle_taken' });
    await expect(api.insertPuzzles([{ ...newPuzzle, position: 3, puzzle_key: 'P-03' }])).rejects.toMatchObject({ code: 'network' });
    await expect(api.updateSeason(g.season_id, { ai_note: 'x'.repeat(301) })).rejects.toMatchObject({ code: 'bad_note' });
    await expect(api.updateSeason(g.season_id, { name: ' padded ' })).rejects.toMatchObject({ code: 'bad_season_name' });
    await expect(api.updateGroup(g.group_id, { retention_days: 366 })).rejects.toMatchObject({ code: 'bad_retention' });
    await expect(api.updateGroup(g.group_id, { max_players: 201 })).rejects.toMatchObject({ code: 'bad_max_players' });
    await api.deletePuzzle((await puzzlesOf(g.season_id))[1].id);
    expect((await puzzlesOf(g.season_id)).map((r) => r.puzzle_key)).toEqual(['p01']);
  });

  it('more than 30 puzzles in a season and a sixth season are refused with their sentences', async () => {
    const a = await person();
    const g = await groupOf(a);
    const api = apiOf(a);
    const many = Array.from({ length: 29 }, (_, i) => ({ season_id: g.season_id, position: i + 2, kind: 'library' as const, puzzle_key: `x${i}`, title: `Puzzle ${i}`, stages: 2, open_at: '2027-01-04T17:00:00Z', close_at: '2027-01-05T17:00:00Z' }));
    await api.insertPuzzles(many);
    await expect(api.insertPuzzles([{ ...many[0], position: 30, puzzle_key: 'x99' }])).rejects.toMatchObject({ code: 'too_many_puzzles' });
    for (let i = 0; i < 4; i++) await api.insertSeason({ group_id: g.group_id, name: `S${i}`, cadence: 'daily', ai_policy: null, ai_note: null });
    await expect(api.insertSeason({ group_id: g.group_id, name: 'Sixth', cadence: 'daily', ai_policy: null, ai_note: null })).rejects.toMatchObject({ code: 'too_many_seasons' });
  });
});

describe('AC-26: the AI-use policy must be chosen, and shows on the join confirmation, the season page and every puzzle page', () => {
  it('the save button names the missing choice; then the policy and the note (as text) reach every page', async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    const h = mount(a);
    await openSetup(g.group_id, g.season_id);
    expect(byId('setup-save').textContent).toBe('Save season: choose an AI-use policy first');
    expect([...document.querySelectorAll<HTMLInputElement>('input[name="setup-ai"]')].map((i) => i.checked)).toEqual([false, false, false]);
    fillSetup({ keys: ['p01'], first: '2026-01-05T09:00' });
    save();
    expect(byId('setup-status').textContent).toBe(CODE_MESSAGES.no_policy);
    expect(document.activeElement).toBe(byId('setup-ai'));
    expect((await su<{ ai_policy: string | null }>(`select ai_policy from ${S}.seasons where id = $1`, [g.season_id]))[0].ai_policy).toBeNull();
    check('setup-ai-not_allowed');
    expect(byId('setup-save').textContent).toBe('Save season');
    byId<HTMLTextAreaElement>('setup-ai-note').value = '<b>Bring paper</b> & pens';
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '1 day' where season_id = $1`, [g.season_id]);
    // The join confirmation.
    h.setPerson(b);
    location.hash = `#/join/${g.join_code}`;
    await until(() => byId<HTMLInputElement>('join-code')?.value === g.join_code, 'the join form');
    byId<HTMLInputElement>('join-nickname').value = 'Bea';
    byId<HTMLInputElement>('join-age').checked = true;
    byId<HTMLFormElement>('join-code').form!.requestSubmit();
    await until(() => text().includes('You joined as Bea.'), 'the confirmation');
    expect(document.querySelector('.joined')?.textContent).toContain('Winter term');
    expect(document.querySelector('.joined')?.textContent).toContain('No AI help.');
    expect(document.querySelector('.joined')?.textContent).toContain('Note from the organiser: <b>Bring paper</b> & pens');
    expect(document.querySelector('.joined b')).toBeNull();
    // The season page.
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => text().includes('Puzzles') && text().includes('No AI help.'), 'the season page');
    // The puzzle page: the policy comes before the statement.
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => !!byId('stage-heading'), 'the puzzle');
    const policy = document.querySelector('main .policy')!;
    expect(policy.textContent).toContain('No AI help.');
    expect(policy.compareDocumentPosition(byId('stage-heading')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Going back to the group does not show the confirmation again.
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You play in this group.'), 'the group page');
    expect(text()).not.toContain('You joined as');
  });

  it('a season with no policy chosen tells players so', async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    await topUp(apiOf(a), [g.season_puzzle_id], 3, () => true);
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    mount(b);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => !!byId('stage-heading'), 'the puzzle');
    expect(text()).toContain(NO_POLICY);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => text().includes('Puzzles'), 'the season page');
    expect(text()).toContain(NO_POLICY);
  });
});

describe('AC-23: the season page with a clock passed in', () => {
  it('before the first opening, between the second opening and its close, and after the last close of 5 puzzles; own marks in words', async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    const api = apiOf(a);
    await api.updateSeason(g.season_id, { ai_policy: 'allowed', name: 'Five' });
    const sched = buildSchedule({ tz: 'America/Los_Angeles', firstOpen: '2026-12-14T09:00', cadence: 'daily', count: 5 });
    if (!sched.ok) throw new Error('schedule');
    await api.updatePuzzle(g.season_puzzle_id, sched.slots[0]);
    await api.insertPuzzles(['p02', 'p03', 'x4', 'x5'].map((k, i) => ({ season_id: g.season_id, position: i + 2, kind: 'library' as const, puzzle_key: k, title: `Puzzle ${i + 2}`, stages: 2, ...sched.slots[i + 1] })));
    const join = await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    if (!join.ok) throw new Error('join');
    // Bea's own solves, written as the database owner: stage 1 of puzzle 1 and both stages of puzzle 2.
    const rows = await puzzlesOf(g.season_id);
    for (const [pos, stage] of [[1, 1], [2, 1], [2, 2]]) await su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage) values ($1, $2, $3, $4)`, [rows[pos - 1].id, join.member_id, b.id, stage]);
    mount(b);
    clock = Date.parse('2026-12-14T16:00:00Z'); // before the first opening
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => !!document.querySelector('main ol.puzzles'), 'the season page');
    const items = () => [...document.querySelectorAll('main ol.puzzles li')].map((li) => li.textContent);
    expect(items()[0]).toBe('Lantern Row Opens Mon 14 Dec, 09:00 (America/Los_Angeles) Stage 1 solved');
    expect(items()[1]).toBe('Puzzle 2 Opens Tue 15 Dec, 09:00 (America/Los_Angeles) Stage 2 solved');
    expect(text()).toContain('Starts Mon 14 Dec, 09:00 (America/Los_Angeles).');
    expect(text()).toContain('AI help is allowed.');
    clock = Date.parse('2026-12-15T18:00:00Z'); // the second is open
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You play in this group.'));
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => !!document.querySelector('main ol.puzzles'), 'the season page again');
    expect(items()[0]).toBe('Lantern Row Closed Tue 15 Dec Stage 1 solved');
    expect(items()[1]).toBe('Puzzle 2 Open until Wed 16 Dec, 09:00 (America/Los_Angeles) Stage 2 solved');
    expect(items()[2]).toBe('Puzzle 3 Opens Wed 16 Dec, 09:00 (America/Los_Angeles)');
    expect(text()).toContain('Running until Sat 19 Dec, 09:00 (America/Los_Angeles).');
    clock = Date.parse('2026-12-20T00:00:00Z'); // after the last close
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You play in this group.'));
    expect(text()).toContain('Ended Sat 19 Dec.');
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => !!document.querySelector('main ol.puzzles'), 'the season page, ended');
    expect(items()[4]).toBe('Puzzle 5 Closed Sat 19 Dec');
    // Every time of day on the page carries the zone's name.
    for (const t of items()) if (/\d\d:\d\d/.test(t ?? '')) expect(t).toContain('(America/Los_Angeles)');
  });

  it('a puzzle that has not opened shows when it opens and no input, statement or answer box; the database decides, not the page clock', async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    await su(`update ${S}.season_puzzles set open_at = '2027-01-04T17:00:00Z', close_at = '2027-01-05T17:00:00Z' where id = $1`, [g.season_puzzle_id]);
    mount(b);
    clock = Date.parse('2027-01-04T18:00:00Z'); // the page's clock says open; the database's says not yet
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => text().includes('This puzzle opens on Mon 4 Jan, 09:00 (America/Los_Angeles).'), 'not open');
    expect(byId('puzzle-input')).toBeNull();
    expect(byId('answer')).toBeNull();
    expect(byId('stage-heading')).toBeNull();
  });
});

describe('AC-24 and AC-25: the stage-2 reveal, a one-stage puzzle, and a closed puzzle', () => {
  async function playing(stages = 2) {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    if (stages === 1) {
      await su(`update ${S}.season_puzzles set stages = 1 where id = $1`, [g.season_puzzle_id]);
    }
    await topUp(apiOf(a), [g.season_puzzle_id], 5, () => true);
    const join = await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    if (!join.ok) throw new Error('join');
    return { a, b, g, member: join.member_id };
  }

  it('a one-stage puzzle says "Puzzle done." and shows no stage 2', async () => {
    const { b, g } = await playing(1);
    mount(b);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => !!byId('answer'), 'the answer box');
    const answer = puzzleByKey('p01')!.solve(byId<HTMLTextAreaElement>('puzzle-input').value)[0];
    byId<HTMLInputElement>('answer').value = answer;
    byId<HTMLFormElement>('answer').form!.requestSubmit();
    await until(() => byId('answer-result').textContent === TEXT.oneStageDone, 'done');
    expect(text()).toContain(TEXT.puzzleDone);
    expect(byId('answer')).toBeNull();
    expect(text()).not.toContain('Stage 2');
  });

  it('closed with an input: the closed sentence, the input, the own result with its time, and no answer box; without a solve: "You did not solve this one"', async () => {
    const { b, g, member } = await playing();
    await apiOf(b).assignInput(g.season_puzzle_id);
    await su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage, solved_at) values ($1, $2, $3, 1, '2026-12-08T15:42:00Z')`, [g.season_puzzle_id, member, b.id]);
    await su(`update ${S}.season_puzzles set open_at = '2026-12-07T17:00:00Z', close_at = '2026-12-08T17:00:00Z' where id = $1`, [g.season_puzzle_id]);
    const h = mount(b);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => text().includes(TEXT.closedPuzzle) && !!byId('puzzle-input'), 'closed');
    expect(text()).toContain('Stage 1 solved on Tue 8 Dec, 07:42 (America/Los_Angeles).');
    expect(byId('answer')).toBeNull();
    expect(document.querySelector('form.answer-form')).toBeNull();
    await su(`delete from ${S}.solves where member_id = $1`, [member]);
    h.setPerson(null);
    h.setPerson(b);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => text().includes(TEXT.notSolved), 'not solved');
    expect(byId('answer')).toBeNull();
  });

  it('closed with no input: the closed sentence and no input; an answer the database refuses as closed draws the closed page even when the page clock says open', async () => {
    const { a, g } = await playing();
    const c = await person();
    await apiOf(c).joinGroup(g.join_code, 'Cy', true);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '2 days', close_at = now() - interval '1 day' where id = $1`, [g.season_puzzle_id]);
    mount(c);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => text().includes(TEXT.closedPuzzle), 'closed, no input');
    expect(byId('puzzle-input')).toBeNull();
    // Another player with an input while open, then the database closes it before the answer arrives.
    const d = await person();
    await apiOf(d).joinGroup(g.join_code, 'Dee', true);
    await su(`update ${S}.season_puzzles set close_at = now() + interval '1 day' where id = $1`, [g.season_puzzle_id]);
    void a;
    mount(d);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => !!byId('answer'), 'the answer box');
    await su(`update ${S}.season_puzzles set close_at = now() - interval '1 minute' where id = $1`, [g.season_puzzle_id]);
    clock = Date.now() - 3_600_000; // the page still thinks it is open
    byId<HTMLInputElement>('answer').value = '1';
    byId<HTMLFormElement>('answer').form!.requestSubmit();
    await until(() => byId('answer') === null && text().includes(TEXT.closedPuzzle), 'the closed page');
    expect(byId('puzzle-input')).not.toBeNull();
    expect(text()).toContain(TEXT.notSolved);
    expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.attempts where season_puzzle_id = $1`, [g.season_puzzle_id]))[0].n)).toBe(0);
  });
});

describe('AC-27: settings in words, another season, newest first, and a sixth season refused', () => {
  it('saves show times and retention, shows them on the group page, starts a second season with the first one\'s cadence and policy and no puzzles, and refuses a sixth', async () => {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    const h = mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'with_credit', keys: ['p01'], cadence: 'weekly', note: 'Say which tool.' });
    check('setup-show-times');
    // Review RPT.2 and RPF1.1: the field names the group's last puzzle, in any season.
    expect(document.querySelector('label[for="setup-retention"]')?.textContent).toBe("Delete the group's player data N days after its last puzzle closes, in any season (N from 7 to 365)");
    setValue('setup-retention', '45');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You run this group.'), 'the group page');
    expect(text()).toContain("Player data is deleted 45 days after the group's last puzzle closes.");
    expect(text()).toContain('When each player solved is shown.');
    expect(text()).toContain('Up to 100 players.');
    buttonNamed('Start another season')!.click();
    await until(() => parseRoute(location.hash).name === 'setup' && !!byId('setup-save'), 'the new season setup');
    const seasons = await su<{ id: string; name: string; cadence: string; ai_policy: string; ai_note: string; n: string }>(
      `select s.id, s.name, s.cadence, s.ai_policy, s.ai_note, (select count(*) from ${S}.season_puzzles p where p.season_id = s.id)::text as n from ${S}.seasons s where s.group_id = $1 order by s.created_at`,
      [g.group_id],
    );
    expect(seasons.map((s) => [s.name, s.cadence, s.ai_policy, s.ai_note, s.n])).toEqual([
      ['Winter term', 'weekly', 'with_credit', 'Say which tool.', '1'],
      ['Season 2', 'weekly', 'with_credit', 'Say which tool.', '0'],
    ]);
    expect(text()).toContain(TEXT.noPuzzlesYet);
    expect(byId('setup-cadence-weekly') as HTMLInputElement).toHaveProperty('checked', true);
    // Newest first on the group page, for the organiser and for a player, each with its state.
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You run this group.'), 'the group page');
    const headings = () => [...document.querySelectorAll('main .season h4')].map((x) => x.textContent);
    expect(headings()).toEqual(['Season 2', 'Winter term']);
    h.setPerson(b);
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You play in this group.'), "the player's group page");
    expect(headings()).toEqual(['Season 2', 'Winter term']);
    expect([...document.querySelectorAll('main .season .season-state')].map((x) => x.textContent)).toEqual(['No puzzles yet.', expect.stringMatching(/^(Starts|Running until|Ended) /)]);
    expect(buttonNamed('Start another season')).toBeUndefined();
    // Three more, then the sixth is refused with its sentence.
    for (let i = 0; i < 3; i++) await apiOf(a).insertSeason({ group_id: g.group_id, name: `S${i}`, cadence: 'daily', ai_policy: null, ai_note: null });
    h.setPerson(a);
    location.hash = `#/g/${g.group_id}`;
    await until(() => !!buttonNamed('Start another season'), 'the button');
    buttonNamed('Start another season')!.click();
    await until(() => byId('another-status')?.textContent === 'A group can have 5 seasons.', 'refused');
  });
});

describe('carried findings R1.2-2 and R1.2-4: "Try again" on the group page', () => {
  async function notReady() {
    const a = await person();
    const g = await groupOf(a);
    return { a, g };
  }

  it('R1.2-2: the puzzle row is read again before inputs are made, so a key changed since the page was drawn gets inputs from its own generator', async () => {
    const { a, g } = await notReady();
    mount(a);
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes(TEXT.notReady), 'the not-ready state');
    // Another tab replaces the key while this page still shows Lantern Row's state (the pool is empty, so it may).
    await su(`update ${S}.season_puzzles set puzzle_key = 'p02', title = 'Bakery Queue' where id = $1`, [g.season_puzzle_id]);
    buttonNamed('Try again')!.click();
    await until(() => !text().includes(TEXT.notReady) && !!byId('join-code-value'), 'ready');
    const pool = await su<{ seed: number; salt: string; hash1: string; hash2: string }>(`select seed, salt, hash1, hash2 from ${S}.pool where season_puzzle_id = $1`, [g.season_puzzle_id]);
    expect(pool).toHaveLength(100);
    for (const r of pool.slice(0, 10)) {
      const ans = puzzleByKey('p02')!.generate(Number(r.seed)).answers;
      expect([r.hash1, r.hash2]).toEqual([await answerHash(r.salt, 1, ans[0]), await answerHash(r.salt, 2, ans[1])]);
    }
  });

  it('R1.2-2, nearest case and another form: an unchanged key gets its own inputs; a puzzle that is no longer a library puzzle gets none', async () => {
    const { a, g } = await notReady();
    const r = await topUp(apiOf(a), [g.season_puzzle_id], 3, () => true);
    expect(r).toEqual({ failed: false, stopped: false });
    const [row] = await su<{ seed: number; salt: string; hash1: string }>(`select seed, salt, hash1 from ${S}.pool where season_puzzle_id = $1 limit 1`, [g.season_puzzle_id]);
    expect(row.hash1).toBe(await answerHash(row.salt, 1, puzzleByKey('p01')!.generate(Number(row.seed)).answers[0]));
    const other = await groupOf(a);
    await su(`update ${S}.season_puzzles set kind = 'upload', puzzle_key = null where id = $1`, [other.season_puzzle_id]);
    expect(await topUp(apiOf(a), [other.season_puzzle_id], 3, () => true)).toEqual({ failed: false, stopped: false });
    expect(await poolCount(other.season_puzzle_id)).toBe(0);
    // A person who changes stops it before any batch; a stranger's count is refused and reported.
    expect(await topUp(apiOf(a), [other.season_puzzle_id], 3, () => false)).toEqual({ failed: false, stopped: true });
    const d = await person();
    expect(await topUp(apiOf(d), [g.season_puzzle_id], 3, () => true)).toEqual({ failed: true, stopped: false });
  });

  it('R1.2-4: a failed "Try again" says so in the state\'s status line; a successful one leaves no such sentence', async () => {
    const { a, g } = await notReady();
    let fail = true;
    const failing = (p: Person): Api => {
      const real = apiOf(p);
      return new Proxy(real, {
        get(target, key, recv) {
          const v = Reflect.get(target, key, recv) as unknown;
          if (key === 'insertPool') return async (...args: unknown[]) => (fail ? Promise.reject(new Error('down')) : (v as (...x: unknown[]) => Promise<void>).apply(target, args));
          return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
        },
      });
    };
    mount(a, failing);
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes(TEXT.notReady), 'the not-ready state');
    expect(text()).not.toContain(TEXT.retryFailed);
    buttonNamed('Try again')!.click();
    await until(() => text().includes(TEXT.retryFailed) && buttonNamed('Try again')?.disabled === false, 'the failure sentence');
    fail = false;
    buttonNamed('Try again')!.click();
    await until(() => !text().includes(TEXT.notReady) && !!byId('join-code-value'), 'ready');
    expect(text()).not.toContain(TEXT.retryFailed);
  });
});

/** An Api whose `method` fails on its nth call: before the request ('before') or after it reached the database ('after'). */
function flaky(p: Person, method: keyof Api, mode: 'before' | 'after', nth = 1) {
  let calls = 0;
  const real = apiOf(p);
  return new Proxy(real, {
    get(target, key, recv) {
      const fn = Reflect.get(target, key, recv) as unknown;
      if (typeof fn !== 'function') return fn;
      if (key !== method) return (fn as (...x: unknown[]) => unknown).bind(target);
      return async (...args: unknown[]) => {
        calls += 1;
        if (calls !== nth) return (fn as (...x: unknown[]) => unknown).apply(target, args);
        if (mode === 'after') await (fn as (...x: unknown[]) => Promise<unknown>).apply(target, args);
        throw new Error('the answer was lost');
      };
    },
  });
}

const times = async (seasonId: string) => (await puzzlesOf(seasonId)).map((r) => [r.puzzle_key, r.open_at.toISOString()]);

describe('review R2.1-1: a save that fails part way is finished by saving again', () => {
  it('P2: a dropped update after the delete; the zone is not saved before the times; the second save puts every puzzle in the new zone', async () => {
    const a = await person();
    const g = await groupOf(a);
    // The first save updates Lantern Row's times once; the second save's first update is the one dropped.
    mount(a, () => flaky(a, 'updatePuzzle', 'before', 2));
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed' });
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    check('setup-puzzle-p03', false);
    setValue('setup-zone', 'Europe/Madrid');
    save();
    await until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network && !!byId('setup-save') && !byId<HTMLButtonElement>('setup-save').disabled, 'the failure');
    expect((await su<{ tz: string }>(`select tz from ${S}.groups where id = $1`, [g.group_id]))[0].tz).toBe('America/Los_Angeles');
    // Drawn again from the database, with what was typed.
    expect(byId<HTMLSelectElement>('setup-zone').value).toBe('Europe/Madrid');
    expect(picked().includes('p03')).toBe(false);
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved again');
    expect((await su<{ tz: string }>(`select tz from ${S}.groups where id = $1`, [g.group_id]))[0].tz).toBe('Europe/Madrid');
    expect(await times(g.season_id)).toEqual([
      ['p01', '2027-03-13T08:00:00.000Z'],
      ['p02', '2027-03-14T08:00:00.000Z'],
    ]);
    for (const r of await puzzlesOf(g.season_id)) expect(await poolCount(r.id)).toBe(100);
  });

  it('P3: the insert reached the database but its answer was lost; the second save makes the inputs instead of meeting the unique key', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a, () => flaky(a, 'insertPuzzles', 'after'));
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed' });
    save();
    await until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network && !byId<HTMLButtonElement>('setup-save').disabled, 'the failure');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    expect((await puzzlesOf(g.season_id)).map((r) => r.puzzle_key)).toEqual(['p01', 'p02', 'p03']);
    for (const r of await puzzlesOf(g.season_id)) expect(await poolCount(r.id)).toBe(100);
  });

  it("the group's update reached the database but its answer was lost: the second save completes it and the times are the new zone's", async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a, () => flaky(a, 'updateGroup', 'after'));
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'] });
    setValue('setup-zone', 'Europe/Madrid');
    save();
    await until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network && !byId<HTMLButtonElement>('setup-save').disabled, 'the failure');
    expect(byId<HTMLSelectElement>('setup-zone').value).toBe('Europe/Madrid');
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-03-13T09:00');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    expect(await times(g.season_id)).toEqual([['p01', '2027-03-13T08:00:00.000Z']]);
    expect(await poolCount(g.season_puzzle_id)).toBe(100);
  });
});

describe('review R2.1-3: a row-level action keeps what the organiser typed in the season form', () => {
  it('"Save times" and "Make more inputs" keep a chosen policy, a note, a ticked puzzle and another puzzle\'s typed times', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    check('setup-ai-not_allowed');
    byId<HTMLTextAreaElement>('setup-ai-note').value = 'Paper first.';
    check('setup-puzzle-p03');
    setValue('times-open-2', '2027-03-20T10:00');
    setValue('times-open-1', '2027-03-13T10:00');
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.timesSaved}`, 'times saved');
    expect(byId<HTMLInputElement>('setup-ai-not_allowed').checked).toBe(true);
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('Paper first.');
    expect(picked().includes('p03')).toBe(true);
    expect(byId<HTMLInputElement>('times-open-2').value).toBe('2027-03-20T10:00');
    expect(byId<HTMLInputElement>('times-open-1').value).toBe('2027-03-13T10:00');
    setValue('setup-max-players', '110');
    buttonNamed('Make more inputs')!.click();
    await until(() => byId('inputs-ready')?.textContent === 'Inputs ready: 110 for each puzzle', 'more inputs');
    expect(byId<HTMLInputElement>('setup-ai-not_allowed').checked).toBe(true);
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('Paper first.');
    expect(byId<HTMLInputElement>('setup-max-players').value).toBe('110');
    // Nothing typed was saved by those two actions.
    expect((await su<{ ai_policy: string }>(`select ai_policy from ${S}.seasons where id = $1`, [g.season_id]))[0].ai_policy).toBe('allowed');
  });
});

describe('AC-23 and AC-25 (acceptance/m2.md, REJECT): the database, not the device clock, decides open or closed for a player who holds an input', () => {
  const MIN = 60_000;
  async function holding(solved: number[] = []) {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    await topUp(apiOf(a), [g.season_puzzle_id], 3, () => true);
    const join = await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    if (!join.ok) throw new Error('join');
    await apiOf(b).assignInput(g.season_puzzle_id);
    for (const stage of solved) await su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage) values ($1, $2, $3, $4)`, [g.season_puzzle_id, join.member_id, b.id, stage]);
    return { b, g };
  }
  const openPuzzle = async (g: { group_id: string; season_id: string }) => {
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => !!byId('puzzle-input'), 'the puzzle with its input');
  };
  const closedCount = () => (text().match(/This puzzle has closed\./g) ?? []).length;

  for (const [label, skew] of [
    ['15 minutes fast', 15 * MIN],
    ['a day fast', 24 * 60 * MIN],
  ] as const) {
    it(`device ${label}, the database open for 10 more minutes: the answer box is there and the answer is judged`, async () => {
      const { b, g } = await holding();
      await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() + interval '10 minutes' where id = $1`, [g.season_puzzle_id]);
      mount(b);
      clock = Date.now() + skew;
      await openPuzzle(g);
      expect(byId('answer')).not.toBeNull();
      expect(closedCount()).toBe(0);
      expect(document.querySelector('main p.puzzle-when')?.textContent).toMatch(/^Open until /);
      const answer = puzzleByKey('p01')!.solve(byId<HTMLTextAreaElement>('puzzle-input').value)[0];
      byId<HTMLInputElement>('answer').value = answer;
      byId<HTMLFormElement>('answer').form!.requestSubmit();
      await until(() => byId('answer-result').textContent === TEXT.stage2Open, 'judged');
    });
  }

  it('device 15 minutes fast with stage 1 solved: the stage-2 box; with both solved: the done view, not the closed one', async () => {
    const one = await holding([1]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() + interval '10 minutes' where id = $1`, [one.g.season_puzzle_id]);
    mount(one.b);
    clock = Date.now() + 15 * MIN;
    await openPuzzle(one.g);
    expect(document.querySelector('label[for="answer"]')?.textContent).toBe('Your answer for stage 2');
    const both = await holding([1, 2]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() + interval '10 minutes' where id = $1`, [both.g.season_puzzle_id]);
    mount(both.b);
    clock = Date.now() + 15 * MIN;
    await openPuzzle(both.g);
    expect(text()).toContain(TEXT.bothDone);
    expect(closedCount()).toBe(0);
  });

  for (const solved of [[], [1], [1, 2]]) {
    it(`device 15 minutes slow, the database closed 5 minutes ago, stages solved [${solved.join(', ')}]: the closed view on opening, and no answer box`, async () => {
      const { b, g } = await holding(solved);
      await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() - interval '5 minutes' where id = $1`, [g.season_puzzle_id]);
      mount(b);
      clock = Date.now() - 15 * MIN;
      await openPuzzle(g);
      expect(closedCount()).toBe(1);
      expect(byId('answer')).toBeNull();
      expect(document.querySelector('main p.puzzle-when')?.textContent).toMatch(/^Closed /);
      expect(text()).toContain(solved.length === 0 ? TEXT.notSolved : 'Stage 1 solved on ');
      // The question asked on loading wrote nothing.
      expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.attempts where season_puzzle_id = $1`, [g.season_puzzle_id]))[0].n)).toBe(0);
    });
  }

  it('the question asked on loading counts toward no wait: five loads, then a wrong answer is judged', async () => {
    const { b, g } = await holding();
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() + interval '1 day' where id = $1`, [g.season_puzzle_id]);
    for (let i = 0; i < 6; i++) expect(await apiOf(b).recordAnswer(g.season_puzzle_id, 2, '')).toEqual({ ok: false, code: 'stage1_first' });
    expect(await apiOf(b).recordAnswer(g.season_puzzle_id, 1, 'nope')).toEqual({ ok: true, correct: false });
  });

  it('R2.1-4: after an answer the database refuses as closed, "This puzzle has closed." is said once', async () => {
    const { b, g } = await holding();
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() + interval '1 day' where id = $1`, [g.season_puzzle_id]);
    mount(b);
    await openPuzzle(g);
    await su(`update ${S}.season_puzzles set close_at = now() - interval '1 minute' where id = $1`, [g.season_puzzle_id]);
    byId<HTMLInputElement>('answer').value = '1';
    byId<HTMLFormElement>('answer').form!.requestSubmit();
    await until(() => byId('answer') === null, 'the closed view');
    expect(byId('answer-result').textContent).toBe(TEXT.closedPuzzle);
    expect(closedCount()).toBe(1);
    expect(document.querySelector('main p.puzzle-when')?.textContent).toMatch(/^Closed /);
  });
});

describe('review R2.2-1: a zone change whose save fails part way, with a request lost before it reached the database', () => {
  /** Saves Lantern Row and Bakery Queue daily from 2027-03-13 09:00 in Los Angeles, then only changes the zone to Madrid. */
  async function zoneChange(api: (p: Person) => Api, store?: Map<string, string>) {
    const a = await person();
    const g = await groupOf(a);
    mount(a, api, store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    setValue('setup-zone', 'Europe/Madrid');
    save();
    await until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network && !byId<HTMLButtonElement>('setup-save').disabled, 'the failure');
    return { a, g };
  }
  const MADRID = [
    ['p01', '2027-03-13T08:00:00.000Z'],
    ['p02', '2027-03-14T08:00:00.000Z'],
  ];

  for (const [shape, method, nth] of [
    ['A: the second time update lost (the first written)', 'updatePuzzle', 3],
    ["B: the group's update lost (every time written)", 'updateGroup', 1],
  ] as const) {
    it(`${shape}: the first opening stays 09:00 beside Madrid, and the second save puts both puzzles at 09:00 in Madrid`, async () => {
      const { g } = await zoneChange((p) => flaky(p, method, 'before', nth));
      expect(byId<HTMLSelectElement>('setup-zone').value).toBe('Europe/Madrid');
      expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-03-13T09:00');
      save();
      await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved again');
      expect(await times(g.season_id)).toEqual(MADRID);
      expect((await su<{ tz: string }>(`select tz from ${S}.groups where id = $1`, [g.group_id]))[0].tz).toBe('Europe/Madrid');
    });
  }

  it('A, then a reload of the page in the same tab: the form comes back with what was typed, says the save did not finish, and one save finishes it', async () => {
    const store = new Map<string, string>();
    const { a, g } = await zoneChange((p) => flaky(p, 'updatePuzzle', 'before', 3), store);
    mount(a, apiOf, store); // a new page in the same tab
    await openSetup(g.group_id, g.season_id);
    await until(() => byId('setup-status')?.textContent === TEXT.unfinishedSave, 'the unfinished save');
    expect(byId<HTMLSelectElement>('setup-zone').value).toBe('Europe/Madrid');
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-03-13T09:00');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    expect(await times(g.season_id)).toEqual(MADRID);
    expect(store.size).toBe(0);
    // Drawn again later, nothing comes back.
    await openSetup(g.group_id, g.season_id);
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You run this group.'), 'the group page');
    await openSetup(g.group_id, g.season_id);
    expect(text()).not.toContain(TEXT.unfinishedSave);
  });

  it('nearest case: a save that succeeds leaves nothing to bring back; a save refused before any write leaves nothing either', async () => {
    const store = new Map<string, string>();
    const a = await person();
    const g = await groupOf(a);
    mount(a, apiOf, store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'] });
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    expect(store.size).toBe(0);
  });
});

describe('review R2.2-5: a failed save while the connection is still down keeps the form', () => {
  it('every request fails from the first time update on: the form, what was typed and the sentence stay; back online, the page reads again and one more save finishes', async () => {
    const a = await person();
    const g = await groupOf(a);
    let down = false;
    let armed = true;
    const api = (p: Person): Api => {
      const real = apiOf(p);
      return new Proxy(real, {
        get(target, key, recv) {
          const fn = Reflect.get(target, key, recv) as unknown;
          if (typeof fn !== 'function') return fn;
          return async (...args: unknown[]) => {
            if (key === 'updatePuzzle' && armed && byId<HTMLInputElement>('setup-name')?.value === 'Spring term') [down, armed] = [true, false];
            if (down) throw new Error('offline');
            return (fn as (...x: unknown[]) => unknown).apply(target, args);
          };
        },
      });
    };
    mount(a, api);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'with_credit', keys: ['p01', 'p02'] });
    setValue('setup-name', 'Spring term');
    byId<HTMLTextAreaElement>('setup-ai-note').value = 'Say which tool.';
    save();
    await until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network && !byId<HTMLButtonElement>('setup-save').disabled, 'the failure');
    expect(byId<HTMLInputElement>('setup-name').value).toBe('Spring term');
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('Say which tool.');
    expect(byId<HTMLInputElement>('setup-ai-with_credit').checked).toBe(true);
    expect(text()).not.toContain(TEXT.setupFailed);
    down = false;
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.readAgain, 'read again');
    expect(byId<HTMLInputElement>('setup-name').value).toBe('Spring term');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    expect((await su<{ name: string; ai_note: string }>(`select name, ai_note from ${S}.seasons where id = $1`, [g.season_id]))[0]).toEqual({ name: 'Spring term', ai_note: 'Say which tool.' });
    expect((await puzzlesOf(g.season_id)).map((r) => r.puzzle_key)).toEqual(['p01', 'p02']);
  });
});

describe('review R2.2-9: the sentence of a redrawn setup page is announced', () => {
  it('the status region is on the page empty and gets its sentence afterwards', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a, (p) => flaky(p, 'insertPuzzles', 'before'));
    await openSetup(g.group_id, g.season_id);
    const seen: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement) for (const el of [n, ...n.querySelectorAll('#setup-status')]) if (el.id === 'setup-status') seen.push(el.textContent ?? '');
    });
    watch.observe(document.body, { childList: true, subtree: true });
    fillSetup({ policy: 'allowed' });
    save();
    await until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network, 'the sentence');
    watch.disconnect();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((t) => t === '')).toBe(true);
  });
});

describe('reviews R2.2-2 and R2.2-8: the question asked on loading the puzzle page', () => {
  async function holder() {
    const a = await person();
    const b = await person();
    const g = await groupOf(a);
    await topUp(apiOf(a), [g.season_puzzle_id], 3, () => true);
    const join = await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    if (!join.ok) throw new Error('join');
    await apiOf(b).assignInput(g.season_puzzle_id);
    return { b, g, member: join.member_id };
  }

  it('R2.2-2 (residue closed by D-56): stage 1 solved on another device after the page read the solves: no attempt is stored, and the next answer draws stage 2', async () => {
    const { b, g, member } = await holder();
    let first = true;
    const api = (p: Person): Api => {
      const real = apiOf(p);
      return new Proxy(real, {
        get(target, key, recv) {
          const fn = Reflect.get(target, key, recv) as unknown;
          if (typeof fn !== 'function') return fn;
          if (key !== 'solvesOf') return (fn as (...x: unknown[]) => unknown).bind(target);
          return async (...args: unknown[]) => {
            const out = await (fn as (...x: unknown[]) => Promise<unknown>).apply(target, args);
            if (first) {
              first = false;
              await su(`insert into ${S}.solves (season_puzzle_id, member_id, user_id, stage) values ($1, $2, $3, 1)`, [g.season_puzzle_id, member, b.id]);
            }
            return out;
          };
        },
      });
    };
    mount(b, api);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => !!byId('answer'), 'the answer box');
    expect(document.querySelector('label[for="answer"]')?.textContent).toBe('Your answer for stage 1');
    // The question (puzzle_phase) wrote nothing: D-45's one stored attempt is gone.
    expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.attempts where season_puzzle_id = $1`, [g.season_puzzle_id]))[0].n)).toBe(0);
    byId<HTMLInputElement>('answer').value = 'anything';
    byId<HTMLFormElement>('answer').form?.requestSubmit();
    await until(() => document.querySelector('label[for="answer"]')?.textContent === 'Your answer for stage 2', 'stage 2 drawn');
    expect(byId('answer-result').textContent).toBe(messageFor('already_solved'));
    expect(document.activeElement?.id).toBe('stage-heading');
    expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.attempts where season_puzzle_id = $1`, [g.season_puzzle_id]))[0].n)).toBe(0);
  });

  it("R2.2-8: a view the player has left does not write its answer for the newer view of the same puzzle", async () => {
    const { b, g } = await holder();
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() - interval '1 minute' where id = $1`, [g.season_puzzle_id]);
    clock = Date.now() - 3_600_000; // the page's clock: open
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    let asked = 0;
    let answered: () => void = () => undefined;
    const oldAnswered = new Promise<void>((r) => (answered = r));
    const api = (p: Person): Api => {
      const real = apiOf(p);
      return new Proxy(real, {
        get(target, key, recv) {
          const fn = Reflect.get(target, key, recv) as unknown;
          if (typeof fn !== 'function') return fn;
          if (key !== 'puzzlePhase') return (fn as (...x: unknown[]) => unknown).bind(target);
          return async (...args: unknown[]) => {
            asked += 1;
            const mine = asked;
            await gate;
            if (mine === 2) {
              // The newer view's question fails, once the old view's answer has arrived and been handled (one
              // macrotask for its continuations to run).
              await oldAnswered;
              await new Promise((r) => setTimeout(r, 0));
              throw new Error('lost');
            }
            const out = await (fn as (...x: unknown[]) => Promise<unknown>).apply(target, args);
            answered();
            return out;
          };
        },
      });
    };
    mount(b, api);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => asked === 1, 'the first question');
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => !!document.querySelector('main ol.puzzles'), 'the season page');
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => asked === 2, 'the second question');
    release();
    await until(() => !!byId('puzzle-input'), 'the newer view');
    // With no answer of its own, the newer view draws from the page's clock (open), not from the old view's "closed".
    expect(byId('answer')).not.toBeNull();
  });
});

/**
 * An Api whose calls can be lost on purpose: `lose(method, k)` loses the k-th next call of `method` before it reaches the
 * database ('before') or after ('after'); `onCall(method, fn)` runs `fn` once, just before the next call of `method`
 * (something typed while a save or a reload runs). The same Api serves every call, as the app asks for it once.
 */
function rigged(p: Person) {
  const real = apiOf(p);
  const calls = new Map<PropertyKey, number>();
  const losses: { method: PropertyKey; nth: number; mode: 'before' | 'after' }[] = [];
  const hooks: { method: PropertyKey; fn: () => void }[] = [];
  const api = new Proxy(real, {
    get(target, key, recv) {
      const fn = Reflect.get(target, key, recv) as unknown;
      if (typeof fn !== 'function') return fn;
      return async (...args: unknown[]) => {
        const n = (calls.get(key) ?? 0) + 1;
        calls.set(key, n);
        const hook = hooks.findIndex((x) => x.method === key);
        if (hook >= 0) hooks.splice(hook, 1)[0].fn();
        const loss = losses.find((x) => x.method === key && x.nth === n);
        if (!loss) return (fn as (...x: unknown[]) => unknown).apply(target, args);
        if (loss.mode === 'after') await (fn as (...x: unknown[]) => Promise<unknown>).apply(target, args);
        throw new Error('the answer was lost');
      };
    },
  });
  return {
    api: () => api,
    lose: (method: keyof Api, k = 1, mode: 'before' | 'after' = 'before') => void losses.push({ method, nth: (calls.get(method) ?? 0) + k, mode }),
    onCall: (method: keyof Api, fn: () => void) => void hooks.push({ method, fn }),
  };
}

const LA = 'America/Los_Angeles';
const slotsOf = (firstOpen: string, cadence: 'daily' | 'weekly', windowHours: number) => {
  const r = buildSchedule({ tz: LA, firstOpen, cadence, count: 2, windowHours });
  if (!r.ok) throw new Error(r.error);
  return r.slots;
};
const stored = async (seasonId: string) => (await puzzlesOf(seasonId)).map((r) => ({ open_at: r.open_at.toISOString(), close_at: r.close_at.toISOString() }));
const failed = () => until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network && !!byId('setup-save') && !byId<HTMLButtonElement>('setup-save').disabled, 'the failure');
const saved = (what = 'saved') => until(() => byId('setup-status')?.textContent === TEXT.saved, what);
const seasonCadence = async (seasonId: string) => (await su<{ cadence: string }>(`select cadence from ${S}.seasons where id = $1`, [seasonId]))[0].cadence;

describe('review R2.3-1: a save that changed the first opening, the window or the cadence and failed part way is finished by the next save', () => {
  /**
   * Lantern Row and Bakery Queue saved daily from 2027-03-13 09:00 in Los Angeles (window `window0`); then one change of
   * the schedule, saved with the k-th time update lost before it reached the database.
   */
  async function scheduleChange(change: () => void, lostUpdate: number, opts: { window0?: string; store?: Map<string, string>; more?: (r: ReturnType<typeof rigged>) => void } = {}) {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api, opts.store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'], window: opts.window0 });
    save();
    await saved();
    change();
    r.lose('updatePuzzle', lostUpdate);
    opts.more?.(r);
    save();
    await failed();
    return { a, g, r };
  }

  const SHAPES = [
    // [shape, change, the update lost, the first window, the schedule expected]
    ['F: the first opening to 10:00; the second time update lost', () => setValue('setup-first', '2027-03-13T10:00'), 2, '24', slotsOf('2027-03-13T10:00', 'daily', 24)],
    ['W: the window from 24 to 12 hours; the second time update lost', () => setValue('setup-window', '12'), 2, '24', slotsOf('2027-03-13T09:00', 'daily', 12)],
    ['C: daily to weekly (the window follows to 168); the second time update lost', () => check('setup-cadence-weekly'), 2, '24', slotsOf('2027-03-13T09:00', 'weekly', 168)],
    ['K: daily with a 12-hour window to weekly (the window kept); the first time update lost', () => check('setup-cadence-weekly'), 1, '12', slotsOf('2027-03-13T09:00', 'weekly', 12)],
  ] as const;

  for (const [shape, change, lost, window0, expected] of SHAPES) {
    it(`${shape}: the next save writes every time from buildSchedule`, async () => {
      const { g } = await scheduleChange(change, lost, { window0 });
      save();
      await saved('saved again');
      expect(await stored(g.season_id)).toEqual(expected);
    });
  }

  it('F, by the instants Reviewer measured: 18:00Z and, after the change of the clocks, 17:00Z', async () => {
    const { g } = await scheduleChange(() => setValue('setup-first', '2027-03-13T10:00'), 2);
    save();
    await saved('saved again');
    expect(await times(g.season_id)).toEqual([
      ['p01', '2027-03-13T18:00:00.000Z'],
      ['p02', '2027-03-14T17:00:00.000Z'],
    ]);
  });

  it('C: the season row says weekly after the failure, and the retry still moves Bakery Queue a week on', async () => {
    const { g } = await scheduleChange(() => check('setup-cadence-weekly'), 2);
    expect(await seasonCadence(g.season_id)).toBe('weekly');
    expect(byId<HTMLInputElement>('setup-cadence-weekly').checked).toBe(true);
    save();
    await saved('saved again');
    expect(await stored(g.season_id)).toEqual(slotsOf('2027-03-13T09:00', 'weekly', 168));
  });

  it('FR: F, then a reload of the page in the same tab: the form comes back with the mark, and one save finishes it', async () => {
    const store = new Map<string, string>();
    const { a, g } = await scheduleChange(() => setValue('setup-first', '2027-03-13T10:00'), 2, { store });
    expect(JSON.parse(store.get(pendingKey(g.season_id)) ?? '{"carry":{}}').carry[UNFINISHED]).toBe(true);
    mount(a, apiOf, store); // a new page in the same tab
    await openSetup(g.group_id, g.season_id);
    await until(() => byId('setup-status')?.textContent === TEXT.unfinishedSave, 'the unfinished save');
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-03-13T10:00');
    save();
    await saved();
    expect(await stored(g.season_id)).toEqual(slotsOf('2027-03-13T10:00', 'daily', 24));
    expect(store.size).toBe(0);
    // The mark went with the record: a later save of the policy alone writes no time.
    await su(`update ${S}.season_puzzles set open_at = '2027-03-14T19:00Z' where season_id = $1 and position = 2`, [g.season_id]);
    check('setup-ai-not_allowed');
    save();
    await saved('the policy saved');
    expect((await stored(g.season_id))[1].open_at).toBe('2027-03-14T19:00:00.000Z');
  });

  it('F, and the page cannot be read again after the failure: the save after reads first, keeps the mark, and finishes it', async () => {
    const { g } = await scheduleChange(() => setValue('setup-first', '2027-03-13T10:00'), 2, { more: (r) => r.lose('group') });
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-03-13T10:00');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.readAgain, 'read again');
    save();
    await saved();
    expect(await stored(g.season_id)).toEqual(slotsOf('2027-03-13T10:00', 'daily', 24));
  });

  it('F, then "Make more inputs" before the next save: the row action keeps the mark, and the save finishes the schedule', async () => {
    const { g } = await scheduleChange(() => setValue('setup-first', '2027-03-13T10:00'), 2);
    setValue('setup-max-players', '105');
    buttonNamed('Make more inputs')!.click();
    await until(() => byId('inputs-ready')?.textContent === 'Inputs ready: 105 for each puzzle', 'more inputs');
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-03-13T10:00');
    save();
    await saved();
    expect(await stored(g.season_id)).toEqual(slotsOf('2027-03-13T10:00', 'daily', 24));
  });

  it('F, then puzzle 1 edited by hand with "Save times": the first opening shown stays 10:00, and the finishing save writes the schedule shown (D-50)', async () => {
    const { g } = await scheduleChange(() => setValue('setup-first', '2027-03-13T10:00'), 2);
    setValue('times-open-1', '2027-03-13T11:00');
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.timesSaved}`, 'times saved');
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-03-13T10:00');
    save();
    await saved();
    expect(await stored(g.season_id)).toEqual(slotsOf('2027-03-13T10:00', 'daily', 24));
  });

  it('the case the old code got right: a save of the policy and retention alone that fails part way sets no mark, and its retry keeps a hand-edited time (D-30)', async () => {
    const store = new Map<string, string>();
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api, store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await saved();
    setValue('times-open-2', '2027-03-14T11:00');
    buttonNamed('Save times for Bakery Queue')!.click();
    await until(() => byId('setup-status')?.textContent === `Bakery Queue: ${TEXT.timesSaved}`, 'times saved');
    check('setup-ai-not_allowed');
    setValue('setup-retention', '45');
    r.lose('updateGroup');
    save();
    await failed();
    expect(JSON.parse(store.get(pendingKey(g.season_id)) ?? '{"carry":{}}').carry[UNFINISHED]).toBeUndefined();
    // A reload in the same tab too, then the retry.
    mount(a, apiOf, store);
    await openSetup(g.group_id, g.season_id);
    await until(() => byId('setup-status')?.textContent === TEXT.unfinishedSave, 'the unfinished save');
    save();
    await saved('saved again');
    expect((await stored(g.season_id))[1].open_at).toBe('2027-03-14T18:00:00.000Z');
    expect((await su<{ retention_days: number }>(`select retention_days from ${S}.groups where id = $1`, [g.group_id]))[0].retention_days).toBe(45);
    expect((await su<{ ai_policy: string }>(`select ai_policy from ${S}.seasons where id = $1`, [g.season_id]))[0].ai_policy).toBe('not_allowed');
  });
});

describe('review R2.3-3: what is typed while a save or a reload runs is kept; a row action after a failed reload reads first', () => {
  it('a note typed while the save runs survives the failure redraw, beside what was typed before the press', async () => {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'], note: 'first note' });
    save();
    await saved();
    setValue('setup-retention', '45');
    r.lose('updateGroup');
    r.onCall('updateSeason', () => void (byId<HTMLTextAreaElement>('setup-ai-note').value = 'typed while saving'));
    save();
    await failed();
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('typed while saving');
    expect(byId<HTMLInputElement>('setup-retention').value).toBe('45');
    save();
    await saved('saved again');
    expect((await su<{ ai_note: string }>(`select ai_note from ${S}.seasons where id = $1`, [g.season_id]))[0].ai_note).toBe('typed while saving');
    expect((await su<{ retention_days: number }>(`select retention_days from ${S}.groups where id = $1`, [g.group_id]))[0].retention_days).toBe(45);
  });

  it('a note typed while "Save times" reads the page again is kept, and so is what was typed before the press', async () => {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await saved();
    check('setup-ai-not_allowed');
    setValue('times-open-2', '2027-03-14T11:00');
    r.onCall('group', () => void (byId<HTMLTextAreaElement>('setup-ai-note').value = 'typed during the reload'));
    buttonNamed('Save times for Bakery Queue')!.click();
    await until(() => byId('setup-status')?.textContent === `Bakery Queue: ${TEXT.timesSaved}`, 'times saved');
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('typed during the reload');
    expect(byId<HTMLInputElement>('setup-ai-not_allowed').checked).toBe(true);
  });

  it('after a reload that failed, "Make more inputs" and "Save times" read the database first and act on the next press; so does "Save season"', async () => {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await saved();
    const maxPlayers = async () => (await su<{ max_players: number }>(`select max_players from ${S}.groups where id = $1`, [g.group_id]))[0].max_players;
    // "Save times" is written, and the reload after it fails: the page is out of date.
    setValue('times-open-2', '2027-03-14T11:00');
    r.lose('group');
    buttonNamed('Save times for Bakery Queue')!.click();
    await until(() => byId('times-status-2')?.textContent === `Bakery Queue: ${TEXT.timesSaved}`, 'times saved, not read again');
    setValue('setup-max-players', '110');
    buttonNamed('Make more inputs')!.click();
    await until(() => byId('setup-status')?.textContent === TEXT.readAgainRows, 'read again first');
    expect(await maxPlayers()).toBe(100);
    expect(byId<HTMLInputElement>('setup-max-players').value).toBe('110');
    // "Make more inputs" is done, and the reload after it fails.
    r.lose('group');
    buttonNamed('Make more inputs')!.click();
    await until(() => byId('inputs-status')?.textContent === TEXT.readAgainLater, 'made, not read again');
    expect(await maxPlayers()).toBe(110);
    setValue('times-open-1', '2027-03-13T08:00');
    buttonNamed('Save times for Lantern Row')!.click();
    // The page drawn again: its "Make more inputs" line is empty.
    await until(() => byId('setup-status')?.textContent === TEXT.readAgainRows && byId('inputs-status')?.textContent === '', 'read again first');
    expect((await stored(g.season_id))[0].open_at).toBe('2027-03-13T17:00:00.000Z');
    expect(byId<HTMLInputElement>('times-open-1').value).toBe('2027-03-13T08:00');
    // Read again, the next press acts.
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.timesSaved}`, 'times saved');
    expect((await stored(g.season_id))[0].open_at).toBe('2027-03-13T16:00:00.000Z');
    // A failed reload after "Save times" makes "Save season" read first as well.
    setValue('times-open-1', '2027-03-13T07:00');
    r.lose('group');
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('times-status-1')?.textContent === `Lantern Row: ${TEXT.timesSaved}`, 'times saved, not read again');
    save();
    await until(() => byId('setup-status')?.textContent === TEXT.readAgain, 'the save reads first');
  });

  it('a failed reload of a row action keeps the button usable and says the connection failed', async () => {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'] });
    save();
    await saved();
    r.lose('group');
    buttonNamed('Make more inputs')!.click();
    await until(() => byId('inputs-status')?.textContent === TEXT.readAgainLater, 'out of date');
    r.lose('group');
    buttonNamed('Make more inputs')!.click();
    await until(() => byId('inputs-status')?.textContent === CODE_MESSAGES.network && !buttonNamed('Make more inputs')!.disabled, 'the read failed');
    r.lose('group');
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('times-status-1')?.textContent === CODE_MESSAGES.network && !buttonNamed('Save times for Lantern Row')!.disabled, 'the read failed');
  });
});

describe('review R2.3-5: the record of an unfinished save after a refusal, and after a row action', () => {
  /** A season whose Lantern Row a player already holds an input for (open since 2026), on a page with a store. */
  async function claimed(api?: (p: Person) => Api, a0?: Person) {
    const store = new Map<string, string>();
    const a = a0 ?? (await person());
    const b = await person();
    const g = await groupOf(a);
    mount(a, api ?? apiOf, store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'], first: '2026-01-05T09:00' });
    save();
    await saved();
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    await su(`update ${S}.season_puzzles set close_at = now() + interval '1 day' where id = $1`, [g.season_puzzle_id]);
    expect((await apiOf(b).assignInput(g.season_puzzle_id)).ok).toBe(true);
    await openSetup(g.group_id, g.season_id);
    return { store, g };
  }

  it('a save refused before any write (a claimed puzzle dropped) leaves no record', async () => {
    const { store } = await claimed();
    check('setup-puzzle-p01', false);
    save();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.claimedNoRemove}`, 'the refusal of a removal');
    expect(store.size).toBe(0);
  });

  it('after an unfinished schedule save, a refused save keeps the record and its mark, so a reload still finishes the schedule', async () => {
    const a = await person();
    const r = rigged(a);
    const { store, g } = await claimed(r.api, a);
    setValue('setup-first', '2026-01-05T10:00');
    r.lose('updatePuzzle', 2);
    save();
    await failed();
    check('setup-puzzle-p01', false);
    save();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.claimedNoRemove}`, 'the refusal of a removal');
    expect(JSON.parse(store.get(pendingKey(g.season_id)) ?? '{"carry":{}}').carry[UNFINISHED]).toBe(true);
    check('setup-puzzle-p01');
    save();
    await saved();
    expect(store.size).toBe(0);
    expect((await stored(g.season_id))[1].open_at).toBe(slotsOf('2026-01-05T10:00', 'daily', 24)[1].open_at);
  });

  it('a "Save times" redraw after a failed save keeps the form as it is now, not the record of the failed save', async () => {
    const store = new Map<string, string>();
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api, store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'], note: 'first note' });
    save();
    await saved();
    setValue('setup-retention', '45');
    r.lose('updateGroup');
    save();
    await failed();
    expect(store.size).toBe(1);
    byId<HTMLTextAreaElement>('setup-ai-note').value = 'later';
    setValue('setup-retention', '50');
    buttonNamed('Save times for Bakery Queue')!.click();
    await until(() => byId('setup-status')?.textContent === `Bakery Queue: ${TEXT.timesSaved}`, 'times saved');
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('later');
    expect(byId<HTMLInputElement>('setup-retention').value).toBe('50');
  });
});

describe('milestone 3: the setup findings carried from milestone 2', () => {
  /** Lantern Row and Bakery Queue saved daily from 2027-03-13 09:00 in Los Angeles, with the page's own Api. */
  async function savedSeason(store?: Map<string, string>) {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api, store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await saved();
    return { a, g, r };
  }
  /** The setup page drawn anew: the group page first, then the setup (a hash change is heard a macrotask later). */
  async function reopenSetup(groupId: string, seasonId: string) {
    location.hash = `#/g/${groupId}`;
    await until(() => !!byId('seasons-heading'), 'the group page');
    await openSetup(groupId, seasonId);
  }
  /** Bakery Queue's opening edited by hand to `local` (Los Angeles) through its own "Save times". */
  async function handEdit(local: string) {
    setValue('times-open-2', local);
    buttonNamed('Save times for Bakery Queue')!.click();
    await until(() => byId('setup-status')?.textContent === `Bakery Queue: ${TEXT.timesSaved}`, 'times saved');
  }

  it('R2.F1-1 (P1 as a refusal before any write): a schedule save that fails before its first write sets no mark; the policy save after keeps a hand-edited time', async () => {
    const { g, r } = await savedSeason();
    await handEdit('2027-03-14T11:00');
    setValue('setup-first', '2027-03-13T10:00');
    r.lose('poolStatus'); // the claimed check, before any write
    check('setup-puzzle-p03'); // a puzzle replaced, so the claimed check runs
    check('setup-puzzle-p02', false);
    save();
    await failed();
    // Typed back as stored, and only the policy changed.
    setValue('setup-first', '2027-03-13T09:00');
    check('setup-puzzle-p02');
    check('setup-puzzle-p03', false);
    check('setup-ai-not_allowed');
    save();
    await saved('the policy saved');
    expect((await stored(g.season_id))[1].open_at).toBe('2027-03-14T18:00:00.000Z');
  });

  it('R2.F1-1 (P2): every write done and the read before the inputs lost: no mark, and a time saved by hand next survives "Save season"', async () => {
    const { g, r } = await savedSeason();
    setValue('setup-first', '2027-03-13T10:00');
    r.lose('puzzles'); // the read before the inputs, after the last write
    save();
    await until(() => byId('setup-status')?.textContent === CODE_MESSAGES.network, 'the failure');
    await until(() => !!byId('setup-save') && !byId<HTMLButtonElement>('setup-save').disabled, 'the page again');
    await handEdit('2027-03-14T12:00');
    check('setup-ai-not_allowed');
    save();
    await saved('saved again');
    expect((await stored(g.season_id))[1].open_at).toBe('2027-03-14T19:00:00.000Z');
  });

  it('R2.F1-1, the case to keep: F (a write lost part way) still finishes on the next save', async () => {
    const { g, r } = await savedSeason();
    setValue('setup-first', '2027-03-13T10:00');
    r.lose('updatePuzzle', 2);
    save();
    await failed();
    save();
    await saved('saved again');
    expect(await stored(g.season_id)).toEqual(slotsOf('2027-03-13T10:00', 'daily', 24));
  });

  it('R2.F1-2: what is typed while a successful save runs is kept; the fields that were saved show the stored values', async () => {
    const { g, r } = await savedSeason();
    setValue('setup-ai-note', 'first note');
    r.onCall('puzzles', () => setValue('setup-ai-note', 'typed meanwhile'));
    save();
    await saved();
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('typed meanwhile');
    expect((await su<{ ai_note: string }>(`select ai_note from ${S}.seasons where id = $1`, [g.season_id]))[0].ai_note).toBe('first note');
    // The nearest case: a save with nothing typed meanwhile shows what was saved.
    setValue('setup-ai-note', 'second note');
    save();
    await saved('saved again');
    expect(byId<HTMLTextAreaElement>('setup-ai-note').value).toBe('second note');
  });

  it('R2.F1-3: "Save times" keeps an untouched close time in the repeated autumn hour; an edited one is written', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'], first: '2027-11-06T02:30' });
    save();
    await saved();
    expect((await stored(g.season_id))[0].close_at).toBe('2027-11-07T09:30:00.000Z');
    setValue('times-open-1', '2027-11-06T03:30');
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.timesSaved}`, 'times saved');
    expect(await stored(g.season_id)).toEqual([{ open_at: '2027-11-06T10:30:00.000Z', close_at: '2027-11-07T09:30:00.000Z' }]);
    // The nearest case: an edited close in that hour is read as the earlier instant, as before.
    setValue('times-close-1', '2027-11-07T01:45');
    byId('setup-status').textContent = '';
    buttonNamed('Save times for Lantern Row')!.click();
    await until(() => byId('setup-status')?.textContent === `Lantern Row: ${TEXT.timesSaved}`, 'times saved again');
    expect((await stored(g.season_id))[0].close_at).toBe('2027-11-07T08:45:00.000Z');
  });

  it('R2.3-4 (b): a stored zone this browser does not know keeps working for a save that changes no time; a schedule change is still refused', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'] });
    save();
    await saved();
    await su(`update ${S}.groups set tz = 'Mars/Olympus' where id = $1`, [g.group_id]);
    await reopenSetup(g.group_id, g.season_id);
    expect(byId<HTMLSelectElement>('setup-zone').value).toBe('Mars/Olympus');
    check('setup-ai-not_allowed');
    save();
    await saved('the policy saved');
    expect((await su<{ ai_policy: string; tz: string }>(`select s.ai_policy, g.tz from ${S}.seasons s join ${S}.groups g on g.id = s.group_id where s.id = $1`, [g.season_id]))[0]).toEqual({ ai_policy: 'not_allowed', tz: 'Mars/Olympus' });
    setValue('setup-first', '2027-03-14T09:00');
    save();
    await until(() => byId('setup-status')?.textContent === messageFor('bad_zone'), 'the zone refusal');
  });

  it('TR-tps-10: dropping a puzzle ahead of an open one keeps the open one\'s times; the nearest case, a puzzle not yet open, moves', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02', 'p03'] });
    save();
    await saved();
    // Bakery Queue (position 2) is open now; Seed Trays (position 3) is not open yet.
    const [, p2, p3] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '1 day' where id = $1`, [p2.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g.group_id, g.season_id);
    check('setup-puzzle-p01', false);
    save();
    await saved('saved again');
    const after = await puzzlesOf(g.season_id);
    const bq = after.find((x) => x.id === p2.id)!;
    expect([bq.position, bq.open_at.toISOString(), bq.close_at.toISOString()]).toEqual([1, before[1].open_at.toISOString(), before[1].close_at.toISOString()]);
    const st = after.find((x) => x.id === p3.id)!;
    expect(st.position).toBe(2);
    expect(st.open_at.toISOString()).not.toBe(before[2].open_at.toISOString());
  });

  it('R3.1-5: unticking a closed puzzle ahead of an open one never opens the next one at once: it keeps its turn after the open one', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02', 'p03'] });
    save();
    await saved();
    // The reviewer's probe: Lantern Row closed an hour ago (nobody holds its input), Bakery Queue open until +23 h,
    // Seed Trays opening in 23 hours.
    const [p1, p2, p3] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '25 hours', close_at = now() - interval '1 hour' where id = $1`, [p1.id]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p2.id]);
    await su(`update ${S}.season_puzzles set open_at = now() + interval '23 hours', close_at = now() + interval '47 hours' where id = $1`, [p3.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g.group_id, g.season_id);
    check('setup-puzzle-p01', false);
    save();
    await saved('saved again');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((x) => x.puzzle_key)).toEqual(['p02', 'p03']);
    const bq = after[0];
    expect([bq.position, bq.open_at.toISOString(), bq.close_at.toISOString()]).toEqual([1, before[1].open_at.toISOString(), before[1].close_at.toISOString()]);
    const st = after[1];
    expect(st.position).toBe(2);
    // Its own turn: the schedule's next slot from the form's first opening (review R4.1-6), not open now, not beside
    // Bakery Queue, and within a minute of where it was on a day the clocks do not change.
    const turn = nextSlotOf(before[0].open_at);
    expect([st.open_at.toISOString(), st.close_at.toISOString()]).toEqual([turn.open_at, turn.close_at]);
    expect(st.open_at.getTime()).toBeGreaterThan(Date.now());
  });

  it('R3.1-5, another form: a puzzle ticked into a season under way opens after the open one, never at a time that has passed', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p03'] });
    save();
    await saved();
    // Lantern Row opened two days ago and closed; Seed Trays (now position 2) has been open an hour.
    const [p1, p3] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '49 hours', close_at = now() - interval '25 hours' where id = $1`, [p1.id]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p3.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g.group_id, g.season_id);
    // Bakery Queue is moved between them in the list, but the slots before now are gone; from milestone 4 the puzzles
    // that have opened keep their place at the start, so position order is opening order (review R3.3-1).
    check('setup-puzzle-p02');
    byId<HTMLButtonElement>('order-up-p02').click();
    expect(picked()).toEqual(['p01', 'p02', 'p03']);
    save();
    await until(() => byId('setup-status')?.textContent === `${TEXT.saved} ${TEXT.openedFirst}`, 'saved again, with the sentence');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((x) => x.puzzle_key)).toEqual(['p01', 'p03', 'p02']);
    expect(after[0].open_at.toISOString()).toBe(before[0].open_at.toISOString());
    expect(after[1].open_at.toISOString()).toBe(before[1].open_at.toISOString());
    expect(after[2].open_at.getTime()).toBeGreaterThan(Date.now());
    expect(after[2].open_at.getTime()).toBeGreaterThan(after[1].open_at.getTime());
  });

  it('R3.2-2: a season begun 40 days ago takes another puzzle, after now; the opened puzzle keeps its times', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'] });
    save();
    await saved();
    // Every daily slot of the first 30 has passed (round 2 refused this save).
    const [p1] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '40 days', close_at = now() - interval '39 days' where id = $1`, [p1.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g.group_id, g.season_id);
    check('setup-puzzle-p02');
    check('setup-puzzle-p03');
    save();
    await saved('saved again');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((x) => x.puzzle_key)).toEqual(['p01', 'p02', 'p03']);
    expect(after[0].open_at.toISOString()).toBe(before[0].open_at.toISOString());
    // The next two days at the first opening's wall time: after now, one day apart, the first within a day.
    const [o2, o3] = [after[1].open_at.getTime(), after[2].open_at.getTime()];
    expect(o2).toBeGreaterThan(Date.now());
    expect(o2 - Date.now()).toBeLessThanOrEqual(25 * 3_600_000);
    expect(Math.abs(o3 - o2 - 24 * 3_600_000)).toBeLessThanOrEqual(3_600_000);
  });

  it('R3.2-1: a save of the picks that loses a write is finished the same way: the open puzzle stays open, the next keeps its turn', async () => {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02', 'p03'] });
    save();
    await saved();
    const [p1, p2, p3] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '25 hours', close_at = now() - interval '1 hour' where id = $1`, [p1.id]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p2.id]);
    await su(`update ${S}.season_puzzles set open_at = now() + interval '23 hours', close_at = now() + interval '47 hours' where id = $1`, [p3.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g.group_id, g.season_id);
    check('setup-puzzle-p01', false);
    // The first position move is lost on its way: the reviewer's probe.
    r.lose('updatePuzzle');
    save();
    await failed();
    save();
    await saved('saved again');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((x) => x.puzzle_key)).toEqual(['p02', 'p03']);
    expect([after[0].open_at.toISOString(), after[0].close_at.toISOString()]).toEqual([before[1].open_at.toISOString(), before[1].close_at.toISOString()]);
    expect(after[1].open_at.toISOString()).toBe(nextSlotOf(before[0].open_at).open_at);
    expect(after[1].open_at.getTime()).toBeGreaterThan(Date.now());
  });

  it('R3.2-1, the nearest case kept: a failed save that changed the first opening is still finished by writing every time', async () => {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, r.api);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01', 'p02'] });
    save();
    await saved();
    await reopenSetup(g.group_id, g.season_id);
    setValue('setup-first', '2027-03-20T09:00');
    check('setup-puzzle-p02', false);
    r.lose('updatePuzzle');
    save();
    await failed();
    save();
    await saved('saved again');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((x) => x.puzzle_key)).toEqual(['p01']);
    expect(after[0].open_at.toISOString()).toBe(slotsOf('2027-03-20T09:00', 'daily', 24)[0].open_at);
  });

  it('TR-tps-7: an unfinished save\'s record holds its person; another person\'s record is never read, and the change of person removes it', async () => {
    const store = new Map<string, string>();
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    const { setPerson } = mount(a, r.api, store);
    await openSetup(g.group_id, g.season_id);
    fillSetup({ policy: 'allowed', keys: ['p01'] });
    r.lose('updateSeason');
    save();
    await failed();
    expect(JSON.parse(store.get(pendingKey(g.season_id)) ?? '{}').person).toBe(a.id);
    // A record written for someone else under this key is not read for A.
    store.set(pendingKey(g.season_id), JSON.stringify({ person: 'someone-else', carry: { 'setup-name': 'Not yours' } }));
    await reopenSetup(g.group_id, g.season_id);
    expect(byId<HTMLInputElement>('setup-name').value).not.toBe('Not yours');
    // A signs out: every record that is not the next person's goes.
    setPerson(null);
    expect([...store.keys()].filter((k) => k.startsWith(pendingKey('')))).toEqual([]);
  });

  it('R1.2-2 (b): inputs made after a reset that ran during an earlier preparePool are numbered past every stored row', async () => {
    const a = await person();
    const g = await groupOf(a);
    const api = apiOf(a);
    // Rows 50 to 99 only, as a reset between two batches leaves them.
    await su(
      `insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1, hash2) select $1, $2, i, i + 1, $3, $4, $4 from generate_series(50, 99) i`,
      [g.season_puzzle_id, a.id, 'a'.repeat(32), 'b'.repeat(64)],
    );
    expect(await api.poolStatus(g.season_puzzle_id)).toEqual({ ok: true, total: 50, claimed: 0, next_idx: 100 });
    const r = await topUp(api, [g.season_puzzle_id], 100, () => true);
    expect(r).toEqual({ failed: false, stopped: false });
    expect(await api.poolStatus(g.season_puzzle_id)).toEqual({ ok: true, total: 100, claimed: 0, next_idx: 150 });
  });

  it('R3.1-7: a top-up near index 500 with few rows stored adds every input asked for, counted on the rows, not the index', async () => {
    const a = await person();
    const g = await groupOf(a);
    const api = apiOf(a);
    // Ten rows, at 480 to 489: the old cap (500 - next_idx = 10) would have added 10 of the 90 asked and said it worked.
    await su(
      `insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1, hash2) select $1, $2, i, i + 1, $3, $4, $4 from generate_series(480, 489) i`,
      [g.season_puzzle_id, a.id, 'a'.repeat(32), 'b'.repeat(64)],
    );
    expect(await api.poolStatus(g.season_puzzle_id)).toEqual({ ok: true, total: 10, claimed: 0, next_idx: 490 });
    expect(await topUp(api, [g.season_puzzle_id], 100, () => true)).toEqual({ failed: false, stopped: false });
    expect(await api.poolStatus(g.season_puzzle_id)).toEqual({ ok: true, total: 100, claimed: 0, next_idx: 580 });
  });

  it('R3.1-7, the short batch: when fewer rows go in than asked, topUp says it failed so the page offers "Try again"', async () => {
    const a = await person();
    const g = await groupOf(a);
    const api = apiOf(a);
    // The table's own index bound (0 to 9999) leaves room for 5 rows only.
    await su(
      `insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1, hash2) values ($1, $2, 9994, 1, $3, $4, $4)`,
      [g.season_puzzle_id, a.id, 'a'.repeat(32), 'b'.repeat(64)],
    );
    expect(await topUp(api, [g.season_puzzle_id], 100, () => true)).toEqual({ failed: true, stopped: false });
    expect(await api.poolStatus(g.season_puzzle_id)).toEqual({ ok: true, total: 6, claimed: 0, next_idx: 10000 });
    // The nearest case: a full top-up from an empty pool is not a failure.
    const g2 = await groupOf(a, 'Fresh');
    expect(await topUp(api, [g2.season_puzzle_id], 100, () => true)).toEqual({ failed: false, stopped: false });
  });
});
