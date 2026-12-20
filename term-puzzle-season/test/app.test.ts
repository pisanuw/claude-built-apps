// @vitest-environment jsdom
/**
 * The page of milestone 1 under jsdom, with the real Data API calls (src/lib/api.ts on supabase-js) answered by
 * test/pglite-rest.ts, a real Postgres holding migration 0001, each request as the person its token names.
 * AC-1 (the sign-in controls in the top bar), AC-7 (preparePool from the page), AC-12 (the input built in the page),
 * AC-16 (the five states and their words), S2-5 (a change of person) and S2-6 (inputs not ready after a reload).
 * The 375 px layout, the reload through Google's round trip and two browsers are Playwright's (e2e/m1.spec.ts).
 */
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Session, User } from '@supabase/supabase-js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import limits from '../src/core/limits.json' with { type: 'json' };
import { CODE_MESSAGES, TEXT } from '../src/core/messages';
import { puzzleByKey } from '../src/engine';
import { SupabaseApi, type Api } from '../src/lib/api';
import { mountSignIn, type AuthClient } from '../src/lib/auth';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { fileNameFor, inviteLink, mountApp, parseRoute, PENDING_CODE, type AppDeps, type Person } from '../src/ui/app';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
let rest: PgRest;
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;

beforeAll(async () => {
  rest = await PgRest.start();
}, 60_000);

let next = 0x9000;
const newPerson = (): Person => ({ id: uid(next++), email: `p${next}@example.com` });
const clientFor = (p: Person) =>
  createClient('https://auth.hintwise.org', 'anon-key', {
    ...CLIENT_OPTIONS,
    auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-test-${p.id}` },
    global: { fetch: rest.fetch(), headers: { Authorization: `Bearer ${tokenFor(p.id)}` } },
  });
const apiOf = (p: Person): Api => new SupabaseApi(clientFor(p));

/** Holds the named method of an Api until released (a slow network, for the loading and late-reply cases). */
function held(api: Api, method: keyof Api, only: (args: unknown[]) => boolean = () => true) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const calls: unknown[][] = [];
  const wrapped = new Proxy(api, {
    get(target, key, recv) {
      const v = Reflect.get(target, key, recv) as unknown;
      if (key !== method || typeof v !== 'function') return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      return async (...args: unknown[]) => {
        if (!only(args)) return (v as (...a: unknown[]) => unknown).apply(target, args);
        calls.push(args);
        await gate;
        return (v as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { api: wrapped, release: () => release(), calls };
}

/** Waits for a condition the page reaches after its replies (no clock: one macrotask at a time, at most 2,000). */
async function until(check: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 2000; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const text = () => document.body.textContent ?? '';
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const buttonNamed = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement | undefined;

interface Harness {
  root: HTMLElement;
  setPerson(p: Person | null): void;
  deps: AppDeps;
  storage: Map<string, string>;
  copied: string[];
  downloads: [string, string][];
  destroy(): void;
}

let mounted: Harness[] = [];
afterEach(() => {
  for (const m of mounted) m.destroy();
  mounted = [];
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

function mount(first: Person | null, opts: { apiFor?: (p: Person) => Api; storage?: Map<string, string>; mountSignIn?: AppDeps['mountSignIn'] } = {}): Harness {
  const root = document.createElement('div');
  root.id = 'app';
  document.body.replaceChildren(root);
  let cb: (p: Person | null) => void = () => undefined;
  const storage = opts.storage ?? new Map<string, string>();
  const copied: string[] = [];
  const downloads: [string, string][] = [];
  const deps: AppDeps = {
    onPerson: (c) => {
      cb = c;
      c(first);
    },
    apiFor: opts.apiFor ?? apiOf,
    mountSignIn: opts.mountSignIn ?? null,
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v), removeItem: (k) => void storage.delete(k) },
    copy: async (t) => void copied.push(t),
    download: (n, t) => void downloads.push([n, t]),
    zones: () => ['America/Los_Angeles', 'Europe/Madrid', 'UTC'],
    defaultZone: () => 'Europe/Madrid',
  };
  for (const p of [first].filter(Boolean) as Person[]) void rest.addUser(p.id, p.email ?? undefined);
  const app = mountApp(root, deps);
  const h: Harness = {
    root,
    deps,
    storage,
    copied,
    downloads,
    setPerson: (p) => {
      if (p) void rest.addUser(p.id, p.email ?? undefined);
      cb(p);
    },
    destroy: app.destroy,
  };
  mounted.push(h);
  return h;
}

async function addUser(p: Person) {
  await rest.addUser(p.id, p.email ?? undefined);
}

/** Makes a group through the page's form and waits for its group page. */
async function makeGroupInPage(_h: Harness, name = 'CS101 puzzles'): Promise<{ groupId: string; code: string }> {
  await until(() => !!byId('make-name'), 'the make form');
  byId<HTMLInputElement>('make-name').value = name;
  byId<HTMLInputElement>('make-age').checked = true;
  byId<HTMLFormElement>('make-name').form!.requestSubmit();
  await until(() => !!byId('join-code-value'), 'the group page');
  const groupId = parseRoute(location.hash).name === 'group' ? (parseRoute(location.hash) as { groupId: string }).groupId : '';
  return { groupId, code: byId('join-code-value').textContent ?? '' };
}

async function joinInPage(code: string, nickname: string): Promise<void> {
  location.hash = `#/join/${code}`;
  await until(() => byId<HTMLInputElement>('join-code')?.value === code, 'the join form with the code');
  byId<HTMLInputElement>('join-nickname').value = nickname;
  byId<HTMLInputElement>('join-age').checked = true;
  byId<HTMLFormElement>('join-code').form!.requestSubmit();
  await until(() => parseRoute(location.hash).name === 'group' && text().includes('You play in this group.'), 'the group page after joining');
}

describe('routes and helpers', () => {
  it('reads the hash routes and keeps codes after #', () => {
    const g = uid(1);
    const s = uid(2);
    expect(parseRoute('')).toEqual({ name: 'home', code: null });
    expect(parseRoute('#/join/abcd-2345')).toEqual({ name: 'home', code: 'abcd-2345' });
    expect(parseRoute(`#/g/${g}`)).toEqual({ name: 'group', groupId: g });
    expect(parseRoute(`#/g/${g}/season/${s}/p/1`)).toEqual({ name: 'puzzle', groupId: g, seasonId: s, position: 1 });
    expect(parseRoute('#/g/not-an-id')).toEqual({ name: 'home', code: null });
    // R1.1-3: a malformed escape is no route, never a thrown URIError; a well-formed one is decoded.
    expect(parseRoute('#/join/AB%2')).toEqual({ name: 'home', code: null });
    expect(parseRoute('#/join/%E0%A4%A')).toEqual({ name: 'home', code: null });
    expect(parseRoute('#/g/%zz')).toEqual({ name: 'home', code: null });
    expect(parseRoute('#/join/ABCD%202345')).toEqual({ name: 'home', code: 'ABCD 2345' });
    expect(parseRoute('#/join/%3Cb%3E')).toEqual({ name: 'home', code: null });
    expect(inviteLink('ABCD2345', { origin: 'https://term-puzzle-season.hintwise.org', pathname: '/' })).toBe('https://term-puzzle-season.hintwise.org/#/join/ABCD2345');
    expect(fileNameFor('Lantern Row')).toBe('lantern-row-input.txt');
    expect(fileNameFor('!!!')).toBe('puzzle-input.txt');
  });
});

describe('AC-1: the sign-in controls at the right of the top bar', () => {
  const user = { id: uid(0x77), email: 'ann@example.com' } as User;
  function fakeAuth(session: Session | null) {
    const auth = {
      signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => undefined } } })),
    };
    return { auth } as unknown as AuthClient;
  }

  it('signed out: the theme switch, then "Sign in with Google" and "Email code", after the name', async () => {
    const client = fakeAuth(null);
    mount(null, { mountSignIn: (el) => void mountSignIn(el, { client, redirectTo: 'https://term-puzzle-season.hintwise.org/', storage: null, profileClient: false, completeFromUrl: false }) });
    const bar = document.querySelector('header.top-bar')!;
    const order = [...bar.querySelectorAll('h1, hw-theme-toggle, #signin')].map((e) => e.tagName.toLowerCase() + (e.id ? `#${e.id}` : ''));
    expect(order).toEqual(['h1', 'hw-theme-toggle', 'div#signin']);
    await until(() => !!buttonNamed('Sign in with Google') || [...document.querySelectorAll('#signin button')].some((b) => b.getAttribute('aria-label') === 'Sign in with Google' || b.textContent?.includes('Sign in with Google')), 'the Google button');
    const names = [...document.querySelectorAll('#signin button')].map((b) => b.textContent?.trim());
    expect(names.some((n) => n?.includes('Sign in with Google'))).toBe(true);
    expect(names.some((n) => n?.includes('Email code'))).toBe(true);
  });

  it('signed in: the person and "Sign out", and "Delete my account" in the panel', async () => {
    const client = fakeAuth({ access_token: 't', user } as Session);
    mount({ id: user.id, email: user.email ?? null }, { mountSignIn: (el) => void mountSignIn(el, { client, redirectTo: 'https://term-puzzle-season.hintwise.org/', storage: null, profileClient: false, completeFromUrl: false }) });
    await until(() => !!document.querySelector('#signin .hw-signin-person'), 'the person');
    expect(document.querySelector('#signin .hw-signin-signout')?.textContent).toContain('Sign out');
    expect(document.querySelector('#signin .hw-account-delete summary')?.textContent).toBe('Delete my account');
  });

  it('a build without the Supabase values says that sign-in is not set up, and shows the signed-out home', () => {
    mount(null);
    expect(document.querySelector('#signin')?.textContent).toBe(TEXT.noSignIn);
    expect(text()).toContain(TEXT.signedOut);
  });
});

describe('D-124, D-125: the short introduction on the signed-out home, and the About page', () => {
  const order = () => [...document.querySelectorAll('main > section')].map((s) => s.getAttribute('aria-labelledby'));
  const levels = () => [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((x) => Number(x.tagName[1]));
  const inOrder = () => {
    const l = levels();
    expect(l.filter((x) => x === 1)).toHaveLength(1);
    expect(l[0]).toBe(1);
    for (let i = 1; i < l.length; i++) expect(l[i]).toBeLessThanOrEqual(l[i - 1] + 1);
  };
  const footerLinks = () => [...document.querySelectorAll('nav.page-links a')].map((a) => [a.textContent, a.getAttribute('href')]);

  it('signed out with no code: the sentence, then the short introduction with its link, then the join box; headings in order', () => {
    mount(null);
    expect(text()).toContain(TEXT.signedOut);
    expect(order()).toEqual(['intro-short', 'join-heading']);
    expect(byId<HTMLAnchorElement>('about-link').getAttribute('href')).toBe('#/about');
    expect(document.querySelector('#intro-for')).toBeNull();
    inOrder();
    expect(document.querySelectorAll('main').length).toBe(1);
    expect(footerLinks()).toEqual([['About', '#/about'], ['Privacy', '#/privacy']]);
  });

  it('signed out with a code from an invite link: the join box first, the short introduction after it', () => {
    history.replaceState(null, '', '/#/join/abcd-2345');
    mount(null);
    expect(order()).toEqual(['join-heading', 'intro-short']);
  });

  it('signed out with a code kept in the tab from before a reload (review RI.5 (b)): the join box first, holding the code', () => {
    const storage = new Map([[PENDING_CODE, 'WXYZ-2345']]);
    mount(null, { storage });
    expect(order()).toEqual(['join-heading', 'intro-short']);
    expect(byId<HTMLInputElement>('pending-code').value).toBe('WXYZ-2345');
  });

  it('#/about signed out: its own h1 and tab title, the six sections, the app name kept as a link but not a heading; leaving it puts both back', async () => {
    expect(parseRoute('#/about')).toEqual({ name: 'about' });
    mount(null);
    location.hash = byId<HTMLAnchorElement>('about-link').getAttribute('href') ?? '';
    await until(() => !!document.querySelector('main h1'), 'the About page');
    expect(document.querySelector('main h1')?.textContent).toBe('About Term Puzzle Season');
    expect(document.title).toBe('About Term Puzzle Season');
    expect(document.querySelector('header h1')).toBeNull();
    expect(document.querySelector('header .site-name a')?.getAttribute('href')).toBe('#/');
    expect(order()).toEqual(['intro-for', 'intro-steps', 'intro-library', 'intro-own', 'intro-good', 'intro-limits']);
    inOrder();
    expect(text()).toContain('Six original puzzles, two at each of three levels');
    expect(document.querySelector('#pending-code')).toBeNull();
    location.hash = '#/';
    await until(() => !!document.querySelector('header h1'), 'the home page');
    expect(document.querySelector('header h1')?.textContent).toBe('Term Puzzle Season');
    expect(document.title).toBe('Term Puzzle Season');
    expect(document.querySelector('main h1')).toBeNull();
  });

  it('signed in: no short introduction on the home; the About link below the page; the About page opens signed in, with nothing of the group', async () => {
    const a = newPerson();
    await addUser(a);
    const h = mount(a);
    await until(() => !!byId('make-name'), 'the signed-in home');
    expect(document.querySelector('#intro-short')).toBeNull();
    const { groupId, code } = await makeGroupInPage(h, 'Intro club');
    expect(location.hash).toBe(`#/g/${groupId}`);
    expect(footerLinks()).toEqual([['About', '#/about'], ['Privacy', '#/privacy']]);
    location.hash = '#/about';
    await until(() => !!document.querySelector('main h1'), 'the About page');
    expect(document.querySelector('#intro-library')).not.toBeNull();
    for (const secret of [code, 'Intro club']) expect(document.querySelector('main')?.innerHTML).not.toContain(secret);
  });

  it('signed in, A signs out: the short introduction is back, with nothing of A\'s groups', async () => {
    const a = newPerson();
    await addUser(a);
    const h = mount(a);
    const { code } = await makeGroupInPage(h, 'Intro club');
    location.hash = '#/';
    h.setPerson(null);
    expect(document.querySelector('#intro-short')).not.toBeNull();
    for (const secret of [code, 'Intro club']) expect(document.body.innerHTML).not.toContain(secret);
  });
});

describe('AC-16: the five states and their words', () => {
  it('signed out: the sentence and the join code box; a code from an invite link is kept for after the sign-in', async () => {
    history.replaceState(null, '', '/#/join/abcd-2345');
    const h = mount(null);
    expect(text()).toContain('Sign in to make a group or join one.');
    expect(byId<HTMLInputElement>('pending-code').value).toBe('abcd-2345');
    expect(h.storage.get(PENDING_CODE)).toBe('abcd-2345');
    const box = byId<HTMLInputElement>('pending-code');
    box.value = 'WXYZ-2345';
    box.dispatchEvent(new Event('input'));
    expect(h.storage.get(PENDING_CODE)).toBe('WXYZ-2345');
    // Google's round trip reloads the page at /?code=... with no hash: the code comes back, in the join form.
    h.destroy();
    history.replaceState(null, '', '/?code=fake');
    const p = newPerson();
    await addUser(p);
    mount(p, { storage: h.storage });
    await until(() => !!byId('join-code'), 'the join form');
    expect(byId<HTMLInputElement>('join-code').value).toBe('WXYZ-2345');
    box.value = '';
  });

  it('signed in with no group: the sentence and the two forms, with their fields', async () => {
    const p = newPerson();
    await addUser(p);
    mount(p);
    await until(() => text().includes(TEXT.noGroups), 'the empty home');
    for (const label of ['Group name', 'Time zone', 'I am 13 or older and I run this group', 'Join code', 'Nickname', 'I am 13 or older'])
      expect([...document.querySelectorAll('label')].some((l) => l.textContent === label), label).toBe(true);
    expect([...document.querySelectorAll('h2')].map((x) => x.textContent)).toEqual(['Make a group', 'Join a group', 'Your data']);
    expect(byId<HTMLSelectElement>('make-zone').value).toBe('Europe/Madrid');
  });

  it('while the groups load: "Loading your groups..."; on failure the sentence and "Try again", which loads again', async () => {
    const p = newPerson();
    await addUser(p);
    const slow = held(apiOf(p), 'myGroups');
    let fail = true;
    const failing: Api = new Proxy(apiOf(p), {
      get(t, k, r) {
        const v = Reflect.get(t, k, r) as unknown;
        if (k === 'myGroups' && fail) return async () => Promise.reject(new TypeError('Failed to fetch'));
        return typeof v === 'function' ? (v as () => unknown).bind(t) : v;
      },
    });
    const h1 = mount(p, { apiFor: () => slow.api });
    expect(text()).toContain(TEXT.loadingGroups);
    slow.release();
    await until(() => text().includes(TEXT.noGroups));
    h1.destroy();
    mount(p, { apiFor: () => failing });
    await until(() => text().includes(TEXT.groupsFailed), 'the error');
    fail = false;
    buttonNamed('Try again')!.click();
    await until(() => text().includes(TEXT.noGroups), 'the home after trying again');
  });

  it('make a group: "Getting inputs ready...", 100 inputs in the pool whose hashes recompute from seed and salt (AC-7), then the group page with the code, copy buttons and no players', async () => {
    const a = newPerson();
    await addUser(a);
    const slow = held(apiOf(a), 'insertPool');
    const h = mount(a, { apiFor: () => slow.api });
    await until(() => !!byId('make-name'));
    byId<HTMLInputElement>('make-name').value = 'CS101 puzzles';
    byId<HTMLFormElement>('make-name').form!.requestSubmit();
    await until(() => byId('make-status').textContent === CODE_MESSAGES.age_not_confirmed, 'the refusal for the box');
    // Manager's AC-6: a name of ideographic spaces is blank, and the page says so without asking the database.
    // (The sentence is there at once, before any request could have been answered.)
    byId<HTMLInputElement>('make-name').value = String.fromCodePoint(0x3000, 0x3000);
    byId<HTMLFormElement>('make-name').form!.requestSubmit();
    expect(byId('make-status').textContent).toBe(CODE_MESSAGES.bad_name);
    expect(byId<HTMLButtonElement>('make-name').form!.querySelector('button')!.disabled).toBe(false);
    byId<HTMLInputElement>('make-name').value = String.fromCodePoint(0x3000) + 'CS101 puzzles' + String.fromCodePoint(0xa0);
    byId<HTMLInputElement>('make-age').checked = true;
    byId<HTMLFormElement>('make-name').form!.requestSubmit();
    await until(() => byId('make-status').textContent === TEXT.preparing, 'getting inputs ready');
    slow.release();
    await until(() => !!byId('join-code-value'), 'the group page');
    const code = byId('join-code-value').textContent!;
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(text()).toContain('CS101 puzzles');
    expect(text()).toContain(TEXT.noPlayers);
    expect(text()).not.toContain(TEXT.notReady);
    expect(slow.calls).toHaveLength(limits.poolFirstCount / limits.poolBatch);
    for (const call of slow.calls) expect((call[0] as unknown[]).length).toBeLessThanOrEqual(100);
    buttonNamed('Copy code')!.click();
    buttonNamed('Copy invite link')!.click();
    await until(() => h.copied.length === 2);
    expect(h.copied).toEqual([code, `${location.origin}${location.pathname}#/join/${code}`]);
    // AC-7: the rows, read as the database owner, recompute; the seeds are distinct and in range.
    const rows = await su<{ idx: number; seed: number; salt: string; hash1: string; hash2: string; user_id: string }>(
      `select p.idx, p.seed, p.salt, p.hash1, p.hash2, p.user_id from ${S}.pool p join ${S}.season_puzzles sp on sp.id = p.season_puzzle_id join ${S}.seasons s on s.id = sp.season_id join ${S}.groups g on g.id = s.group_id where g.join_code = $1 order by p.idx`,
      [code],
    );
    expect(rows.map((r) => r.idx)).toEqual(Array.from({ length: 100 }, (_, i) => i));
    expect(new Set(rows.map((r) => r.seed)).size).toBe(100);
    const p01 = puzzleByKey('p01')!;
    for (const r of rows) {
      expect(r.seed).toBeGreaterThanOrEqual(1);
      expect(r.seed).toBeLessThanOrEqual(2_147_483_647);
      expect(r.user_id).toBe(a.id);
      const g = p01.generate(Number(r.seed));
      expect(r.hash1).toBe(sha(`${r.salt}|1|${g.answers[0]}`));
      expect(r.hash2).toBe(sha(`${r.salt}|2|${g.answers[1]}`));
    }
    // No page shows a seed, a salt or a hash.
    const page = document.body.innerHTML;
    for (const r of rows.slice(0, 20)) for (const secret of [r.salt, r.hash1, r.hash2]) expect(page).not.toContain(secret);
  });

  it('S2-6: when preparing the inputs failed, the group page says "Inputs are not ready. Try again." after a reload, and its button prepares the rest', async () => {
    const a = newPerson();
    await addUser(a);
    let calls = 0;
    const flaky: Api = new Proxy(apiOf(a), {
      get(t, k, r) {
        const v = Reflect.get(t, k, r) as unknown;
        if (k === 'insertPool') return async (rows: unknown[]) => (++calls === 2 ? Promise.reject(new TypeError('Failed to fetch')) : (v as (x: unknown) => Promise<void>).call(t, rows));
        return typeof v === 'function' ? (v as () => unknown).bind(t) : v;
      },
    });
    const h = mount(a, { apiFor: () => flaky });
    const { groupId } = await makeGroupInPage(h);
    await until(() => text().includes(TEXT.notReady), 'the not-ready state');
    // A reload: a fresh page reads pool_status and still offers the button.
    h.destroy();
    history.replaceState(null, '', `/#/g/${groupId}`);
    mount(a);
    await until(() => text().includes(TEXT.notReady), 'the not-ready state after a reload');
    const [sp] = await su<{ id: string }>(`select sp.id from ${S}.season_puzzles sp join ${S}.seasons s on s.id = sp.season_id where s.group_id = $1`, [groupId]);
    expect((await su<{ n: number }>(`select count(*)::int as n from ${S}.pool where season_puzzle_id = $1`, [sp.id]))[0].n).toBe(limits.poolBatch);
    buttonNamed('Try again')!.click();
    await until(() => !text().includes(TEXT.notReady) && !!byId('join-code-value'), 'the group page without the state');
    expect((await su<{ n: number }>(`select count(*)::int as n from ${S}.pool where season_puzzle_id = $1`, [sp.id]))[0].n).toBe(100);
    expect((await su<{ n: number }>(`select count(distinct idx)::int as n from ${S}.pool where season_puzzle_id = $1`, [sp.id]))[0].n).toBe(100);
  });

  it('R1.1-3: a malformed escape in the address shows the home page, not a blank one', async () => {
    const p = newPerson();
    await addUser(p);
    history.replaceState(null, '', '/#/join/%E0%A4%A');
    mount(p);
    await until(() => text().includes(TEXT.noGroups), 'the home page');
    expect(byId<HTMLInputElement>('join-code').value).toBe('');
  });

  it('R1.1-2: "Try again" reads the count again on every click, so a retry after a partial failure succeeds without a reload', async () => {
    const a = newPerson();
    await addUser(a);
    const made = await apiOf(a).createGroup('Retry club', 'UTC', true);
    if (!made.ok) throw new Error('group');
    let inserts = 0;
    let statusFails = false;
    const flaky: Api = new Proxy(apiOf(a), {
      get(t, k, r) {
        const v = Reflect.get(t, k, r) as unknown;
        if (k === 'insertPool') return async (rows: unknown[]) => (++inserts === 2 ? Promise.reject(new TypeError('Failed to fetch')) : (v as (x: unknown) => Promise<void>).call(t, rows));
        if (k === 'poolStatus' && statusFails) return async () => Promise.reject(new TypeError('Failed to fetch'));
        return typeof v === 'function' ? (v as () => unknown).bind(t) : v;
      },
    });
    history.replaceState(null, '', `/#/g/${made.group_id}`);
    mount(a, { apiFor: () => flaky });
    const count = async () => (await su<{ n: number }>(`select count(*)::int as n from ${S}.pool where season_puzzle_id = $1`, [made.season_puzzle_id]))[0].n;
    await until(() => text().includes(TEXT.notReady), 'the not-ready state');
    // First click: the first batch goes in, the second fails; the page is drawn again with the button on.
    buttonNamed('Try again')!.click();
    await until(() => inserts === 2 && text().includes(TEXT.notReady) && buttonNamed('Try again')?.disabled === false, 'the state again after a partial failure');
    expect(await count()).toBe(limits.poolBatch);
    // A failing read of the count: nothing is inserted, and the page says the group could not be loaded, with its own
    // "Try again", never a button left disabled on "Getting inputs ready...".
    statusFails = true;
    buttonNamed('Try again')!.click();
    await until(() => text().includes(TEXT.groupFailed) && buttonNamed('Try again')?.disabled === false, 'the error with its button');
    expect(await count()).toBe(limits.poolBatch);
    statusFails = false;
    buttonNamed('Try again')!.click();
    await until(() => text().includes(TEXT.notReady), 'the not-ready state again');
    // The next click, no reload: it starts at the real total and finishes.
    buttonNamed('Try again')!.click();
    await until(() => !text().includes(TEXT.notReady) && !!byId('join-code-value'), 'the group page without the state');
    expect(await count()).toBe(100);
    expect((await su<{ n: number }>(`select count(distinct idx)::int as n from ${S}.pool where season_puzzle_id = $1`, [made.season_puzzle_id]))[0].n).toBe(100);
  });

  it('R1.1-6: an organiser who has not joined is told so on a puzzle, with a link to join as a player', async () => {
    const a = newPerson();
    await addUser(a);
    const h = mount(a);
    const { groupId, code } = await makeGroupInPage(h);
    const link = [...document.querySelectorAll('a')].find((x) => x.textContent === 'Lantern Row')!;
    location.hash = link.getAttribute('href')!;
    await until(() => text().includes(TEXT.organiserNotPlayer), "the organiser's sentence");
    expect(text()).not.toContain(CODE_MESSAGES.not_member);
    const join = [...document.querySelectorAll('a')].find((x) => x.textContent === 'Join as a player')!;
    expect(join.getAttribute('href')).toBe(`#/join/${code}`);
    location.hash = join.getAttribute('href')!;
    await until(() => byId<HTMLInputElement>('join-code')?.value === code, 'the join form with the code');
    expect(groupId).toBeTruthy();
  });

  it('join and play: the group page lists the player; the puzzle page shows the title, the stage-1 statement, the input built from the seed (AC-12), Copy and Download; "Checking...", a wrong and a right answer', async () => {
    const a = newPerson();
    const b = newPerson();
    await addUser(a);
    await addUser(b);
    const ha = mount(a);
    const { groupId, code } = await makeGroupInPage(ha);
    ha.setPerson(b);
    await until(() => !!byId('join-code'), 'B at home');
    await joinInPage(code, 'Bea');
    expect(text()).toContain('Bea: 0 stages solved');
    expect(text()).not.toContain(code);
    const link = [...document.querySelectorAll('a')].find((x) => x.textContent === 'Lantern Row')!;
    location.hash = link.getAttribute('href')!;
    await until(() => !!byId('puzzle-input'), 'the puzzle page');
    const p01 = puzzleByKey('p01')!;
    expect(document.querySelector('main h2')?.textContent).toBe('Lantern Row');
    expect(text()).toContain(p01.stages[0].statement.split('\n\n')[0]);
    const shown = byId<HTMLTextAreaElement>('puzzle-input').value;
    const [mine] = await su<{ seed: number }>(`select p.seed from ${S}.assignments a join ${S}.pool p on p.id = a.pool_id where a.user_id = $1`, [b.id]);
    expect(sha(shown)).toBe(sha(p01.generate(Number(mine.seed)).input));
    expect(text()).not.toContain(String(mine.seed) + ' ');
    buttonNamed('Copy')!.click();
    buttonNamed('Download')!.click();
    expect(mounted.at(-1)!.downloads).toEqual([['lantern-row-input.txt', shown]]);
    // A held answer: "Checking..." with the button disabled.
    const answers = p01.solve(shown);
    // The page's own question to the database on load (an empty answer, D-35) is not held; the player's answer is.
    const slow = held(apiOf(b), 'recordAnswer', (args) => args[2] !== '');
    mounted.at(-1)!.destroy();
    mount(b, { apiFor: () => slow.api });
    await until(() => !!byId('answer'), 'the answer box');
    expect(document.querySelector('label[for="answer"]')?.textContent).toBe('Your answer for stage 1');
    byId<HTMLInputElement>('answer').value = '1';
    byId<HTMLFormElement>('answer').form!.requestSubmit();
    await until(() => buttonNamed('Checking...')?.disabled === true, 'Checking...');
    expect(byId('answer-result').textContent).toBe(TEXT.checking);
    slow.release();
    await until(() => byId('answer-result').textContent === 'Not this one. Try again.', 'the wrong answer');
    expect(buttonNamed('Check')?.disabled).toBe(false);
    byId<HTMLInputElement>('answer').value = ` ${answers[0]} `;
    byId<HTMLFormElement>('answer').form!.requestSubmit();
    // AC-24 (milestone 2) extends AC-16's sentence for a two-stage puzzle, and moves the focus to stage 2.
    await until(() => byId('answer-result').textContent === 'Correct. Stage 1 is done. Stage 2 is now open.', 'the right answer');
    expect(byId('stage-heading').textContent).toBe('Stage 2');
    expect(document.activeElement).toBe(byId('stage-heading'));
    expect(document.querySelector('label[for="answer"]')?.textContent).toBe('Your answer for stage 2');
    byId<HTMLInputElement>('answer').value = answers[1];
    byId<HTMLFormElement>('answer').form!.requestSubmit();
    await until(() => text().includes(TEXT.bothDone), 'both stages done');
    expect(byId('answer')).toBeNull();
    // The organiser's roster now shows the stages.
    mounted.at(-1)!.setPerson(a);
    location.hash = `#/g/${groupId}`;
    await until(() => text().includes('Bea: 2 stages solved'), "the organiser's roster");
  });

  it('a refused call shows its sentence, never the code: not_member, not_open, closed, no_input_left, and a join refused', async () => {
    const a = newPerson();
    const b = newPerson();
    const c = newPerson();
    for (const p of [a, b, c]) await addUser(p);
    const ha = mount(a);
    const { groupId, code } = await makeGroupInPage(ha);
    const [sp] = await su<{ id: string; season_id: string }>(`select sp.id, sp.season_id from ${S}.season_puzzles sp join ${S}.seasons s on s.id = sp.season_id where s.group_id = $1`, [groupId]);
    const puzzleHash = `#/g/${groupId}/season/${sp.season_id}/p/1`;
    // A stranger.
    ha.setPerson(c);
    location.hash = puzzleHash;
    await until(() => text().includes(CODE_MESSAGES.not_member), 'not_member');
    expect(text()).not.toMatch(/not_member/);
    // A bad nickname and a taken one, then B joins.
    location.hash = `#/join/${code}`;
    await until(() => byId<HTMLInputElement>('join-code')?.value === code);
    byId<HTMLInputElement>('join-nickname').value = 'x';
    byId<HTMLInputElement>('join-age').checked = true;
    byId<HTMLFormElement>('join-code').form!.requestSubmit();
    expect(byId('join-status').textContent).toBe(CODE_MESSAGES.bad_nickname);
    byId<HTMLInputElement>('join-code').value = 'ZZZZ-ZZZZ';
    byId<HTMLInputElement>('join-nickname').value = 'Cy';
    byId<HTMLFormElement>('join-code').form!.requestSubmit();
    await until(() => byId('join-status').textContent === CODE_MESSAGES.no_such_group, 'no_such_group');
    ha.setPerson(b);
    await until(() => !!byId('join-code'));
    await joinInPage(code, 'Bea');
    // Not open yet.
    await su(`update ${S}.season_puzzles set open_at = now() + interval '1 day', close_at = now() + interval '2 days' where id = $1`, [sp.id]);
    location.hash = puzzleHash;
    // AC-23 (milestone 2): the not-yet-open puzzle says when it opens, in the group's zone.
    await until(() => text().includes('This puzzle opens on '), 'not_open');
    expect(text()).toContain('(Europe/Madrid).');
    expect(byId('puzzle-input')).toBeNull();
    // Closed with no input.
    await su(`update ${S}.season_puzzles set open_at = now() - interval '2 days', close_at = now() - interval '1 day' where id = $1`, [sp.id]);
    location.hash = `#/g/${groupId}`;
    await until(() => text().includes('Closed'));
    location.hash = puzzleHash;
    await until(() => text().includes(CODE_MESSAGES.closed), 'closed');
    // No input left.
    await su(`update ${S}.season_puzzles set open_at = now() - interval '1 day', close_at = now() + interval '1 day' where id = $1`, [sp.id]);
    await su(`delete from ${S}.pool where season_puzzle_id = $1`, [sp.id]);
    location.hash = `#/g/${groupId}`;
    await until(() => text().includes('Open until'));
    location.hash = puzzleHash;
    await until(() => text().includes(CODE_MESSAGES.no_input_left), 'no_input_left');
    expect(text()).not.toMatch(/no_input_left|not_open/);
  });

  it('every refusal code has a plain sentence that does not show the code', () => {
    for (const [code, sentence] of Object.entries(CODE_MESSAGES)) {
      expect(sentence.length, code).toBeGreaterThan(5);
      // A code with an underscore is never in its sentence; a one-word code (closed, wait) is never the whole sentence.
      if (code.includes('_')) expect(sentence, code).not.toContain(code);
      else expect(sentence.toLowerCase(), code).not.toBe(code);
      expect(sentence).not.toMatch(/[a-z]+_[a-z]+/);
    }
  });
});

describe('S2-5: a change of person drops everything of the last person', () => {
  beforeEach(() => history.replaceState(null, '', '/'));

  it("after A signs out: the signed-out home, with none of A's code, invite link, nicknames, input or results", async () => {
    const a = newPerson();
    const b = newPerson();
    await addUser(a);
    await addUser(b);
    const h = mount(a);
    const { groupId, code } = await makeGroupInPage(h);
    h.setPerson(b);
    await until(() => !!byId('join-code'));
    await joinInPage(code, 'Bea');
    location.hash = `#/g/${groupId}`;
    await until(() => text().includes('Bea: 0'));
    h.setPerson(a);
    location.hash = `#/g/${groupId}`;
    await until(() => !!byId('join-code-value') && text().includes('Bea'), "A's group page");
    // A also opened an invite link, whose code waits in the tab's storage.
    location.hash = `#/join/${code}`;
    await until(() => byId<HTMLInputElement>('join-code')?.value === code);
    expect(h.storage.get(PENDING_CODE)).toBe(code);
    location.hash = `#/g/${groupId}`;
    await until(() => !!byId('join-code-value'));
    h.setPerson(null);
    expect(text()).toContain(TEXT.signedOut);
    expect(location.hash).toBe('#/');
    for (const secret of [code, 'Bea', 'CS101', groupId]) expect(document.body.innerHTML).not.toContain(secret);
    expect(h.storage.get(PENDING_CODE)).toBeUndefined();
  });

  it("A's preparePool held after its first batch: A's sign-out stops it and no later batch is sent", async () => {
    const a = newPerson();
    await addUser(a);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const sent: number[] = [];
    const real = apiOf(a);
    const watching: Api = new Proxy(real, {
      get(t, k, r) {
        const v = Reflect.get(t, k, r) as unknown;
        if (k === 'insertPool')
          return async (rows: unknown[]) => {
            sent.push(rows.length);
            await (v as (x: unknown) => Promise<void>).call(t, rows);
            if (sent.length === 1) await gate;
          };
        return typeof v === 'function' ? (v as () => unknown).bind(t) : v;
      },
    });
    const h = mount(a, { apiFor: () => watching });
    await until(() => !!byId('make-name'));
    byId<HTMLInputElement>('make-name').value = 'Held';
    byId<HTMLInputElement>('make-age').checked = true;
    byId<HTMLFormElement>('make-name').form!.requestSubmit();
    await until(() => sent.length === 1, 'the first batch');
    h.setPerson(null);
    release();
    for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([limits.poolBatch]);
    expect(text()).toContain(TEXT.signedOut);
    expect(location.hash).not.toMatch(/#\/g\//);
  });

  it("a held assign_input reply: after the switch to another person, releasing it shows the input nowhere", async () => {
    const a = newPerson();
    const b = newPerson();
    await addUser(a);
    await addUser(b);
    const ha = mount(a);
    const { groupId, code } = await makeGroupInPage(ha);
    ha.setPerson(b);
    await until(() => !!byId('join-code'));
    await joinInPage(code, 'Bea');
    const [sp] = await su<{ season_id: string }>(`select sp.season_id from ${S}.season_puzzles sp join ${S}.seasons s on s.id = sp.season_id where s.group_id = $1`, [groupId]);
    ha.destroy();
    // B opens the puzzle and B's assign_input reply is held; then the person changes to C.
    const slow = held(apiOf(b), 'assignInput');
    const h = mount(b, { apiFor: (p) => (p.id === b.id ? slow.api : apiOf(p)) });
    location.hash = `#/g/${groupId}/season/${sp.season_id}/p/1`;
    await until(() => slow.calls.length === 1, 'the held request');
    const c = newPerson();
    await addUser(c);
    h.setPerson(c);
    slow.release();
    for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0));
    expect(byId('puzzle-input')).toBeNull();
    const [mine] = await su<{ seed: number }>(`select p.seed from ${S}.assignments a join ${S}.pool p on p.id = a.pool_id where a.user_id = $1`, [b.id]);
    expect(document.body.innerHTML).not.toContain(puzzleByKey('p01')!.generate(Number(mine.seed)).input.trim());
  });

  it('the same person signed in again (the library repeats SIGNED_IN) changes nothing on the page', async () => {
    const a = newPerson();
    await addUser(a);
    const h = mount(a);
    await until(() => text().includes(TEXT.noGroups));
    const before = document.querySelector('main')!.firstChild;
    byId<HTMLInputElement>('make-name').value = 'typed';
    h.setPerson({ ...a });
    expect(document.querySelector('main')!.firstChild).toBe(before);
    expect(byId<HTMLInputElement>('make-name').value).toBe('typed');
  });
});
