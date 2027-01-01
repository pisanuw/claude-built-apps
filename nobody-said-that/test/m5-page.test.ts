// @vitest-environment jsdom
/**
 * Milestone 5's pages under jsdom, with the fake sign-in of test/fake-link.ts: the home page and the case list while
 * the account's records load, fail and come back (AC-33), a signed-in save that fails (AC-33), S3-2's question,
 * `#/data` signed in and out (AC-36), `#/admin` (AC-37), and what a change of person does to the page on screen
 * (AC-34). The real sign-in library, in a browser, is in e2e/m5-account.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRIVACY } from '../src/core/messages';
import { PROGRESS_KEY } from '../src/core/progress';
import { SIGN_IN_CHANGED } from '../src/lib/account';
import type { AuthClient } from '../src/lib/auth';
import { deleteControlFor } from '../src/signin';
import { Account } from '../src/ui/account';
import { shownTime } from '../src/ui/admin-view';
import { startApp } from '../src/ui/app';
import { DRAFT_KEY } from '../src/ui/make-view';
import { localKey } from '../src/ui/progress-store';
import { A, B, FakeLink, flush } from './fake-link';

const html = readFileSync('index.html', 'utf8');
let stop: () => void = () => {};
let link: FakeLink;
let account: Account;

const main = () => document.getElementById('app') as HTMLElement;
const q = <T extends HTMLElement = HTMLElement>(s: string) => main().querySelector<T>(s)!;
const button = (name: string, root: ParentNode = main()) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
const text = () => main().textContent ?? '';

/** Opens `hash` with the person the fake signs in when the library answers (`known`: false while it loads). */
function open(hash: string, person: (typeof A) | null, opts: { known?: boolean; attach?: boolean } = {}) {
  stop();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  history.replaceState(null, '', hash);
  link = link ?? new FakeLink();
  link.person = person;
  account = new Account(window, localKey(window), { known: opts.known ?? person === null });
  stop = startApp(main(), window, account);
  if (opts.attach !== false) account.attach(link);
}
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const solveCase01 = () => {
  q<HTMLButtonElement>('button.line[data-line="2"]').click();
  button('Retrain').click();
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  await import('../src/lib/hw-theme.js');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  link = new FakeLink();
});
afterEach(() => {
  stop();
  stop = () => {};
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('AC-33 the home page signed in', () => {
  it('"Loading your cases..." in the case\'s reserved height until the records arrive, then the first unsolved case', async () => {
    link.rows.set(A.id, new Map([['01', { case_id: '01', lines: 1, tries: 1, solved_at: 'x' }]]));
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const solves = link.api.solves;
    link.api.solves = async (user) => (await held, solves(user));
    open('#/', A);
    expect(q('.case-loading [data-testid="account-state"]').textContent).toBe('Loading your cases...');
    await flush();
    expect(q('[data-testid="account-state"]').textContent).toBe('Loading your cases...');
    release();
    await flush();
    expect(q('.case-label').textContent).toBe('Case 2');
  });

  it('R5.1-9: the library\'s first answer keeps the same loading box on screen while the records load', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const solves = link.api.solves;
    link.api.solves = async (user) => (await held, solves(user));
    open('#/', A);
    const box = q('.case-loading');
    await flush();
    expect(account.signedIn()).toBe(true);
    expect(q('.case-loading')).toBe(box);
    expect(box.isConnected).toBe(true);
    release();
    await flush();
    expect(q('.case-label').textContent).toBe('Case 1');
    // The nearest case: a later change of person draws the home page again (nothing of A stays).
    const shown = q('.case-label');
    link.emit(B);
    await flush();
    expect(q('.case-label')).not.toBe(shown);
  });

  it('on an error, case 01 with "Could not load your progress." and "Try again", which reads them again', async () => {
    link.rows.set(A.id, new Map([['01', { case_id: '01', lines: 1, tries: 1, solved_at: 'x' }]]));
    link.failReads = true;
    open('#/', A);
    await flush();
    expect(q('.case-label').textContent).toBe('Case 1');
    expect(q('[data-testid="case-note"]').textContent).toBe('Could not load your progress. Try again');
    // A failure, not drawn in the success colour (Manager's observation 2 at f47d897, D-105).
    expect(q('[data-testid="case-note"]').classList.contains('failed')).toBe(true);
    link.failReads = false;
    button('Try again').click();
    await flush();
    expect(q('.case-label').textContent).toBe('Case 2');
  });

  it('signed out, no loading state: the first unsolved case of this browser at once', () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '01': { lines: 1, tries: 1 } } }));
    open('#/', null, { attach: false });
    expect(q('.case-label').textContent).toBe('Case 2');
  });
});

describe('AC-33 the case list signed in', () => {
  it('"Loading your cases...", then the account\'s marks; an error with "Try again" that keeps the focus', async () => {
    link.rows.set(A.id, new Map([['07', { case_id: '07', lines: 2, tries: 1, solved_at: 'x' }]]));
    link.failReads = true;
    open('#/cases', A);
    expect(q('[data-testid="account-state"]').textContent).toBe('Loading your cases...');
    await flush();
    expect(q('[data-testid="account-state"]').textContent).toBe('Could not load your progress. Try again');
    const again = button('Try again');
    again.focus();
    link.failReads = false;
    again.click();
    expect(document.activeElement).toBe(q('h1'));
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 1 of 24');
    // The guest records of this browser are not the account's.
    expect(main().querySelectorAll('.case-link.solved, .case-link.perfect')).toHaveLength(1);
  });

  it('"Try again" that fails again keeps the focus on it', async () => {
    link.failReads = true;
    open('#/cases', A);
    await flush();
    const again = button('Try again');
    again.focus();
    const solves = link.api.solves;
    let release!: () => void;
    link.api.solves = async (user) => {
      await new Promise<void>((r) => (release = r));
      return solves(user);
    };
    again.click();
    release();
    await flush();
    expect(document.activeElement).toBe(q('h1'));
  });
});

describe('AC-33 a save that fails', () => {
  it('shows "Not saved to your account." and "Try again", which saves it; the focus is kept', async () => {
    open('#/case/01', A);
    await flush();
    link.recordAnswer = () => ({ ok: false, invalid: false });
    solveCase01();
    await flush();
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
    expect(q('[data-testid="save-status"]').textContent).toBe('Not saved to your account. Try again');
    const again = button('Try again', q('[data-testid="save-status"]'));
    again.focus();
    again.click();
    await flush();
    // Still failing: the same message, the focus still there.
    expect(document.activeElement).toBe(again);
    link.recordAnswer = null;
    again.click();
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    expect(document.activeElement).toBe(q('[data-testid="result-line"]'));
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('R5.1-7: a case solved before the library answers, whose save then fails, says "Not saved to your account."', async () => {
    open('#/case/01', A, { attach: false });
    link.recordAnswer = () => ({ ok: false, invalid: false });
    solveCase01();
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    account.attach(link);
    await flush();
    expect(link.sent.map((x) => [x.user, x.id])).toEqual([[A.id, '01']]);
    expect(q('[data-testid="save-status"]').textContent).toBe('Not saved to your account. Try again');
    // Another form: the save that waited succeeds, and nothing is said.
    link.recordAnswer = null;
    open('#/case/01', A, { attach: false });
    solveCase01();
    account.attach(link);
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
  });

  it('a change of person takes the message away and keeps the case being played', async () => {
    open('#/case/01', A);
    await flush();
    link.recordAnswer = () => ({ ok: false, invalid: false });
    solveCase01();
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toContain('Not saved');
    link.emit(B);
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    expect(q('[data-testid="result-line"]').textContent).toContain('You crossed out 1.');
  });
});

describe('S3-2 the question', () => {
  it('asks in the region between the bar and the page; "Yes" and "No" answer it, and the focus goes to the page', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '01': { lines: 1, tries: 1 } } }));
    open('#/cases', null, { attach: false });
    account.attach(link);
    await flush();
    link.emit(A);
    await flush();
    const region = document.getElementById('account-note')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('Add the 1 case solved in this browser before you signed in to your account?YesNo');
    button('No', region).focus();
    button('No', region).click();
    expect(region.textContent).toBe('');
    expect(document.activeElement).toBe(q('h1'));
    link.emit(null);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } } }));
    link.emit(A);
    await flush();
    // Another sign-in of the same person in this page load asks no more (the merge runs once).
    expect(region.textContent).toBe('');
    link.emit(B);
    await flush();
    expect(region.textContent).toContain('Add the 2 cases');
    button('Yes', region).click();
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 2 of 24');
  });
});

describe('AC-36 #/data', () => {
  it('signed out: "Solved on this device: N", "Clear progress on this device" after a confirmation, the sign-in sentence, and P-1 to P-7', () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 2, tries: 2 } }, pending: { user: A.id, solves: { '03': { lines: 1, tries: 1 } } } }));
    open('#/data', null, { attach: false });
    expect(q('h1').textContent).toBe('My data');
    expect(q('[data-testid="device-solved"]').textContent).toBe('Solved on this device: 2');
    expect(text()).toContain('Sign in to keep your progress on any device.');
    expect(q('[data-testid="kept"] h2').textContent).toBe('What is kept');
    expect([...q('[data-testid="kept"]').querySelectorAll('p')].map((p) => p.textContent)).toEqual([...PRIVACY]);
    const clear = button('Clear progress on this device');
    clear.focus();
    clear.click();
    expect(q('[data-testid="confirm"]').textContent).toContain('Clear the cases solved in this browser? This cannot be undone.');
    expect(document.activeElement).toBe(button('Cancel'));
    button('Cancel').click();
    expect(document.activeElement).toBe(button('Clear progress on this device'));
    expect(localStorage.getItem(PROGRESS_KEY)).not.toBeNull();
    button('Clear progress on this device').click();
    button('Yes, clear them').click();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(q('[data-testid="device-solved"]').textContent).toBe('Solved on this device: 0');
    expect(q('[data-testid="data-status"]').textContent).toBe('The progress on this device is cleared.');
    go('#/cases');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
  });

  it('signed in: the count, "Download my progress" (people and solves, nothing of anyone else), and "Delete my account" on the page', async () => {
    link.rows.set(A.id, new Map([['07', { case_id: '07', lines: 2, tries: 1, solved_at: '2026-12-27T10:00:00Z' }]]));
    link.rows.set(B.id, new Map([['01', { case_id: '01', lines: 1, tries: 1, solved_at: 'x' }]]));
    open('#/data', A);
    expect(q('[data-testid="account-state"]').textContent).toBe('Loading your cases...');
    await flush();
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 1');
    expect(main().querySelector('details')).not.toBeNull();
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), 'blob:x')) as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.getAttribute('download')!);
    });
    button('Download my progress').click();
    await flush();
    expect(clicks).toEqual(['nobody-said-that-progress.json']);
    const file = JSON.parse(
      await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsText(blob!);
      }),
    );
    expect(file).toEqual({
      people: { user_id: A.id, first_seen: '2026-12-27T09:00:00Z', last_seen: '2026-12-27T10:00:00Z' },
      solves: [{ case_id: '07', lines: 2, tries: 1, solved_at: '2026-12-27T10:00:00Z' }],
    });
    expect(JSON.stringify(file)).not.toContain(B.id);
    link.failExport = true;
    button('Download my progress').click();
    await flush();
    expect(q('[data-testid="data-status"]').textContent).toBe('Could not download your progress. Try again.');
  });

  it('signed in: "Delete my progress" after a confirmation deletes the rows and the claimed records; the list shows 0 (S3-1)', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '03': { lines: 1, tries: 1 } } } }));
    link.rows.set(A.id, new Map([['07', { case_id: '07', lines: 2, tries: 1, solved_at: 'x' }]]));
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/data', A);
    await flush();
    button('Delete my progress').click();
    expect(q('[data-testid="confirm"]').textContent).toContain('Delete every case you solved from your account? This cannot be undone.');
    link.failReads = true;
    button('Yes, delete my progress').click();
    await flush();
    expect(q('[data-testid="data-status"]').textContent).toBe('Could not delete your progress. Try again.');
    expect(document.activeElement === document.body || document.activeElement === button('Yes, delete my progress')).toBe(true);
    link.failReads = false;
    button('Yes, delete my progress').click();
    await flush();
    expect(q('[data-testid="data-status"]').textContent).toBe('Your progress is deleted.');
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 0');
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    // A reload with the session: 0 solved.
    open('#/cases', A);
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
  });

  it('while the sign-in is read: loading, and "What is kept" still shows', () => {
    open('#/data', A, { attach: false });
    expect(q('[data-testid="account-state"]').textContent).toBe('Loading your cases...');
    expect([...q('[data-testid="kept"]').querySelectorAll('p')]).toHaveLength(7);
  });

  it('R5.1-6: "Delete my account" signs out first, then calls back: the page on screen says the message, and only once', async () => {
    let done!: (message: string) => void;
    link.deleteControl = (onDeleted: (m: string) => void) => {
      done = onDeleted;
      return document.createElement('details');
    };
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '03': { lines: 1, tries: 1 } } } }));
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/data', A);
    await flush();
    // The template's order: its sign-out sends SIGNED_OUT (the page is drawn signed out), then onDone.
    link.emit(null);
    await flush();
    expect(q('[data-testid="data-status"]').textContent).toBe('');
    done('Your account is deleted.');
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(q('[data-testid="data-status"]').textContent).toBe('Your account is deleted.');
    expect(q('[data-testid="device-solved"]').textContent).toBe('Solved on this device: 0');
    go('#/cases');
    go('#/data');
    expect(q('[data-testid="data-status"]').textContent).toBe('');
  });

  it('"Delete my account" on the page deletes the person it shows, and nobody when the session is no longer theirs', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const asked: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => (asked.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ status: 'error', message: 'Not now.' }), { status: 500 }))),
    );
    let session = A.id;
    const client = { auth: { getSession: async () => ({ data: { session: { access_token: `${session}-token`, user: { id: session } } }, error: null }), signOut: async () => ({ error: null }) } } as unknown as AuthClient;
    link.deleteControl = (onDeleted, personId) => deleteControlFor(client, onDeleted, personId);
    open('#/data', A);
    await flush();
    const press = async () => {
      const box = q('.hw-account-delete');
      const word = box.querySelector('input')!;
      word.value = 'DELETE';
      word.dispatchEvent(new Event('input'));
      box.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      const said = box.querySelector('[role="status"]')!;
      await vi.waitFor(() => expect(said.textContent).not.toMatch(/^(Deleting\.\.\.)?$/));
      return said.textContent;
    };
    // Another tab signed B in; this page was not told.
    session = B.id;
    expect(await press()).toBe(SIGN_IN_CHANGED);
    expect(asked).toEqual([]);
    // The same press with A's own session goes out, for A; once the page shows B, for B.
    session = A.id;
    expect(await press()).toBe('Not now.');
    session = B.id;
    link.emit(B);
    await flush();
    expect(await press()).toBe('Not now.');
    expect(asked).toEqual([
      { confirm: 'DELETE', expectedUserId: A.id },
      { confirm: 'DELETE', expectedUserId: B.id },
    ]);
  });

  it('R5.1-6: when the sign-out comes after the callback, the signed-out page it draws says the message; a later visit does not', async () => {
    let done!: (message: string) => void;
    link.deleteControl = (onDeleted: (m: string) => void) => {
      done = onDeleted;
      return document.createElement('details');
    };
    open('#/data', A);
    await flush();
    done('Your account is deleted.');
    link.emit(null);
    await flush();
    expect(q('[data-testid="data-status"]').textContent).toBe('Your account is deleted.');
    go('#/data');
    expect(q('[data-testid="data-status"]').textContent).toBe('');
    // A deletion whose sign-out never reaches this page, and a page left meanwhile: nothing is said later.
    link.emit(A);
    await flush();
    done('Your account is deleted.');
    go('#/cases');
    link.emit(B);
    await flush();
    link.emit(null);
    await flush();
    go('#/data');
    expect(q('[data-testid="data-status"]').textContent).toBe('');
  });
});

describe('AC-37 #/admin', () => {
  it('signed out: "This page is for HintWise admins", and no admin call', async () => {
    open('#/admin', null);
    await flush();
    expect(q('h1').textContent).toBe('Admin');
    expect(q('[data-testid="admin-state"]').textContent).toBe('This page is for HintWise admins');
    expect(link.adminCalls).toBe(0);
  });

  it('a person who is not an admin: the same words, and nobody\'s data', async () => {
    link.people = [{ user_id: B.id, email: 'b@example.com', name: 'Bee', first_seen: '2026-12-27T09:00:00Z', last_seen: '2026-12-27T10:00:00Z', solved: 2 }];
    open('#/admin', A);
    expect(q('[data-testid="admin-state"]').textContent).toBe('Loading the people who signed in...');
    await flush();
    expect(q('[data-testid="admin-state"]').textContent).toBe('This page is for HintWise admins');
    expect(text()).not.toContain('b@example.com');
  });

  it('an admin: loading, then the people, newest first as the function returns them; empty; an error with "Try again"', async () => {
    link.admins.add(A.id);
    link.people = [
      { user_id: B.id, email: 'b@example.com', name: null, first_seen: '2026-12-27T10:05:00Z', last_seen: '2026-12-27T11:00:00Z', solved: 0 },
      { user_id: A.id, email: 'a@example.com', name: 'Ay', first_seen: '2026-12-26T09:00:00Z', last_seen: '2026-12-27T10:00:00Z', solved: 3 },
    ];
    let release!: () => void;
    link.adminHold = new Promise((r) => (release = r));
    open('#/admin', A);
    await flush();
    expect(q('[data-testid="admin-state"]').textContent).toBe('Loading the people who signed in...');
    release();
    link.adminHold = null;
    await flush();
    expect(q('[data-testid="admin-count"]').textContent).toBe('2 people');
    expect([...main().querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Email', 'Name', 'First seen', 'Last seen', 'Cases solved']);
    expect([...main().querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent))).toEqual([
      ['b@example.com', '', '2026-12-27 10:05 UTC', '2026-12-27 11:00 UTC', '0'],
      ['a@example.com', 'Ay', '2026-12-26 09:00 UTC', '2026-12-27 10:00 UTC', '3'],
    ]);
    link.people = [];
    go('#/admin');
    await flush();
    expect(q('[data-testid="admin-state"]').textContent).toBe('Nobody has signed in yet');
    link.failAdmin = true;
    go('#/admin');
    await flush();
    expect(q('[data-testid="admin-state"]').textContent).toBe('Could not load the list. Try again');
    link.failAdmin = false;
    button('Try again').click();
    await flush();
    expect(q('[data-testid="admin-state"]').textContent).toBe('Nobody has signed in yet');
    expect(shownTime('not a time')).toBe('not a time');
  });

  it('A signs out and B signs in: the admin list leaves the page; an answer for A that comes late is not drawn', async () => {
    link.admins.add(A.id);
    link.people = [{ user_id: A.id, email: 'a@example.com', name: null, first_seen: '2026-12-26T09:00:00Z', last_seen: '2026-12-27T10:00:00Z', solved: 0 }];
    open('#/admin', A);
    await flush();
    expect(text()).toContain('a@example.com');
    let release!: () => void;
    link.adminHold = new Promise((r) => (release = r));
    link.emit(null);
    await flush();
    expect(text()).not.toContain('a@example.com');
    link.emit(B);
    release();
    await flush();
    expect(text()).not.toContain('a@example.com');
    expect(q('[data-testid="admin-state"]').textContent).toBe('This page is for HintWise admins');
  });
});

describe('AC-34 a change of person on the page', () => {
  it('the case list is drawn again with only the new person\'s records', async () => {
    link.rows.set(A.id, new Map([['07', { case_id: '07', lines: 2, tries: 1, solved_at: 'x' }]]));
    open('#/cases', A);
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 1 of 24');
    link.emit(null);
    link.emit(B);
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
  });

  it('the make page keeps the notebook unless the change cleared it', async () => {
    open('#/make', null);
    await flush();
    const box = () => q<HTMLTextAreaElement>('[data-testid="notebook-box"]');
    box().value = 'Owls hunt at night.';
    box().dispatchEvent(new Event('input'));
    link.emit(A);
    await flush();
    expect(box().value).toBe('Owls hunt at night.');
    account.signOutPressed();
    link.emit(null);
    await flush();
    expect(box().value).toBe('');
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('a friend\'s case and the not-found page stay as they are', async () => {
    open('#/nowhere', null);
    await flush();
    const h = q('h1');
    link.emit(A);
    await flush();
    expect(q('h1')).toBe(h);
  });
});

describe('R5.1-1 the sign-in module does not load', () => {
  /** Opens `hash` with a stored session, and the module failing once; "Try again" then brings it. */
  function failOnce(hash: string) {
    open(hash, A, { attach: false });
    account.linkFailed(() => account.attach(link));
  }

  it('the home page: case 01 with "Could not load your progress." and "Try again", which loads it and shows the first unsolved case', async () => {
    link.rows.set(A.id, new Map([['01', { case_id: '01', lines: 1, tries: 1, solved_at: 'x' }]]));
    failOnce('#/');
    expect(q('.case-label').textContent).toBe('Case 1');
    expect(q('[data-testid="case-note"]').textContent).toBe('Could not load your progress. Try again');
    button('Try again').click();
    expect(q('[data-testid="account-state"]').textContent).toBe('Loading your cases...');
    await flush();
    expect(q('.case-label').textContent).toBe('Case 2');
  });

  it('the case list, #/data and #/admin say so with "Try again"', async () => {
    link.rows.set(A.id, new Map([['07', { case_id: '07', lines: 2, tries: 1, solved_at: 'x' }]]));
    failOnce('#/cases');
    expect(q('[data-testid="account-state"]').textContent).toBe('Could not load your progress. Try again');
    button('Try again').click();
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 1 of 24');
    failOnce('#/data');
    expect(q('[data-testid="account-state"]').textContent).toBe('Could not load your progress. Try again');
    expect([...q('[data-testid="kept"]').querySelectorAll('p')]).toHaveLength(7);
    button('Try again').click();
    await flush();
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 1');
    open('#/admin', A, { attach: false });
    expect(q('[data-testid="admin-state"]').textContent).toBe('Loading the people who signed in...');
    account.linkFailed(() => account.attach(link));
    expect(q('[data-testid="admin-state"]').textContent).toBe('Could not load the list. Try again');
    expect(link.adminCalls).toBe(0);
    button('Try again').click();
    expect(q('[data-testid="admin-state"]').textContent).toBe('Loading the people who signed in...');
    await flush();
    expect(link.adminCalls).toBe(1);
    expect(q('[data-testid="admin-state"]').textContent).toBe('This page is for HintWise admins');
  });

  it('a case solved while it fails says "Not saved to your account."; its "Try again" loads the module and saves the case', async () => {
    open('#/case/01', A, { attach: false });
    let fail = true;
    const attach = () => {
      if (fail) account.linkFailed(attach);
      else account.attach(link);
    };
    solveCase01();
    account.linkFailed(attach);
    await flush();
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
    expect(q('[data-testid="save-status"]').textContent).toBe('Not saved to your account. Try again');
    // Still failing: the message stays, and now says to reload (R5.2-3).
    button('Try again', q('[data-testid="save-status"]')).click();
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe('Not saved to your account. If this keeps happening, reload the page. Try again');
    fail = false;
    button('Try again', q('[data-testid="save-status"]')).click();
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });
});

describe('R5.2-2 the home page\'s error state: a solve there brings the sign-in module', () => {
  /** Home with a stored session, the module failing once; a solve's own retry then brings it. */
  function homeFailed() {
    open('#/', A, { attach: false });
    account.linkFailed(() => account.attach(link));
    expect(q('[data-testid="case-note"]').textContent).toBe('Could not load your progress. Try again');
  }

  it('a save that fails: the same case view keeps its result and says "Not saved to your account."; the error line goes', async () => {
    homeFailed();
    const label = q('.case-label');
    link.recordAnswer = () => ({ ok: false, invalid: false });
    solveCase01();
    await flush();
    expect(account.signedIn()).toBe(true);
    expect(q('.case-label')).toBe(label);
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
    expect(q('[data-testid="save-status"]').textContent).toBe('Not saved to your account. Try again');
    expect(main().querySelector('[data-testid="case-note"]')).toBeNull();
    // Its "Try again" saves it.
    link.recordAnswer = null;
    button('Try again', q('[data-testid="save-status"]')).click();
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
  });

  it('a save that succeeds: the result stays on screen, not case 01 drawn fresh', async () => {
    homeFailed();
    solveCase01();
    await flush();
    expect(q('.case-label').textContent).toBe('Case 1');
    expect(q<HTMLElement>('section.result').hidden).toBe(false);
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
  });

  it('nearest cases: "Try again" on the error line still shows the loading box, then the first unsolved case; a later change of person draws the page again', async () => {
    link.rows.set(B.id, new Map([['01', { case_id: '01', lines: 1, tries: 1, solved_at: 'x' }]]));
    homeFailed();
    solveCase01();
    await flush();
    const label = q('.case-label');
    link.emit(null);
    link.emit(B);
    await flush();
    expect(q('.case-label')).not.toBe(label);
    expect(q('.case-label').textContent).toBe('Case 2');
    expect(q<HTMLElement>('section.result').hidden).toBe(true);
    // The error line's own "Try again": the box, then the first unsolved case (R5.1-1 is unchanged).
    homeFailed();
    button('Try again').click();
    expect(q('[data-testid="account-state"]').textContent).toBe('Loading your cases...');
    await flush();
    // A saved case 01 earlier in this test.
    expect(q('.case-label').textContent).toBe('Case 2');
    expect(main().querySelector('[data-testid="case-note"]')).toBeNull();
  });

  it('the focus on the error line\'s "Try again" when the module arrives goes to the heading', async () => {
    homeFailed();
    solveCase01();
    button('Try again').focus();
    await flush();
    expect(main().querySelector('[data-testid="case-note"]')).toBeNull();
    expect(document.activeElement).toBe(q('h1'));
  });
});

describe('R5.2-3 the sign-in module fails again after "Try again": the page says to reload', () => {
  const reload = 'If this keeps happening, reload the page.';

  it('the case list, #/data, #/admin and the home page: AC-33\'s words at the first failure; after a failed "Try again", to reload too', async () => {
    for (const [hash, id, first] of [
      ['#/cases', 'account-state', 'Could not load your progress.'],
      ['#/data', 'account-state', 'Could not load your progress.'],
      ['#/admin', 'admin-state', 'Could not load the list.'],
      ['#/', 'case-note', 'Could not load your progress.'],
    ] as const) {
      open(hash, A, { attach: false });
      let fail = true;
      const again = () => (fail ? account.linkFailed(again) : account.attach(link));
      account.linkFailed(again);
      expect(q(`[data-testid="${id}"]`).textContent, hash).toBe(`${first} Try again`);
      button('Try again').click();
      expect(q(`[data-testid="${id}"]`).textContent, hash).toBe(`${first} ${reload} Try again`);
      // "Try again" still loads it, and a module that arrives clears the line.
      fail = false;
      button('Try again').click();
      await flush();
      expect(account.signedIn(), hash).toBe(true);
      expect(text(), hash).not.toContain(reload);
    }
  });

  it('a solve whose own retry fails says to reload; nearest case: a save that fails once the module is there does not', async () => {
    open('#/case/01', A, { attach: false });
    let fail = true;
    const again = () => (fail ? account.linkFailed(again) : account.attach(link));
    account.linkFailed(again);
    solveCase01();
    await flush();
    expect(q('[data-testid="save-status"]').textContent).toBe(`Not saved to your account. ${reload} Try again`);
    fail = false;
    link.recordAnswer = () => ({ ok: false, invalid: false });
    button('Try again', q('[data-testid="save-status"]')).click();
    await flush();
    expect(account.signedIn()).toBe(true);
    expect(q('[data-testid="save-status"]').textContent).toBe('Not saved to your account. Try again');
  });

  it('another form: a page that knew it was signed out is not told to reload', () => {
    open('#/cases', null);
    account.linkFailed(() => {});
    account.linkFailed(() => {});
    expect(account.reloadAdvised()).toBe(false);
    expect(text()).not.toContain(reload);
  });
});
