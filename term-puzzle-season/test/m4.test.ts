// @vitest-environment jsdom
/**
 * Milestone 4 under jsdom, with the real Data API calls (src/lib/api.ts on supabase-js) answered by test/pglite-rest.ts
 * over migrations 0001 and 0002: the library picker with "Try it" (AC-43), the order controls and the refusal of a
 * puzzle picked twice (AC-44), and the findings carried from milestone 3: the puzzles that have opened keep their place
 * at the start (review R3.3-1) and a schedule field typed while a save of only the picks is on its way (review R3.3-2).
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { answerHash } from '../src/core/answers';
import { CODE_MESSAGES, messageFor, pickedSentence, TEXT, unpickedSentence } from '../src/core/messages';
import { forwardSlots, openedFirst } from '../src/core/plan';
import { buildSchedule, localText } from '../src/core/schedule';
import { LIBRARY, puzzleByKey } from '../src/engine';
import { SupabaseApi, type Api } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { mountApp, type AppDeps, type Person } from '../src/ui/app';
import { orderKeys, pendingKey, PICKS_FIELDS, PICKS_ONLY, UNFINISHED } from '../src/ui/setup';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';
import { pinClock } from './clock-shift';

// Review R5.1-4: this file's dates are written as of December 2026 (a schedule around the change of the clocks in
// March 2027, a puzzle that has not opened, one closed in December), so its clock, and the stand-in database's, is
// pinned there; the dates stay as written whenever it runs. The other files run with TPS_CLOCK_AT moved freely.
pinClock('2026-12-17T12:00:00Z');

// A save prepares up to 300 inputs in the page; the steps wait for conditions, never for time (D-31).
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

let next = 0xd000;
/** Every request the page sends through the Data API, counted (AC-43: "Try it" reads and writes nothing stored). */
let requests = 0;
const apiOf = (p: Person): Api => {
  const inner = rest.fetch();
  return new SupabaseApi(
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-m4-${p.id}` },
      global: {
        fetch: (...args: Parameters<typeof fetch>) => {
          requests += 1;
          return inner(...args);
        },
        headers: { Authorization: `Bearer ${tokenFor(p.id)}` },
      },
    }),
  );
};

async function until(check: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 40_000; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const click = (id: string) => byId<HTMLButtonElement>(id).click();
const picked = () => orderKeys(byId<HTMLInputElement>('setup-puzzle-order').value);
const listed = () => [...document.querySelectorAll('#setup-order li')].map((li) => (li as HTMLElement).dataset.key);
const setValue = (id: string, value: string) => {
  const el = byId<HTMLInputElement>(id);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const tick = (id: string) => {
  const el = byId<HTMLInputElement>(id);
  el.checked = true;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

let destroyers: (() => void)[] = [];
afterEach(() => {
  for (const d of destroyers) d();
  destroyers = [];
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

function mount(first: Person, opts: { apiFor?: (p: Person) => Api; random?: (a: Uint32Array) => Uint32Array; store?: Map<string, string> } = {}) {
  for (const d of destroyers) d();
  destroyers = [];
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const store = opts.store;
  const deps: AppDeps = {
    onPerson: (c) => c(first),
    apiFor: opts.apiFor ?? apiOf,
    mountSignIn: null,
    zones: () => ['America/Los_Angeles', 'Europe/Madrid', 'UTC'],
    defaultZone: () => 'America/Los_Angeles',
    random: opts.random,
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
}

async function person(): Promise<Person> {
  const p: Person = { id: uid(next++), email: `m4-${next}@example.com` };
  await rest.addUser(p.id, p.email ?? undefined);
  return p;
}
async function groupOf(a: Person) {
  const r = await apiOf(a).createGroup('Puzzle club', 'America/Los_Angeles', true);
  if (!r.ok) throw new Error(r.code);
  return r;
}
async function openSetup(g: { group_id: string; season_id: string }) {
  location.hash = `#/g/${g.group_id}/season/${g.season_id}/setup`;
  await until(() => !!byId('setup-save'), 'the setup page');
}
async function reopenSetup(g: { group_id: string; season_id: string }) {
  location.hash = `#/g/${g.group_id}`;
  await until(() => !!byId('seasons-heading'), 'the group page');
  await openSetup(g);
}
/** Puts the order to `keys` through the page's own buttons: "Remove" for the ones not wanted, then "Add" in order. */
function pick(keys: string[]) {
  for (const k of picked()) if (!keys.includes(k)) click(`order-remove-${k}`);
  for (const k of keys) if (!picked().includes(k)) click(`pick-add-${k}`);
}
function fill(keys: string[], first = '2027-03-13T09:00') {
  setValue('setup-name', 'Winter term');
  tick('setup-cadence-daily');
  setValue('setup-zone', 'America/Los_Angeles');
  setValue('setup-first', first);
  setValue('setup-window', '24');
  pick(keys);
  tick('setup-ai-allowed');
}
const save = () => byId<HTMLFormElement>('setup-form').requestSubmit();
const status = () => byId('setup-status')?.textContent ?? '';
const saved = (what = 'saved') => until(() => status() === TEXT.saved, what);
const failed = () => until(() => status() === CODE_MESSAGES.network && !!byId('setup-save') && !byId<HTMLButtonElement>('setup-save').disabled, 'the failure');
const puzzlesOf = (seasonId: string) =>
  su<{ id: string; position: number; puzzle_key: string; open_at: Date; close_at: Date }>(
    `select id, position, puzzle_key, open_at, close_at from ${S}.season_puzzles where season_id = $1 order by position`,
    [seasonId],
  );
const slotsOf = (firstOpen: string, count: number) => {
  const r = buildSchedule({ tz: 'America/Los_Angeles', firstOpen, cadence: 'daily', count, windowHours: 24 });
  if (!r.ok) throw new Error(r.error);
  return r.slots;
};

/** An Api whose named call is lost once (before it reaches the database), with a hook run when a call is made. */
function rigged(p: Person) {
  const real = apiOf(p);
  const calls = new Map<PropertyKey, number>();
  const losses: { method: PropertyKey; nth: number }[] = [];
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
        if (losses.some((x) => x.method === key && x.nth === n)) throw new Error('the answer was lost');
        return (fn as (...x: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return {
    api: () => api,
    lose: (method: keyof Api) => void losses.push({ method, nth: (calls.get(method) ?? 0) + 1 }),
    onCall: (method: keyof Api, fn: () => void) => void hooks.push({ method, fn }),
  };
}

describe('AC-43: the library picker on the season setup page', () => {
  it('lists the library by level, each puzzle with its title, its level in words, its blurb and its concepts', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    const box = byId('setup-library');
    // The level headings in order, each followed by its own puzzles only.
    const headings = [...box.querySelectorAll('h5')].map((x) => x.textContent);
    expect(headings).toEqual(['Level 1', 'Level 2', 'Level 3']);
    const lists = [...box.querySelectorAll('ul.library-list')];
    expect(lists.map((l) => [...l.querySelectorAll('li.library-item')].map((li) => (li as HTMLElement).dataset.key))).toEqual([
      ['p01', 'p02'],
      ['p03', 'p04'],
      ['p05', 'p06'],
    ]);
    for (const p of LIBRARY) {
      const item = box.querySelector(`li[data-key="${p.id}"]`) as HTMLElement;
      expect(item.querySelector('h6')?.textContent).toBe(p.title);
      expect(item.querySelector('p.level')?.textContent).toBe(`Level ${p.level}`);
      expect(item.textContent).toContain(p.blurb);
      expect(item.textContent).toContain(`Practises: ${p.concepts.join(', ')}.`);
      expect(byId(`pick-try-${p.id}`).textContent).toBe('Try it');
      expect(byId(`pick-try-${p.id}`).getAttribute('aria-label')).toBe(`Try it: ${p.title}`);
      expect(byId(`pick-add-${p.id}`).getAttribute('type')).toBe('button');
    }
  });

  it('"Try it" shows the input of a seed drawn in the page, both statements, and the answers only on "Show the answers"; 100 presses give 95 or more seeds and send no request', async () => {
    const a = await person();
    const g = await groupOf(a);
    const words: number[] = [];
    mount(a, {
      random: (x) => {
        const r = crypto.getRandomValues(x);
        words.push(...r);
        return r;
      },
    });
    await openSetup(g);
    const before = requests;
    const seeds: number[] = [];
    for (const p of LIBRARY) {
      words.length = 0;
      click(`pick-try-${p.id}`);
      const seed = words[0] & 0x7fffffff;
      seeds.push(seed);
      const g1 = p.generate(seed);
      expect(byId(`try-${p.id}`).hidden).toBe(false);
      expect(byId<HTMLTextAreaElement>(`try-${p.id}-input`).value).toBe(g1.input);
      expect(byId<HTMLTextAreaElement>(`try-${p.id}-input`).readOnly).toBe(true);
      const box = byId(`try-${p.id}`);
      for (const st of p.stages) expect(box.textContent).toContain(st.statement.split('\n\n')[0]);
      // The answers are there but hidden until asked for, and are this example's own.
      const answers = byId(`try-${p.id}-answers`);
      expect(answers.hidden).toBe(true);
      expect(byId(`try-${p.id}-reveal`).getAttribute('aria-expanded')).toBe('false');
      click(`try-${p.id}-reveal`);
      expect(answers.hidden).toBe(false);
      expect(answers.textContent).toBe(`Stage 1: ${g1.answers[0]}Stage 2: ${g1.answers[1]}`);
      expect(byId(`try-${p.id}-reveal`).textContent).toBe(TEXT.hideAnswers);
      click(`try-${p.id}-reveal`);
      expect(answers.hidden).toBe(true);
      expect(byId(`try-${p.id}-reveal`).textContent).toBe(TEXT.showAnswers);
    }
    // A new press draws a new example and hides the answers again.
    click('try-p01-reveal');
    words.length = 0;
    click('pick-try-p01');
    expect(byId('try-p01-answers').hidden).toBe(true);
    expect(byId<HTMLTextAreaElement>('try-p01-input').value).toBe(puzzleByKey('p01')!.generate(words[0] & 0x7fffffff).input);
    // 100 presses: at least 95 distinct seeds.
    const hundred = new Set<number>();
    for (let i = 0; i < 100; i++) {
      words.length = 0;
      click('pick-try-p05');
      hundred.add(words[0] & 0x7fffffff);
    }
    expect(hundred.size).toBeGreaterThanOrEqual(95);
    // Nothing stored was read or written by any of it, and nothing was picked.
    await new Promise((r) => setTimeout(r, 0));
    expect(requests).toBe(before);
    expect(picked()).toEqual(['p01']);
    expect((await puzzlesOf(g.season_id)).map((r) => r.puzzle_key)).toEqual(['p01']);
  });

  it('"Try it" without a random function given uses crypto.getRandomValues', async () => {
    const a = await person();
    const g = await groupOf(a);
    const spy = vi.spyOn(crypto, 'getRandomValues');
    try {
      mount(a);
      await openSetup(g);
      spy.mockClear();
      click('pick-try-p06');
      expect(spy).toHaveBeenCalled();
      const seed = (spy.mock.results[0].value as Uint32Array)[0] & 0x7fffffff;
      expect(byId<HTMLTextAreaElement>('try-p06-input').value).toBe(puzzleByKey('p06')!.generate(seed).input);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('AC-44: the order of the puzzles picked', () => {
  it('three puzzles picked at levels 3, 1 and 2 are put in order with "Move up" and "Move down" and saved at positions 1, 2 and 3', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    fill([]);
    expect(listed()).toEqual([]);
    expect(byId('setup-no-picks').hidden).toBe(false);
    click('pick-add-p05');
    expect(byId('setup-picks-status').textContent).toBe(pickedSentence('Stepping Stones', 1));
    click('pick-add-p01');
    click('pick-add-p03');
    expect(listed()).toEqual(['p05', 'p01', 'p03']);
    expect(byId('setup-no-picks').hidden).toBe(true);
    // Each row: its title and level, and three buttons named with the puzzle; the ends cannot move further.
    const first = document.querySelector('#setup-order li') as HTMLElement;
    expect(first.querySelector('.order-title')?.textContent).toBe('Stepping Stones (Level 3)');
    expect([...first.querySelectorAll('button')].map((b) => [b.textContent, b.getAttribute('aria-label'), b.getAttribute('type')])).toEqual([
      ['Move up', 'Move up: Stepping Stones', 'button'],
      ['Move down', 'Move down: Stepping Stones', 'button'],
      ['Remove', 'Remove: Stepping Stones', 'button'],
    ]);
    // The ends cannot move further: marked `aria-disabled`, so the button keeps the focus (review R4.1-2).
    expect(byId('order-up-p05').getAttribute('aria-disabled')).toBe('true');
    expect(byId('order-down-p03').getAttribute('aria-disabled')).toBe('true');
    expect(byId('order-down-p05').hasAttribute('aria-disabled')).toBe(false);
    click('order-up-p05');
    expect(listed()).toEqual(['p05', 'p01', 'p03']);
    // Stepping Stones down twice: the focus stays on "Move down", also once it is last.
    byId<HTMLButtonElement>('order-down-p05').focus();
    click('order-down-p05');
    expect(listed()).toEqual(['p01', 'p05', 'p03']);
    expect(document.activeElement?.id).toBe('order-down-p05');
    expect(byId('setup-picks-status').textContent).toBe(pickedSentence('Stepping Stones', 2));
    click('order-down-p05');
    expect(listed()).toEqual(['p01', 'p03', 'p05']);
    expect(document.activeElement?.id).toBe('order-down-p05');
    expect(byId('order-down-p05').getAttribute('aria-disabled')).toBe('true');
    // A second press there (a second Enter) does nothing: the move is not undone (review R4.1-2).
    click('order-down-p05');
    expect(listed()).toEqual(['p01', 'p03', 'p05']);
    expect(document.activeElement?.id).toBe('order-down-p05');
    // Up and down again: the same order.
    click('order-up-p03');
    expect(listed()).toEqual(['p03', 'p01', 'p05']);
    expect(document.activeElement?.id).toBe('order-up-p03');
    click('order-down-p03');
    expect(listed()).toEqual(['p01', 'p03', 'p05']);
    save();
    await saved();
    const rows = await puzzlesOf(g.season_id);
    expect(rows.map((r) => [r.position, r.puzzle_key])).toEqual([
      [1, 'p01'],
      [2, 'p03'],
      [3, 'p05'],
    ]);
    // A season not yet under way: the times follow the order from the first opening.
    expect(rows.map((r) => r.open_at.toISOString())).toEqual(slotsOf('2027-03-13T09:00', 3).map((s) => s.open_at));
    // Drawn again from the database in that order; reordered and saved again, the positions follow.
    expect(listed()).toEqual(['p01', 'p03', 'p05']);
    click('order-up-p05');
    click('order-up-p05');
    save();
    await saved('saved again');
    expect((await puzzlesOf(g.season_id)).map((r) => [r.position, r.puzzle_key])).toEqual([
      [1, 'p05'],
      [2, 'p01'],
      [3, 'p03'],
    ]);
  });

  it('"Remove" takes a puzzle out and moves the focus to the next one\'s title, never to a button; the last one removed leaves the empty sentence', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    pick(['p01', 'p02', 'p04']);
    click('order-remove-p02');
    expect(listed()).toEqual(['p01', 'p04']);
    expect(document.activeElement?.id).toBe('order-title-p04');
    expect(byId('setup-picks-status').textContent).toBe(unpickedSentence('Bakery Queue'));
    click('order-remove-p04');
    expect(document.activeElement?.id).toBe('order-title-p01');
    click('order-remove-p01');
    expect(listed()).toEqual([]);
    expect(document.activeElement?.id).toBe('setup-no-picks');
    expect(byId('setup-no-picks').textContent).toBe(TEXT.noPicks);
  });

  it('review R4.1-2: a repeated key on an order button is held back, a first press is not', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    pick(['p01', 'p02', 'p04']);
    for (const id of ['order-up-p02', 'order-down-p02', 'order-remove-p02']) {
      for (const key of ['Enter', ' ']) {
        const held = new KeyboardEvent('keydown', { key, repeat: true, bubbles: true, cancelable: true });
        byId(id).dispatchEvent(held);
        expect(held.defaultPrevented, `${id} ${key} held`).toBe(true);
        const first = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        byId(id).dispatchEvent(first);
        expect(first.defaultPrevented, `${id} ${key} first`).toBe(false);
      }
      // Another key, repeated, is left alone (Tab moves on).
      const tab = new KeyboardEvent('keydown', { key: 'Tab', repeat: true, bubbles: true, cancelable: true });
      byId(id).dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(false);
    }
    expect(listed()).toEqual(['p01', 'p02', 'p04']);
  });

  it('the same puzzle cannot be picked twice: the page says so, and the database refuses it', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    click('pick-add-p04');
    click('pick-add-p04');
    expect(listed()).toEqual(['p01', 'p04']);
    expect(byId('setup-picks-status').textContent).toBe('That puzzle is already in this season.');
    click('pick-add-p01');
    expect(byId('setup-picks-status').textContent).toBe(CODE_MESSAGES.puzzle_taken);
    // A hand-made order that names a puzzle twice is read once.
    expect(orderKeys('p01,p04,p01,nope,,p04')).toEqual(['p01', 'p04']);
    // The database: a second row of the same puzzle in one season, straight through the Data API.
    const api = apiOf(a);
    const slot = slotsOf('2027-03-13T09:00', 1)[0];
    await expect(api.insertPuzzles([{ season_id: g.season_id, position: 7, kind: 'library', puzzle_key: 'p01', title: 'Lantern Row', stages: 2, ...slot }])).rejects.toMatchObject({ code: 'puzzle_taken' });
    expect(messageFor('puzzle_taken')).toBe('That puzzle is already in this season.');
  });

  it('a page that did not see another tab add the same puzzle says "That puzzle is already in this season." when it saves', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    fill(['p01', 'p04']);
    // Another tab of the organiser's put Postcard Swaps in the season, at position 5, after this page was drawn.
    const slot = slotsOf('2027-03-20T09:00', 1)[0];
    await su(`insert into ${S}.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, stages, open_at, close_at) values ($1, $2, 5, 'library', 'p04', 'Postcard Swaps', 2, $3, $4)`, [
      g.season_id,
      a.id,
      slot.open_at,
      slot.close_at,
    ]);
    save();
    await until(() => status() === CODE_MESSAGES.puzzle_taken, 'the refusal');
    expect((await puzzlesOf(g.season_id)).filter((r) => r.puzzle_key === 'p04')).toHaveLength(1);
  });
});

describe('AC-40 through the page and the database: the new puzzles are prepared, handed out and judged', () => {
  it('a season of Postcard Swaps, Stepping Stones and Vault Clock: the inputs hashed from their generators, and a player\'s own answers right at both stages', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    fill(['p04', 'p05', 'p06']);
    save();
    await saved();
    const rows = await puzzlesOf(g.season_id);
    expect(rows.map((r) => r.puzzle_key)).toEqual(['p04', 'p05', 'p06']);
    for (const r of rows) {
      const pool = await su<{ seed: number; salt: string; hash1: string; hash2: string }>(`select seed, salt, hash1, hash2 from ${S}.pool where season_puzzle_id = $1 order by idx limit 3`, [r.id]);
      expect(pool).toHaveLength(3);
      for (const row of pool) {
        const answers = puzzleByKey(r.puzzle_key)!.generate(Number(row.seed)).answers;
        expect(row.hash1).toBe(await answerHash(row.salt, 1, answers[0]));
        expect(row.hash2).toBe(await answerHash(row.salt, 2, answers[1]));
      }
    }
    // Open now; a player joins, reads each input and answers with the reference solver's answers.
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '1 day' where season_id = $1`, [g.season_id]);
    const ben = await person();
    const api = apiOf(ben);
    expect((await api.joinGroup(g.join_code, 'Ben', true)).ok).toBe(true);
    for (const r of rows) {
      const got = await api.assignInput(r.id);
      if (!got.ok || got.kind !== 'seed') throw new Error('no seed');
      const puzzle = puzzleByKey(got.puzzle_key)!;
      const [s1, s2] = puzzle.solve(puzzle.generate(got.seed).input);
      // A wrong answer first (one more than the right one), then the right ones.
      expect(await api.recordAnswer(r.id, 1, String(Number(s1) + 1))).toMatchObject({ ok: true, correct: false });
      expect(await api.recordAnswer(r.id, 1, s1)).toMatchObject({ ok: true, correct: true });
      expect(await api.recordAnswer(r.id, 2, s2)).toMatchObject({ ok: true, correct: true });
    }
  });
});

describe('review R3.3-1: when only the picks change, the puzzles that have opened keep their place at the start', () => {
  it('a puzzle moved to the top of a season under way goes after the two that have opened, in the order they opened', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    fill(['p01', 'p02', 'p03']);
    save();
    await saved();
    // Bakery Queue (position 2) opened two days ago and closed; Lantern Row (position 1) opened an hour ago, by hand.
    const [p1, p2, p3] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p1.id]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '49 hours', close_at = now() - interval '25 hours' where id = $1`, [p2.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g);
    // Seed Trays, not yet open, to the top.
    click('order-up-p03');
    click('order-up-p03');
    expect(listed()).toEqual(['p03', 'p01', 'p02']);
    save();
    await until(() => status() === `${TEXT.saved} ${TEXT.openedFirst}`, 'saved, with the sentence');
    const after = await puzzlesOf(g.season_id);
    // In opening order: Bakery Queue, then Lantern Row, both with their times; Seed Trays after now.
    expect(after.map((r) => r.puzzle_key)).toEqual(['p02', 'p01', 'p03']);
    expect(after[0].open_at.toISOString()).toBe(before[1].open_at.toISOString());
    expect(after[1].open_at.toISOString()).toBe(before[0].open_at.toISOString());
    expect(after[2].id).toBe(p3.id);
    expect(after[2].open_at.getTime()).toBeGreaterThan(Date.now());
    // Position order is opening order: the board walks the days in the order they came.
    for (let i = 1; i < after.length; i++) expect(after[i].open_at.getTime()).toBeGreaterThan(after[i - 1].open_at.getTime());
  });

  it('the nearest case kept: an order with the opened puzzles already first is saved as set, with no sentence', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    fill(['p01', 'p02', 'p03']);
    save();
    await saved();
    const [p1] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p1.id]);
    await reopenSetup(g);
    click('order-up-p03');
    expect(listed()).toEqual(['p01', 'p03', 'p02']);
    save();
    await saved('saved as set');
    expect((await puzzlesOf(g.season_id)).map((r) => r.puzzle_key)).toEqual(['p01', 'p03', 'p02']);
  });

  it('another form: a schedule field changed with the order writes every time from the order set, the opened puzzles too', async () => {
    const a = await person();
    const g = await groupOf(a);
    mount(a);
    await openSetup(g);
    fill(['p01', 'p02']);
    save();
    await saved();
    const [p1] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p1.id]);
    await reopenSetup(g);
    click('order-up-p02');
    setValue('setup-first', '2027-04-01T09:00');
    save();
    await saved('saved with the new schedule');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((r) => [r.puzzle_key, r.open_at.toISOString()])).toEqual(slotsOf('2027-04-01T09:00', 2).map((s, i) => [['p02', 'p01'][i], s.open_at]));
  });

  it('openedFirst: opened puzzles by opening time, then position; a puzzle not picked, not yet open or with no time is not moved', () => {
    const now = Date.parse('2027-03-15T12:00:00Z');
    const rows = [
      { puzzle_key: 'p01', position: 1, open_at: '2027-03-15T10:00:00Z' },
      { puzzle_key: 'p02', position: 2, open_at: '2027-03-14T10:00:00Z' },
      { puzzle_key: 'p03', position: 3, open_at: '2027-03-14T10:00:00Z' },
      { puzzle_key: 'p04', position: 4, open_at: '2027-03-16T10:00:00Z' },
      { puzzle_key: 'p05', position: 5, open_at: 'not a time' },
      { puzzle_key: 'p06', position: 6, open_at: '2027-03-13T10:00:00Z' },
      { puzzle_key: null, position: 7, open_at: '2027-03-13T10:00:00Z' },
    ];
    expect(openedFirst(['p05', 'p04', 'p01', 'p03', 'p02'], rows, now)).toEqual(['p02', 'p03', 'p01', 'p05', 'p04']);
    expect(openedFirst(['p04', 'p05'], rows, now)).toEqual(['p04', 'p05']);
    expect(openedFirst([], rows, now)).toEqual([]);
  });
});

describe('review R3.3-2: a schedule field typed while a save of only the picks is on its way counts as a change', () => {
  /**
   * The scene of reviews R3.2-1 and R3.3-2: Lantern Row closed an hour ago, Bakery Queue open from an hour ago to 23 hours
   * on, Seed Trays opening in 23 hours; Lantern Row taken out and "Save season" pressed, with the first time update lost.
   */
  async function scene(during?: () => void, alsoLose: (keyof Api)[] = []) {
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, { apiFor: r.api });
    await openSetup(g);
    fill(['p01', 'p02', 'p03']);
    save();
    await saved();
    const [p1, p2, p3] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '25 hours', close_at = now() - interval '1 hour' where id = $1`, [p1.id]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p2.id]);
    await su(`update ${S}.season_puzzles set open_at = now() + interval '23 hours', close_at = now() + interval '47 hours' where id = $1`, [p3.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g);
    click('order-remove-p01');
    r.lose('updatePuzzle');
    for (const m of alsoLose) r.lose(m);
    if (during) r.onCall('updateSeason', during);
    save();
    await failed();
    return { g, before };
  }

  it('the first opening typed during the save: the next save writes every time from it, the open puzzle too', async () => {
    const { g } = await scene(() => setValue('setup-first', '2027-04-01T09:00'));
    // The redraw keeps what was typed.
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-04-01T09:00');
    save();
    await saved('saved again');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((r) => [r.puzzle_key, r.open_at.toISOString(), r.close_at.toISOString()])).toEqual(
      slotsOf('2027-04-01T09:00', 2).map((s, i) => [['p02', 'p03'][i], s.open_at, s.close_at]),
    );
  });

  it('review R4.1-5: the page that stays after a failed read carries the fields as pressed into its next read, so the typed first opening still counts', async () => {
    // The read after the failure is lost too: the page stays as it was (stale), and "Save season" reads the season
    // again through carryForSave, which must carry the fields as pressed beside the mark.
    const { g } = await scene(() => setValue('setup-first', '2027-04-01T09:00'), ['group']);
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-04-01T09:00');
    save();
    await until(() => status() === TEXT.readAgain, 'the season read again');
    expect(byId<HTMLInputElement>('setup-first').value).toBe('2027-04-01T09:00');
    save();
    await saved('saved after the read');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((r) => [r.puzzle_key, r.open_at.toISOString(), r.close_at.toISOString()])).toEqual(
      slotsOf('2027-04-01T09:00', 2).map((s, i) => [['p02', 'p03'][i], s.open_at, s.close_at]),
    );
  });

  it('another form: the window typed during the save is a change too', async () => {
    const { g } = await scene(() => setValue('setup-window', '30'));
    expect(byId<HTMLInputElement>('setup-window').value).toBe('30');
    save();
    await saved('saved again');
    // Every time written anew with the 30-hour window, the open puzzle's close included.
    for (const r of await puzzlesOf(g.season_id)) expect(r.close_at.getTime() - r.open_at.getTime()).toBe(30 * 3_600_000);
  });

  it('the nearest case kept: nothing typed during the save, so the next save is again a save of only the picks (R3.2-1)', async () => {
    const { g, before } = await scene();
    save();
    await saved('saved again');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((r) => r.puzzle_key)).toEqual(['p02', 'p03']);
    expect([after[0].open_at.toISOString(), after[0].close_at.toISOString()]).toEqual([before[1].open_at.toISOString(), before[1].close_at.toISOString()]);
    expect(after[1].open_at.toISOString()).toBe(nextSlotOf(before[0].open_at).open_at);
  });

  it('the tab\'s record keeps the fields as pressed beside the mark; a record from before that mark compares with the fields shown', async () => {
    const store = new Map<string, string>();
    const a = await person();
    const g = await groupOf(a);
    const r = rigged(a);
    mount(a, { apiFor: r.api, store });
    await openSetup(g);
    fill(['p01', 'p02', 'p03']);
    save();
    await saved();
    const [p1, p2] = await puzzlesOf(g.season_id);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '25 hours', close_at = now() - interval '1 hour' where id = $1`, [p1.id]);
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [p2.id]);
    const before = await puzzlesOf(g.season_id);
    await reopenSetup(g);
    const shownFirst = byId<HTMLInputElement>('setup-first').value;
    click('order-remove-p01');
    r.lose('updatePuzzle');
    save();
    await failed();
    const rec = JSON.parse(store.get(pendingKey(g.season_id)) ?? '{}') as { carry: Record<string, unknown> };
    expect(rec.carry[UNFINISHED]).toBe(PICKS_ONLY);
    expect(JSON.parse(rec.carry[PICKS_FIELDS] as string)).toEqual(['America/Los_Angeles', shownFirst, 'daily', 24]);
    // The same record without the fields (written before milestone 4), read after a reload: the fields shown count.
    delete rec.carry[PICKS_FIELDS];
    store.set(pendingKey(g.season_id), JSON.stringify(rec));
    await reopenSetup(g);
    await until(() => status() === TEXT.unfinishedSave, 'the unfinished sentence');
    save();
    await saved('finished from the old record');
    const after = await puzzlesOf(g.season_id);
    expect(after.map((x) => x.puzzle_key)).toEqual(['p02', 'p03']);
    expect(after[0].open_at.toISOString()).toBe(before[1].open_at.toISOString());
    expect(store.has(pendingKey(g.season_id))).toBe(false);
  });
});
