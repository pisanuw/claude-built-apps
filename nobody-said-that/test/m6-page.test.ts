// @vitest-environment jsdom
/**
 * Milestone 6's pages under jsdom: `#/how` (AC-38), P-1 to P-7 in CR-13's words on `#/how` and `#/data` (AC-36,
 * AC-38), the game's events (AC-39), every account screen's empty, loading and error words (AC-43) and the top bar when
 * the sign-in module does not load, "Delete my account" before and after the platform's redeploy (AC-55), guest records
 * not saved after "Yes" (AC-57), "Try again" under "Not saved to your account." (AC-58), and only the book's case ids
 * counted (R1.T-2). What needs a browser's layout and focus rules is in e2e/m6*.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_STATES, ADMIN_TEXT, DELETE_NOTICE, HOW_TEXT, PRIVACY, SIGNIN_FAILED, UNSAVED_TEXT } from '../src/core/messages';
import { PROGRESS_KEY } from '../src/core/progress';
import { encodeNotebook } from '../src/core/link';
import { resetSupabase } from '../src/lib/supabase';
import { DELETE_ACCOUNT_WORKS, deleteNotice, replaceDeleteControls, startSignIn } from '../src/signin';
import { Account, connectSignIn, type AuthLink } from '../src/ui/account';
import { solvedInBook } from '../src/ui/admin-view';
import { startApp } from '../src/ui/app';
import { counted, exampleSteps } from '../src/ui/how-view';
import { localKey } from '../src/ui/progress-store';
import { caseProp, track } from '../src/ui/track';
import { A, B, FakeLink, flush } from './fake-link';
import { SPEC_PRIVACY } from './spec-privacy';

const html = readFileSync('index.html', 'utf8');
let stop: () => void = () => {};
let link: FakeLink;
let account: Account;

const main = () => document.getElementById('app') as HTMLElement;
const q = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = main()) => root.querySelector<T>(s)!;
const button = (name: string, root: ParentNode = main()) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
const text = (root: Element = main()) => (root.textContent ?? '').replace(/\s+/g, ' ');
/** Each paragraph's text, joined with a space: what a reader meets, one block after another. */
const blocks = (root: Element) => [...root.querySelectorAll('p')].map((p) => (p.textContent ?? '').trim()).join(' ');
const note = () => document.getElementById('account-note') as HTMLElement;

function open(hash: string, person: typeof A | null, opts: { known?: boolean; attach?: boolean } = {}) {
  stop();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  history.replaceState(null, '', hash);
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
  Element.prototype.scrollIntoView = vi.fn();
  link = new FakeLink();
});
afterEach(() => {
  stop();
  stop = () => {};
  document.body.replaceChildren();
  delete (window as unknown as { hintwise?: unknown }).hintwise;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetSupabase();
});

describe('AC-38 #/how', () => {
  it('explains the rule with the Penguins and holds the three sentences word for word', () => {
    open('#/how', null);
    expect(q('h1').textContent).toBe('How it works');
    const t = text();
    expect(t).toContain('This AI looks at its last two words and picks the word that came after them most often in its notebook.');
    expect(t).toContain('Large chatbots are far bigger and built differently.');
    expect(t).toContain('They too are built to produce likely words, and likely is not the same as checked.');
    expect([...q('[data-testid="how-lines"]').querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Penguins are birds that swim.',
      'Owls are birds that fly at night.',
      'Swifts are birds that fly for months.',
      'Penguins lay eggs.',
    ]);
    // Written out from the spec's Penguins (AC-14's counts), not from the code that draws them.
    expect([...q('[data-testid="how-steps"]').querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'After "Penguins are" it counted "birds" 1 time, so it wrote "birds".',
      'After "are birds" it counted "that" 3 times, so it wrote "that".',
      'After "birds that" it counted "fly" 2 times and "swim" 1 time, so it wrote "fly".',
      'After "that fly" it counted "at" 1 time and "for" 1 time, so it wrote "at". A tie: the line higher up wins.',
      'After "fly at" it counted "night" 1 time, so it wrote "night".',
      'After "at night" it counted the end of a line 1 time, so it stopped.',
    ]);
    expect(q('[data-testid="how-said"]').textContent).toBe('So it said "Penguins are birds that fly at night." Every step came from a true line, and the sentence is false.');
    expect(exampleSteps().sentence).toBe('Penguins are birds that fly at night.');
    expect(t).not.toMatch(/no tracking|nothing is sent anywhere/i);
    expect(q('a.button-link').getAttribute('href')).toBe('#/case/01');
  });

  it('a step with three candidates lists them with commas', () => {
    const step = { context: ['a', 'b'], candidates: [{ word: 'x', count: 2, lines: [1] }, { word: 'y', count: 1, lines: [2] }, { word: null, count: 1, lines: [3] }], chosen: { word: 'x', count: 2, lines: [1] }, tie: false, cut: false };
    expect(counted(step)).toBe('"x" 2 times, "y" 1 time and the end of a line 1 time');
  });

  it('its privacy part holds P-1 to P-7 of SPEC section 5 word for word, in CR-13\'s words; and so does #/data, signed in and out', async () => {
    expect([...PRIVACY]).toEqual([...SPEC_PRIVACY]);
    open('#/how', null);
    const kept = () => [...q('[data-testid="kept"]').querySelectorAll('p')].map((p) => p.textContent);
    expect(q('[data-testid="kept"] h2').textContent).toBe(HOW_TEXT.privacyHeading);
    expect(kept().slice(0, 7)).toEqual([...SPEC_PRIVACY]);
    expect(SPEC_PRIVACY[0]).toContain('If you sign in, this browser also keeps your sign-in, with your email address and name, until you press Sign out');
    expect(SPEC_PRIVACY[6]).toMatch(/or clear the cases this browser holds there\.$/);
    go('#/data');
    expect(kept()).toEqual([...SPEC_PRIVACY]);
    open('#/data', A);
    await flush();
    expect(kept()).toEqual([...SPEC_PRIVACY]);
  });

  it('the top bar links to it, marked as the page on screen', () => {
    open('#/how', null);
    const a = document.querySelector<HTMLAnchorElement>('header .top-links a[href="#/how"]')!;
    expect(a.textContent).toBe('How it works');
    expect(a.getAttribute('aria-current')).toBe('page');
  });
});

describe('AC-39 the game\'s events', () => {
  const calls: [string, Record<string, unknown>][] = [];
  const spy = () => {
    calls.length = 0;
    (window as unknown as { hintwise: unknown }).hintwise = { track: (name: string, props: Record<string, unknown>) => calls.push([name, props]) };
  };
  afterEach(() => {
    for (const k of ['share', 'clipboard']) delete (navigator as unknown as Record<string, unknown>)[k];
  });

  it('a case opened, retrained, solved and shared; a link made and opened: the six names, with props only from case and perfect', async () => {
    spy();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true, writable: true });
    open('#/case/01', null);
    expect(calls).toEqual([['case_opened', { case: '01' }]]);
    q<HTMLButtonElement>('button.line[data-line="3"]').click();
    q<HTMLButtonElement>('button.line[data-line="2"]').click();
    button('Retrain').click();
    expect(calls.slice(1)).toEqual([
      ['retrained', { case: '01' }],
      ['solved', { case: '01', perfect: false }],
    ]);
    button('Start over').click();
    solveCase01();
    expect(calls.slice(3)).toEqual([
      ['retrained', { case: '01' }],
      ['solved', { case: '01', perfect: true }],
    ]);
    // An unavailable "Retrain" is no retrain.
    button('Retrain').click();
    expect(calls).toHaveLength(5);
    button('Send to a friend').click();
    await flush();
    expect(calls[5]).toEqual(['shared', { case: '01' }]);

    go('#/make');
    button('Show me an example').click();
    q<HTMLButtonElement>('button.untold-item').click();
    button('Make a link').click();
    await flush();
    expect(calls[6]).toEqual(['link_made', { case: 'own' }]);

    const lines = ['Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins are birds that swim.'];
    go(`#/p/${encodeNotebook('Penguins are', lines)}`);
    expect(calls[7]).toEqual(['link_opened', { case: 'own' }]);
    q<HTMLButtonElement>('button.line[data-line="1"]').click();
    q<HTMLButtonElement>('button.line[data-line="2"]').click();
    button('Retrain').click();
    expect(calls.slice(8)).toEqual([
      ['retrained', { case: 'own' }],
      ['solved', { case: 'own', perfect: true }],
    ]);
    // A broken link sends nothing.
    go('#/p/broken');
    expect(calls).toHaveLength(10);

    // Never anything but `case` and `perfect`, never a word of a line.
    for (const [, props] of calls) {
      expect(Object.keys(props).every((k) => k === 'case' || k === 'perfect')).toBe(true);
      expect(String(props.case)).toMatch(/^(\d{2}|own)$/);
    }
    expect(JSON.stringify(calls)).not.toMatch(/penguin|owl|swift|bird|fly/i);
  });

  it('a case drawn again for another person is not opened again; the home page sends one case_opened once its case is drawn', async () => {
    spy();
    open('#/', A, { known: false, attach: false });
    expect(calls).toEqual([]);
    account.attach(link);
    await flush();
    expect(calls).toEqual([['case_opened', { case: '01' }]]);
    go('#/case/07');
    link.emit(null);
    await flush();
    expect(calls).toEqual([
      ['case_opened', { case: '01' }],
      ['case_opened', { case: '07' }],
    ]);
  });

  it('without the analytics script nothing is sent, and a tracker that throws does not break the game', () => {
    expect(() => track(window, 'solved', { case: '01', perfect: true })).not.toThrow();
    (window as unknown as { hintwise: unknown }).hintwise = {
      track: () => {
        throw new Error('blocked');
      },
    };
    open('#/case/01', null);
    solveCase01();
    expect(q('[data-testid="result-line"]').textContent).toMatch(/^You crossed out 1\./);
    expect(caseProp('07')).toBe('07');
    expect(caseProp(undefined)).toBe('own');
    expect(caseProp('<b>')).toBe('own');
  });
});

describe('R6.1-1 events made while the page loads, before the deploy\'s script has defined the tracker', () => {
  const calls: [string, Record<string, unknown>][] = [];
  /** The deploy's script runs: it defines the tracker (after the page's module, as `<script defer>` does). */
  const scriptRuns = () => {
    (window as unknown as { hintwise: unknown }).hintwise = { track: (name: string, props: Record<string, unknown>) => calls.push([name, props]) };
  };
  const loading = () => Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
  const loaded = () => delete (document as unknown as { readyState?: string }).readyState;
  const parsed = () => document.dispatchEvent(new Event('DOMContentLoaded'));
  const onload = () => window.dispatchEvent(new Event('load'));
  beforeEach(() => {
    calls.length = 0;
    loading();
  });
  afterEach(() => {
    delete (window as unknown as { hintwise?: unknown }).hintwise;
    parsed();
    onload();
    loaded();
  });

  it('the first case of a page load is kept, and sent once when the deferred scripts have run', () => {
    open('#/case/07', null);
    expect(q('h1').textContent).toBe('Nobody said that.');
    scriptRuns();
    expect(calls).toEqual([]);
    parsed();
    expect(calls).toEqual([['case_opened', { case: '07' }]]);
    onload();
    parsed();
    expect(calls).toHaveLength(1);
  });

  it('the home page\'s case, and a friend\'s link (link_opened, no case_opened), the same; a broken link sends nothing', () => {
    open('#/', null);
    scriptRuns();
    parsed();
    expect(calls).toEqual([['case_opened', { case: '01' }]]);
    delete (window as unknown as { hintwise?: unknown }).hintwise;
    onload();
    calls.length = 0;

    open(`#/p/${encodeNotebook('Penguins are', ['Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins are birds that swim.'])}`, null);
    scriptRuns();
    parsed();
    expect(calls).toEqual([['link_opened', { case: 'own' }]]);
    delete (window as unknown as { hintwise?: unknown }).hintwise;
    onload();
    calls.length = 0;

    open('#/p/broken', null);
    scriptRuns();
    parsed();
    expect(calls).toEqual([]);
  });

  it('once the tracker is there, a hash change is sent at once, once; and an event made during the load reaches a tracker that only load finds', () => {
    open('#/case/01', null);
    scriptRuns();
    onload();
    expect(calls).toEqual([['case_opened', { case: '01' }]]);
    loaded();
    go('#/case/02');
    expect(calls).toEqual([
      ['case_opened', { case: '01' }],
      ['case_opened', { case: '02' }],
    ]);
    parsed();
    onload();
    expect(calls).toHaveLength(2);
  });

  it('a page without the script keeps nothing: what was made during the load is dropped, and after the load nothing is held', () => {
    open('#/case/01', null);
    parsed();
    scriptRuns();
    onload();
    expect(calls).toEqual([]);
    delete (window as unknown as { hintwise?: unknown }).hintwise;
    loaded();
    track(window, 'case_opened', { case: '03' });
    scriptRuns();
    parsed();
    onload();
    expect(calls).toEqual([]);
  });

  it('an event that waits keeps only case and perfect, like one sent at once', () => {
    track(window, 'solved', { case: 'line text', perfect: true });
    scriptRuns();
    parsed();
    expect(calls).toEqual([['solved', { case: 'own', perfect: true }]]);
  });
});

describe('AC-43 every screen that reads account data has its empty, loading and error states in plain words', () => {
  it('the list in messages.ts: four screens, three states each, plain sentences', () => {
    expect(Object.keys(ACCOUNT_STATES)).toEqual(['home', 'cases', 'data', 'admin']);
    for (const [screen, states] of Object.entries(ACCOUNT_STATES)) {
      expect(Object.keys(states), screen).toEqual(['empty', 'loading', 'error']);
      for (const words of Object.values(states)) expect(words, screen).toMatch(/^[A-Z][A-Za-z0-9 ,.:']+$/);
    }
  });

  const held = () => {
    let release!: () => void;
    const p = new Promise<void>((r) => (release = r));
    const solves = link.api.solves;
    link.api.solves = async (user) => (await p, solves(user));
    return () => release();
  };

  for (const screen of ['home', 'cases', 'data'] as const) {
    const hash = screen === 'home' ? '#/' : `#/${screen}`;
    it(`${screen}: each state shows its words`, async () => {
      const release = held();
      open(hash, A);
      await flush();
      expect(text()).toContain(ACCOUNT_STATES[screen].loading);
      release();
      await flush();
      expect(text()).toContain(ACCOUNT_STATES[screen].empty);
      link.failReads = true;
      open(hash, A);
      await flush();
      expect(text()).toContain(ACCOUNT_STATES[screen].error);
      expect(button('Try again')).toBeTruthy();
    });
  }

  it('admin: each state shows its words', async () => {
    link.admins.add(A.id);
    let release!: () => void;
    link.adminHold = new Promise<void>((r) => (release = r));
    open('#/admin', A);
    await flush();
    expect(text()).toContain(ACCOUNT_STATES.admin.loading);
    release();
    await flush();
    expect(text()).toContain(ACCOUNT_STATES.admin.empty);
    link.adminHold = null;
    link.failAdmin = true;
    open('#/admin', A);
    await flush();
    expect(text()).toContain(ACCOUNT_STATES.admin.error);
  });

  it('the sign-in module does not load: the top bar says so with "Try again", unavailable while it loads again; then the buttons', async () => {
    open('#/case/01', null, { attach: false });
    const slot = document.getElementById('signin') as HTMLElement;
    let fail = true;
    let release!: () => void;
    let gate: Promise<void> = Promise.resolve();
    const load = vi.fn(async () => {
      await gate;
      if (fail) throw new Error('chunk lost');
      return { startSignIn: (s: HTMLElement): AuthLink => (s.replaceChildren(Object.assign(document.createElement('button'), { textContent: 'Sign in with Google' })), link) };
    });
    connectSignIn(account, load, slot);
    await flush();
    expect(text(slot)).toBe(`${SIGNIN_FAILED} Try again`);
    const again = button('Try again', slot);
    again.focus();
    gate = new Promise<void>((r) => (release = r));
    again.click();
    expect(again.getAttribute('aria-disabled')).toBe('true');
    expect(again.hasAttribute('disabled')).toBe(false);
    again.click();
    expect(load).toHaveBeenCalledTimes(2);
    release();
    await flush();
    // Failed again: the same button, available, still focused.
    expect(again.isConnected).toBe(true);
    expect(again.hasAttribute('aria-disabled')).toBe(false);
    expect(document.activeElement).toBe(again);
    fail = false;
    again.click();
    await flush();
    expect(load).toHaveBeenCalledTimes(3);
    expect(slot.querySelector('[data-testid="signin-failed"]')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Sign in with Google');
    // The game played on meanwhile.
    solveCase01();
    expect(q('[data-testid="result-line"]').textContent).toMatch(/^You crossed out 1\./);
  });

  it('R6.1-2 (a): when the template draws its buttons only once the library answers, the focus still moves from "Try again" to the first of them', async () => {
    open('#/case/01', null, { attach: false });
    const slot = document.getElementById('signin') as HTMLElement;
    let fail = true;
    let answer!: () => void;
    // As the template: `startSignIn` returns at once, and the buttons are drawn when the library first answers.
    const draw = (s: HTMLElement) => s.replaceChildren(...['Sign in with Google', 'Email code'].map((t) => Object.assign(document.createElement('button'), { textContent: t })));
    // The template draws at the library's first answer, and again at its second (getSession, then the first event).
    const load = vi.fn(async () => {
      if (fail) throw new Error('chunk lost');
      return {
        startSignIn: (s: HTMLElement): AuthLink => {
          void new Promise<void>((r) => (answer = r)).then(async () => {
            draw(s);
            await flush();
            draw(s);
          });
          return link;
        },
      };
    });
    connectSignIn(account, load, slot);
    await flush();
    const again = button('Try again', slot);
    again.focus();
    fail = false;
    again.click();
    await flush();
    // Loaded, not drawn yet: the focus stays where it was.
    expect(document.activeElement).toBe(again);
    answer();
    await flush();
    await flush();
    expect(document.activeElement?.textContent).toBe('Sign in with Google');
    expect(slot.contains(document.activeElement)).toBe(true);
  });

  it('R6.1-2 (a), the nearest case: a person who moved the focus elsewhere meanwhile keeps it there', async () => {
    open('#/case/01', null, { attach: false });
    const slot = document.getElementById('signin') as HTMLElement;
    let fail = true;
    let answer!: () => void;
    const load = vi.fn(async () => {
      if (fail) throw new Error('chunk lost');
      return {
        startSignIn: (s: HTMLElement): AuthLink => {
          void new Promise<void>((r) => (answer = r)).then(() => s.replaceChildren(Object.assign(document.createElement('button'), { textContent: 'Sign in with Google' })));
          return link;
        },
      };
    });
    connectSignIn(account, load, slot);
    await flush();
    button('Try again', slot).focus();
    fail = false;
    button('Try again', slot).click();
    await flush();
    const line = q<HTMLButtonElement>('button.line[data-line="1"]');
    line.focus();
    answer();
    await flush();
    expect(document.activeElement).toBe(line);
  });

  it('with a stored session, the pages\' "Try again" and the bar\'s load the module the same way', async () => {
    open('#/cases', A, { known: false, attach: false });
    const slot = document.getElementById('signin') as HTMLElement;
    let fail = true;
    const load = vi.fn(async () => {
      if (fail) throw new Error('chunk lost');
      return { startSignIn: (): AuthLink => link };
    });
    connectSignIn(account, load, slot);
    await flush();
    expect(text()).toContain('Could not load your progress.');
    expect(text(slot)).toContain(SIGNIN_FAILED);
    button('Try again', slot).click();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Could not load your progress. If this keeps happening, reload the page.');
    fail = false;
    button('Try again').click();
    await flush();
    expect(load).toHaveBeenCalledTimes(3);
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
  });
});

describe('AC-55 "Delete my account" before and after the platform\'s redeploy', () => {
  it('the switch is one line of src/release.ts, and the page\'s default follows it: the notice while false, the control once true (D-77, R6.1-4)', () => {
    const line = /^export const DELETE_ACCOUNT_WORKS = (true|false);$/m.exec(readFileSync('src/release.ts', 'utf8'));
    expect(line?.[1]).toBe(String(DELETE_ACCOUNT_WORKS));
    const shipped = startSignIn(document.createElement('div')).deleteControl(() => undefined, A.id);
    expect(shipped.getAttribute('data-testid') === 'delete-notice').toBe(!DELETE_ACCOUNT_WORKS);
    expect(shipped.classList.contains('hw-account-delete')).toBe(DELETE_ACCOUNT_WORKS);
  });

  it('the notice: the title and the sentence, the address a mail link, no box or button', () => {
    const n = deleteNotice();
    expect(blocks(n)).toBe(`${DELETE_NOTICE.title} ${DELETE_NOTICE.text}`);
    expect(DELETE_NOTICE.text).toBe('Deleting your account does not work in this app yet. You can delete it from another HintWise app, which also removes what this app keeps, or email support@hintwise.org.');
    expect(n.querySelector('a')!.getAttribute('href')).toBe('mailto:support@hintwise.org');
    expect(n.querySelectorAll('input, button, form')).toHaveLength(0);
  });

  it('the panel\'s own control is swapped for the notice whenever the panel draws it, and only while the observer runs', async () => {
    const slot = document.createElement('div');
    document.body.append(slot);
    const first = Object.assign(document.createElement('details'), { className: 'hw-account-delete' });
    slot.append(first);
    const off = replaceDeleteControls(slot);
    expect(slot.querySelector('.hw-account-delete')).toBeNull();
    expect(slot.querySelector('[data-testid="delete-notice"]')).not.toBeNull();
    const panel = document.createElement('div');
    panel.append(Object.assign(document.createElement('details'), { className: 'hw-account-delete' }));
    slot.replaceChildren(panel);
    await flush();
    expect(slot.querySelector('.hw-account-delete')).toBeNull();
    off();
    slot.append(Object.assign(document.createElement('details'), { className: 'hw-account-delete' }));
    await flush();
    expect(slot.querySelector('.hw-account-delete')).not.toBeNull();
  });

  /** A signed-in page with the real client: a session in storage, the user answered, delete-account as `deleteAnswer` says. */
  async function signedInSlot(deleteWorks: boolean, deleteAnswer: () => Response) {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const user = { id: A.id, email: A.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
    localStorage.setItem('sb-auth-auth-token', JSON.stringify({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: A.id, exp })}.c2ln`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user }));
    const requests: string[] = [];
    const asked: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push(String(url));
        if (String(url).includes('/functions/v1/delete-account')) {
          asked.push(JSON.parse(String(init?.body)));
          return deleteAnswer();
        }
        return new Response(JSON.stringify(String(url).includes('/auth/v1/user') ? user : null), { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );
    const slot = document.createElement('div');
    document.body.append(slot);
    const link = startSignIn(slot, deleteWorks);
    await vi.waitFor(() => expect(slot.querySelector('.hw-signin-person')).not.toBeNull());
    return { slot, link, requests, asked };
  }

  it('(a) before the redeploy, with a delete request that would be refused: the panel and #/data show the notice, and no request is made', async () => {
    const { slot, link: live, requests } = await signedInSlot(false, () => new Response('Forbidden', { status: 403 }));
    (slot.querySelector('.hw-signin-person') as HTMLButtonElement).click();
    await flush();
    const panel = slot.querySelector('.hw-signin-panel') as HTMLElement;
    expect(panel.querySelector('.hw-account-delete')).toBeNull();
    expect(blocks(panel)).toContain(`${DELETE_NOTICE.title} ${DELETE_NOTICE.text}`);
    expect(panel.querySelectorAll('[data-testid="delete-notice"] input, [data-testid="delete-notice"] button')).toHaveLength(0);
    const onPage = live.deleteControl(() => undefined, A.id);
    expect(onPage.getAttribute('data-testid')).toBe('delete-notice');
    expect(onPage.querySelectorAll('input, button, form')).toHaveLength(0);
    expect(requests.filter((u) => u.includes('delete-account'))).toEqual([]);
    expect(text(slot)).not.toContain('Check your connection');
  });

  it('(b) after it: both places offer the working control, a confirmed press sends the request, and the notice is nowhere', async () => {
    const { slot, link: live, requests, asked } = await signedInSlot(true, () => new Response(JSON.stringify({ status: 'deleted', message: 'Your account is deleted.' }), { status: 200 }));
    (slot.querySelector('.hw-signin-person') as HTMLButtonElement).click();
    await flush();
    expect(slot.querySelector('[data-testid="delete-notice"]')).toBeNull();
    expect(slot.querySelector('details.hw-account-delete')).not.toBeNull();
    const heard: string[] = [];
    const onPage = live.deleteControl((m) => heard.push(m), A.id);
    document.body.append(onPage);
    expect(onPage.tagName).toBe('DETAILS');
    const input = onPage.querySelector('input') as HTMLInputElement;
    input.value = 'DELETE';
    input.dispatchEvent(new Event('input'));
    onPage.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(heard).toEqual(['Your account is deleted.']));
    expect(requests.filter((u) => u.includes('delete-account'))).toEqual(['https://auth.hintwise.org/functions/v1/delete-account']);
    // For the person it was made for: a request that names nobody deletes nothing.
    expect(asked).toEqual([{ confirm: 'DELETE', expectedUserId: A.id }]);
    expect(slot.querySelector('[data-testid="delete-notice"]')).toBeNull();
  });

  it('#/data signed in shows the notice the link gives, beside the rest of the page', async () => {
    link.deleteControl = () => deleteNotice();
    open('#/data', A);
    await flush();
    expect(text()).toContain(DELETE_NOTICE.text);
    expect(main().querySelectorAll('input')).toHaveLength(0);
  });
});

describe('AC-57 guest records not saved after "Yes"', () => {
  const guest = (ids: string[]) => localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: Object.fromEntries(ids.map((id) => [id, { lines: 1, tries: 2 }])) }));

  it('where the question was: "N cases from this browser are not in your account yet." with the warning and "Try again"; it stays while they are unsaved, and goes once they are saved', async () => {
    guest(['01', '02']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/cases', A);
    await flush();
    button('Yes', note()).click();
    await flush();
    expect(blocks(note())).toBe(`${UNSAVED_TEXT.count(2)} ${UNSAVED_TEXT.warning} Try again`);
    expect(UNSAVED_TEXT.count(2)).toBe('2 cases from this browser are not in your account yet.');
    expect(UNSAVED_TEXT.warning).toBe('If you press Sign out before they are saved, they are deleted.');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
    // "Try again" with a failure again: the message stays; while it sends, the button is unavailable but keeps the focus.
    let release!: () => void;
    link.hold = new Promise<void>((r) => (release = r));
    const again = button('Try again', note());
    again.focus();
    again.click();
    expect(again.getAttribute('aria-disabled')).toBe('true');
    expect(again.hasAttribute('disabled')).toBe(false);
    again.click();
    release();
    await flush();
    expect(link.sent.filter((s) => s.id === '01')).toHaveLength(2);
    expect(text(note())).toContain(UNSAVED_TEXT.count(2));
    expect(again.hasAttribute('aria-disabled')).toBe(false);
    expect(document.activeElement).toBe(again);
    // One saves: the count follows.
    link.hold = null;
    link.recordAnswer = (id) => (id === '02' ? { ok: false, invalid: false } : null);
    again.click();
    await flush();
    expect(text(note())).toContain('1 case from this browser is not in your account yet.');
    link.recordAnswer = null;
    again.click();
    await flush();
    expect(note().textContent).toBe('');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 2 of 24');
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('on a later page load the records still waiting are sent without asking, and a failure says so again; one case in its own words', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '05': { lines: 1, tries: 1 } } } }));
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/cases', A);
    await flush();
    expect(blocks(note())).toBe('1 case from this browser is not in your account yet. If you press Sign out before they are saved, they are deleted. Try again');
    // Another person: nothing of it stays.
    link.emit(null);
    await flush();
    expect(note().textContent).toBe('');
  });

  it('a record refused with 22023 is not counted as waiting; "Delete my progress" ends the message', async () => {
    guest(['01', '02']);
    link.recordAnswer = (id) => (id === '01' ? { ok: false, invalid: true } : { ok: false, invalid: false });
    open('#/data', A);
    await flush();
    button('Yes', note()).click();
    await flush();
    expect(text(note())).toContain(UNSAVED_TEXT.count(1));
    button('Delete my progress').click();
    button('Yes, delete my progress').click();
    await flush();
    expect(note().textContent).toBe('');
  });
});

const guest = (ids: string[]) => localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: Object.fromEntries(ids.map((id) => [id, { lines: 1, tries: 2 }])) }));

describe('R6.1-2 (b), R6.1-3, R6.1-7: AC-57\'s message and the question against a send, "Delete my progress" and a change of person', () => {
  const waiting = (pending: string[], guestIds: string[] = []) =>
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({
        solves: Object.fromEntries(guestIds.map((id) => [id, { lines: 1, tries: 2 }])),
        pending: { user: A.id, solves: Object.fromEntries(pending.map((id) => [id, { lines: 1, tries: 2 }])) },
      }),
    );
  /** Holds "Delete my progress" at the service until the returned function is called; `fail` makes it fail then. */
  const holdDeletion = (fail = false) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const del = link.api.deleteSolves;
    link.api.deleteSolves = async (user) => {
      await held;
      if (fail) throw new Error('down');
      return del(user);
    };
    return release;
  };
  const deleteProgress = () => {
    button('Delete my progress').click();
    button('Yes, delete my progress').click();
  };
  const status = () => q('[data-testid="data-status"]').textContent;

  it('R6.1-2 (b): the question stays the same element while a send of waiting records ends, so the focus stays on "Yes"; when the message takes its place, the focus goes to "Try again"', async () => {
    waiting(['05'], ['07']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    let release!: () => void;
    link.hold = new Promise<void>((r) => (release = r));
    open('#/cases', A);
    await flush();
    const yes = button('Yes', note());
    yes.focus();
    release();
    await flush();
    link.hold = null;
    expect(yes.isConnected).toBe(true);
    expect(document.activeElement).toBe(yes);
    yes.click();
    await flush();
    expect(text(note())).toContain(UNSAVED_TEXT.count(2));
    expect(document.activeElement).toBe(button('Try again', note()));
  });

  it('R6.1-2 (b), the nearest case: a question for another count is drawn anew', async () => {
    guest(['01', '02']);
    open('#/cases', A);
    await flush();
    const first = note().querySelector('[data-testid="merge-question"]');
    expect(text(note())).toContain('2');
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '01': { lines: 1, tries: 2 } } }));
    link.emit(null);
    link.emit(B);
    await flush();
    expect(note().querySelector('[data-testid="merge-question"]')).not.toBe(first);
  });

  it('R6.1-3 (a): while "Delete my progress" runs, the message\'s "Try again" is unavailable and sends nothing, and no case is saved after the deletion', async () => {
    guest(['01', '07']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/data', A);
    await flush();
    button('Yes', note()).click();
    await flush();
    expect(text(note())).toContain(UNSAVED_TEXT.count(2));
    link.recordAnswer = null;
    const release = holdDeletion();
    deleteProgress();
    await flush();
    const again = button('Try again', note());
    expect(again.getAttribute('aria-disabled')).toBe('true');
    const before = link.sent.length;
    again.click();
    account.resend();
    await flush();
    expect(link.sent).toHaveLength(before);
    release();
    await flush();
    expect(status()).toBe('Your progress is deleted.');
    expect(note().textContent).toBe('');
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 0');
    expect(link.rows.get(A.id)?.size ?? 0).toBe(0);
  });

  it('R6.1-3 (a): a record the send saves while "Delete my progress" waits for it is not shown, and the deletion removes it', async () => {
    guest(['01', '07']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/data', A);
    await flush();
    button('Yes', note()).click();
    await flush();
    link.recordAnswer = null;
    let releaseSend!: () => void;
    link.hold = new Promise<void>((r) => (releaseSend = r));
    button('Try again', note()).click();
    const release = holdDeletion();
    deleteProgress();
    await flush();
    releaseSend();
    await flush();
    link.hold = null;
    expect(link.rows.get(A.id)?.has('01')).toBe(true);
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 0');
    release();
    await flush();
    expect(link.rows.get(A.id)?.size ?? 0).toBe(0);
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 0');
  });

  it('R6.1-3 (a): the question\'s "Yes" waits while "Delete my progress" runs, and works once it has ended', async () => {
    guest(['01']);
    open('#/data', A);
    await flush();
    const release = holdDeletion();
    deleteProgress();
    await flush();
    const yes = button('Yes', note());
    expect(yes.getAttribute('aria-disabled')).toBe('true');
    yes.click();
    account.answer(true);
    await flush();
    expect(link.sent).toHaveLength(0);
    expect(account.pendingQuestion()).toEqual({ user: A.id, count: 1 });
    release();
    await flush();
    expect(yes.hasAttribute('aria-disabled')).toBe(false);
    yes.click();
    await flush();
    expect(link.sent.map((x) => x.id)).toEqual(['01']);
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 1');
  });

  it('R6.1-3 (b): a deletion that fails during a send leaves the message with the cases still waiting; one that succeeds ends it', async () => {
    guest(['01', '07']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/data', A);
    await flush();
    button('Yes', note()).click();
    await flush();
    let releaseSend!: () => void;
    link.hold = new Promise<void>((r) => (releaseSend = r));
    button('Try again', note()).click();
    const deleteSolves = link.api.deleteSolves;
    const release = holdDeletion(true);
    deleteProgress();
    await flush();
    releaseSend();
    await flush();
    link.hold = null;
    // The send was cut short by the deletion; the cases still wait.
    expect(text(note())).toContain(UNSAVED_TEXT.count(2));
    release();
    await flush();
    expect(status()).toBe('Could not delete your progress. Try again.');
    expect(text(note())).toContain(UNSAVED_TEXT.count(2));
    expect(Object.keys(JSON.parse(localStorage.getItem(PROGRESS_KEY)!).pending.solves)).toEqual(['01', '07']);
    // Again, and it works: the message goes with the cases.
    link.api.deleteSolves = deleteSolves;
    button('Yes, delete my progress').click();
    await flush();
    expect(note().textContent).toBe('');
  });

  it('R6.1-3 (c): the same person signing in again in one page load sends what still waits, without asking', async () => {
    waiting(['05']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/cases', A);
    await flush();
    expect(text(note())).toContain(UNSAVED_TEXT.count(1));
    // The session ends by itself, not by a "Sign out" press: the case stays in the key.
    link.emit(null);
    await flush();
    expect(note().textContent).toBe('');
    link.recordAnswer = null;
    link.emit(A);
    await flush();
    expect(link.sent.map((x) => x.id)).toEqual(['05', '05']);
    // Each with the person's own token (D-100): the server wrote both as A.
    expect(link.sent.map((x) => x.user)).toEqual([A.id, A.id]);
    expect(note().textContent).toBe('');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 1 of 24');
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('R6.1-7: "Sign out" pressed takes the message away at the press, before the library\'s event', async () => {
    waiting(['05']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/cases', A);
    await flush();
    expect(text(note())).toContain(UNSAVED_TEXT.count(1));
    account.signOutPressed();
    expect(note().textContent).toBe('');
  });

  it('R6.1-7: "Delete my account" takes the message away for this person, and not for another', async () => {
    waiting(['05']);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/cases', A);
    await flush();
    account.accountDeleted(B.id);
    expect(text(note())).toContain(UNSAVED_TEXT.count(1));
    account.accountDeleted(A.id);
    expect(note().textContent).toBe('');
  });

  it('R6.1-7: the bar\'s "Try again", when the pages wait for the module too, puts them back to "Loading your cases..." while it loads', async () => {
    open('#/cases', A, { known: false, attach: false });
    const slot = document.getElementById('signin') as HTMLElement;
    let fail = true;
    let gate: Promise<void> = Promise.resolve();
    let release!: () => void;
    const load = vi.fn(async () => {
      await gate;
      if (fail) throw new Error('chunk lost');
      return { startSignIn: (): AuthLink => link };
    });
    connectSignIn(account, load, slot);
    await flush();
    expect(text()).toContain('Could not load your progress.');
    gate = new Promise<void>((r) => (release = r));
    fail = false;
    button('Try again', slot).click();
    await flush();
    expect(text()).toContain(ACCOUNT_STATES.cases.loading);
    expect(text()).not.toContain('Could not load your progress.');
    release();
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
  });
});

describe('AC-58 "Try again" under "Not saved to your account."', () => {
  it('unavailable with aria-disabled while it saves, never disabled; the focus stays on it; on a failure it can be pressed again; on success the focus is on the result line', async () => {
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/case/01', A);
    await flush();
    solveCase01();
    await flush();
    const again = button('Try again', q('[data-testid="save-status"]'));
    let release!: () => void;
    link.hold = new Promise<void>((r) => (release = r));
    again.focus();
    again.click();
    expect(again.getAttribute('aria-disabled')).toBe('true');
    expect(again.hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(again);
    again.click();
    await flush();
    expect(link.sent).toHaveLength(2);
    release();
    await flush();
    expect(document.activeElement).toBe(again);
    expect(again.hasAttribute('aria-disabled')).toBe(false);
    expect(text(q('[data-testid="save-status"]'))).toContain('Not saved to your account.');
    link.hold = null;
    link.recordAnswer = null;
    again.click();
    await flush();
    expect(document.activeElement).toBe(q('[data-testid="result-line"]'));
    expect(q('[data-testid="save-status"]').textContent).toBe('');
  });
});

describe('R1.T-2 only the book\'s case ids are counted', () => {
  it('rows with ids outside the book ("00", "25", "99") count nowhere on the pages', async () => {
    link.rows.set(A.id, new Map(['00', '01', '25', '99'].map((id) => [id, { case_id: id, lines: 1, tries: 1, solved_at: 'x' }])));
    open('#/cases', A);
    await flush();
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 1 of 24');
    go('#/data');
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 1');
  });

  it('the admin list shows at most the book\'s 24 for a person whose rows hold other ids', async () => {
    expect([0, 3, 24, 25, 99].map(solvedInBook)).toEqual([0, 3, 24, 24, 24]);
    link.admins.add(A.id);
    link.people = [{ user_id: A.id, email: A.email, name: null, first_seen: '2026-12-27T09:00:00Z', last_seen: '2026-12-27T10:00:00Z', solved: 30 }];
    open('#/admin', A);
    await flush();
    expect(q('td.number').textContent).toBe('24');
    expect(q('.table-wrap').getAttribute('tabindex')).toBe('0');
    expect(q('.table-wrap').getAttribute('aria-label')).toBe(ADMIN_TEXT.caption);
  });
});

describe('Milestone 5\'s minors carried to milestone 6', () => {
  it('R5.2-2 (reopened): on the home page\'s error state, a case solved there keeps its result when the error line\'s "Try again" brings the module', async () => {
    open('#/', A, { attach: false });
    let fail = true;
    const again = () => (fail ? account.linkFailed(again) : void account.attach(link));
    account.linkFailed(again);
    expect(q('[data-testid="case-note"]').textContent).toBe('Could not load your progress. Try again');
    const label = q('.case-label');
    solveCase01();
    await flush();
    // The solve's own load of the module failed too.
    expect(text(q('[data-testid="save-status"]'))).toContain('Not saved to your account.');
    fail = false;
    button('Try again', q('[data-testid="case-note"]')).click();
    await flush();
    expect(q('.case-label')).toBe(label);
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
    expect(main().querySelector('[data-testid="case-note"]')).toBeNull();
    expect(text(q('[data-testid="save-status"]'))).toContain('Not saved to your account.');
    button('Try again', q('[data-testid="save-status"]')).click();
    await flush();
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
  });

  it('R5.2-2, the nearest case: with nothing solved, the error line\'s "Try again" still shows the loading box, then the first unsolved case', async () => {
    open('#/', A, { attach: false });
    account.linkFailed(() => void account.attach(link));
    button('Try again', q('[data-testid="case-note"]')).click();
    expect(q('[data-testid="account-state"]').textContent).toBe('Loading your cases...');
    await flush();
    expect(q('.case-label').textContent).toBe('Case 1');
    expect(main().querySelector('[data-testid="case-note"]')).toBeNull();
  });

  it('R5.3-4: a better solve whose save failed is sent again when the case is solved again, worse, and that save works', async () => {
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/case/01', A);
    await flush();
    solveCase01();
    await flush();
    expect(text(q('[data-testid="save-status"]'))).toContain('Not saved to your account.');
    link.recordAnswer = null;
    q<HTMLButtonElement>('button.line[data-line="3"]').click();
    button('Retrain').click();
    await flush();
    expect(q('[data-testid="result-line"]').textContent).toMatch(/^You crossed out 2\./);
    expect(q('[data-testid="save-status"]').textContent).toBe('');
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
    // The nearest case: a better solve after a saved one is sent as itself.
    button('Start over').click();
    solveCase01();
    await flush();
    expect(link.sent.at(-1)!.solve).toMatchObject({ lines: 1, tries: 3 });
  });

  it('R5.2-2: a solve whose save waits after "Start over" keeps the view too, and the next solve sends the better one', async () => {
    open('#/', A, { attach: false });
    let fail = true;
    const again = () => (fail ? account.linkFailed(again) : void account.attach(link));
    account.linkFailed(again);
    const label = q('.case-label');
    solveCase01();
    await flush();
    button('Start over').click();
    fail = false;
    button('Try again', q('[data-testid="case-note"]')).click();
    await flush();
    expect(q('.case-label')).toBe(label);
    q<HTMLButtonElement>('button.line[data-line="2"]').click();
    q<HTMLButtonElement>('button.line[data-line="3"]').click();
    button('Retrain').click();
    await flush();
    expect(link.rows.get(A.id)!.get('01')).toMatchObject({ lines: 1, tries: 1 });
  });

  it('R5.3-4, a change of person: the last person\'s unsaved solve is never sent for the next', async () => {
    link.recordAnswer = () => ({ ok: false, invalid: false });
    open('#/case/01', A);
    await flush();
    solveCase01();
    await flush();
    link.emit(null);
    link.emit(B);
    await flush();
    link.recordAnswer = null;
    button('Start over').click();
    q<HTMLButtonElement>('button.line[data-line="2"]').click();
    q<HTMLButtonElement>('button.line[data-line="3"]').click();
    button('Retrain').click();
    await flush();
    expect(link.sent.at(-1)).toMatchObject({ user: B.id, id: '01', solve: { lines: 2 } });
    expect(link.rows.get(B.id)!.get('01')).toMatchObject({ lines: 2 });
  });

  it('R5.3-5: on #/data the pages\' "Try again" keeps the focus in the page, as on the case list: on the heading while it reads and after', async () => {
    link.failReads = true;
    open('#/data', A);
    await flush();
    button('Try again').focus();
    button('Try again').click();
    expect(document.activeElement).toBe(q('h1'));
    await flush();
    expect(document.activeElement).toBe(q('h1'));
    link.failReads = false;
    button('Try again').focus();
    button('Try again').click();
    await flush();
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 0');
    expect(document.activeElement).toBe(q('h1'));
  });

  it('R5.3-5: a redraw while records are saved leaves "Delete my account" in place, so its box keeps the focus and what is typed', async () => {
    link.deleteControl = () => {
      const d = document.createElement('details');
      d.className = 'hw-account-delete';
      d.append(document.createElement('input'));
      return d;
    };
    guest(['01', '07']);
    open('#/data', A);
    await flush();
    let release!: () => void;
    link.hold = new Promise<void>((r) => (release = r));
    button('Yes', note()).click();
    const input = q<HTMLInputElement>('details input');
    input.focus();
    input.value = 'DEL';
    release();
    await flush();
    expect(q('[data-testid="account-solved"]').textContent).toBe('Solved in your account: 2');
    expect(q('details input')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('DEL');
  });

  it('R5.3-6: a download whose read answers after a change of person saves nothing; the same download for the same person saves the file', async () => {
    const made = vi.fn(() => 'blob:x');
    URL.createObjectURL = made as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    open('#/data', A);
    await flush();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const person = link.api.person;
    // The request leaves with A's token at once; only its answer is held (R6.3-1: a held call would pick its token
    // after the change to B, and fail without the page's own check).
    link.api.person = async (user) => {
      const answer = person(user);
      await held;
      return answer;
    };
    button('Download my progress').click();
    link.emit(null);
    link.emit(B);
    release();
    await flush();
    expect(made).not.toHaveBeenCalled();
    link.api.person = person;
    button('Download my progress').click();
    await flush();
    expect(made).toHaveBeenCalledTimes(1);
  });
});

describe('Milestone 6, round 2 and Manager\'s re-check at ceaf551', () => {
  const waitingFor = (ids: string[]) =>
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: Object.fromEntries(ids.map((id) => [id, { lines: 1, tries: 2 }])) } }));
  const guestIds = (ids: string[]) => localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: Object.fromEntries(ids.map((id) => [id, { lines: 1, tries: 2 }])) }));
  /** Holds "Delete my progress" at the service until the returned function is called; `fail` makes it fail then. */
  const holdDeletion = (fail: boolean) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const del = link.api.deleteSolves;
    link.api.deleteSolves = async (user) => {
      await held;
      if (fail) throw new Error('down');
      return del(user);
    };
    return () => {
      release();
      link.api.deleteSolves = del;
    };
  };
  /** Holds every `record_solve` until the returned function is called. */
  const holdSends = () => {
    let release!: () => void;
    link.hold = new Promise<void>((r) => (release = r));
    return () => {
      link.hold = null;
      release();
    };
  };
  const deleteProgress = () => {
    button('Delete my progress').click();
    button('Yes, delete my progress').click();
  };
  const unsaved = () => note().querySelector('[data-testid="unsaved"]');
  const retryUnsaved = () => button('Try again', note());
  const solvedHere = () => q('[data-testid="account-solved"]').textContent;
  /** The home page's error line, or null. */
  const errorLine = () => main().querySelector('[data-testid="case-note"]');

  describe('R6.2-1 the home page\'s "Try again" when the person is known and their read failed', () => {
    it('with case 01 solved: the line goes once the read works, the result stays, and the account\'s records are read', async () => {
      link.rows.set(A.id, new Map([['05', { case_id: '05', lines: 1, tries: 1, solved_at: 'x' }]]));
      link.failReads = true;
      open('#/', A);
      await flush();
      expect(text(errorLine()!)).toBe('Could not load your progress. Try again');
      const label = q('.case-label');
      solveCase01();
      await flush();
      expect(link.rows.get(A.id)!.has('01')).toBe(true);
      link.failReads = false;
      button('Try again', errorLine()!).click();
      await flush();
      expect(errorLine()).toBeNull();
      expect(q('.case-label')).toBe(label);
      expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
      expect(Object.keys(account.read()).sort()).toEqual(['01', '05']);
    });

    it('with case 01 solved, the read failing again: the line stays, and its "Try again" still tries', async () => {
      link.failReads = true;
      open('#/', A);
      await flush();
      solveCase01();
      await flush();
      button('Try again', errorLine()!).click();
      await flush();
      expect(account.state()).toBe('error');
      expect(text(errorLine()!)).toBe('Could not load your progress. Try again');
      link.failReads = false;
      button('Try again', errorLine()!).click();
      await flush();
      expect(errorLine()).toBeNull();
      expect(account.state()).toBe('ready');
      expect(q('[data-testid="result-line"]').textContent).toMatch(/^You crossed out 1\./);
    });

    it('the focus on the line\'s "Try again" goes to the case\'s heading when the line goes', async () => {
      link.failReads = true;
      open('#/', A);
      await flush();
      solveCase01();
      await flush();
      link.failReads = false;
      const again = button('Try again', errorLine()!);
      again.focus();
      again.click();
      await flush();
      expect(errorLine()).toBeNull();
      expect(document.activeElement).toBe(q('h1'));
    });

    it('the nearest case: nothing solved, the read state\'s "Try again" draws the first unsolved case', async () => {
      link.rows.set(A.id, new Map([['01', { case_id: '01', lines: 1, tries: 1, solved_at: 'x' }]]));
      link.failReads = true;
      open('#/', A);
      await flush();
      link.failReads = false;
      button('Try again', errorLine()!).click();
      await flush();
      expect(errorLine()).toBeNull();
      expect(q('.case-label').textContent).toBe('Case 2');
    });
  });

  describe('R6.2-2 the watch that follows the template\'s first draws of the sign-in buttons', () => {
    /** The bar's "Try again" pressed and the module loaded; the returned function draws the slot as the template does. */
    async function loaded() {
      open('#/how', null, { attach: false });
      const slot = document.getElementById('signin') as HTMLElement;
      let fail = true;
      const draw = () => slot.replaceChildren(...['Sign in with Google', 'Email code'].map((t) => Object.assign(document.createElement('button'), { textContent: t })));
      const load = vi.fn(async () => {
        if (fail) throw new Error('chunk lost');
        return { startSignIn: (): AuthLink => (draw(), link) };
      });
      connectSignIn(account, load, slot);
      await flush();
      const again = button('Try again', slot);
      again.focus();
      fail = false;
      again.click();
      await flush();
      expect(document.activeElement?.textContent).toBe('Sign in with Google');
      return { slot, draw };
    }

    it('a tap on the page ends it: a later draw (a return to the tab) leaves the focus on the page and does not scroll', async () => {
      const { draw } = await loaded();
      const para = q('p');
      para.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      (document.activeElement as HTMLElement).blur();
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      draw();
      await flush();
      expect(document.activeElement).toBe(document.body);
      expect(focus).not.toHaveBeenCalled();
    });

    it('another form: a key pressed on the page, or the tab hidden, ends it too', async () => {
      let { draw } = await loaded();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      (document.activeElement as HTMLElement).blur();
      draw();
      await flush();
      expect(document.activeElement).toBe(document.body);
      ({ draw } = await loaded());
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      visibility.mockRestore();
      (document.activeElement as HTMLElement).blur();
      draw();
      await flush();
      expect(document.activeElement).toBe(document.body);
    });

    it('the nearest case: with no press outside the bar, the next draw still takes the focus to the first button, without scrolling', async () => {
      const { slot, draw } = await loaded();
      // A press inside the bar does not end it.
      slot.querySelector('button')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      (document.activeElement as HTMLElement).blur();
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      draw();
      await flush();
      expect(document.activeElement?.textContent).toBe('Sign in with Google');
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });
  });

  describe('AC-57 after a "Delete my progress" that failed (Manager\'s re-check at ceaf551)', () => {
    /** Two cases wait under A's id, with the message; "Delete my progress" then fails. */
    async function afterFailedDeletion() {
      waitingFor(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
      const release = holdDeletion(true);
      deleteProgress();
      await flush();
      release();
      await flush();
      expect(q('[data-testid="data-status"]').textContent).toBe('Could not delete your progress. Try again.');
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
    }

    it('"Try again" held: the message stays with its count and the focus on "Try again"; a failure leaves both, available again', async () => {
      await afterFailedDeletion();
      const again = retryUnsaved();
      again.focus();
      const release = holdSends();
      again.click();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
      expect(document.activeElement).toBe(again);
      expect(again.getAttribute('aria-disabled')).toBe('true');
      release();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
      expect(document.activeElement).toBe(again);
      expect(again.hasAttribute('aria-disabled')).toBe(false);
    });

    it('"Try again" held, then the send works: the message goes and the account has both', async () => {
      await afterFailedDeletion();
      link.recordAnswer = null;
      const release = holdSends();
      retryUnsaved().click();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
      release();
      await flush();
      expect(unsaved()).toBeNull();
      expect([...link.rows.get(A.id)!.keys()].sort()).toEqual(['01', '07']);
      expect(solvedHere()).toBe('Solved in your account: 2');
    });

    it('a send cut short by a deletion that then fails: the next "Try again" shows the count still waiting while it sends', async () => {
      waitingFor(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      link.recordAnswer = (id) => (id === '01' ? null : { ok: false, invalid: false });
      let release = holdSends();
      retryUnsaved().click();
      const releaseDeletion = holdDeletion(true);
      deleteProgress();
      await flush();
      release();
      await flush();
      releaseDeletion();
      await flush();
      // 01 was saved before the deletion failed; 07 was never tried.
      expect(text(note())).toContain(UNSAVED_TEXT.count(1));
      release = holdSends();
      retryUnsaved().click();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(1));
      release();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(1));
    });

    it('the nearest case: a deletion that works ends the message, and "Yes" for new guest cases sends without it showing early', async () => {
      waitingFor(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      deleteProgress();
      await flush();
      expect(unsaved()).toBeNull();
      expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    });
  });

  describe('R6.2-4 the message does not come early (D-81)', () => {
    it('after "Yes", while the first send is held, the region holds no unsaved message; when it fails, the message comes', async () => {
      guestIds(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      const release = holdSends();
      button('Yes', note()).click();
      await flush();
      expect(link.sent).toHaveLength(1);
      expect(unsaved()).toBeNull();
      expect(account.unsavedCount()).toBe(0);
      release();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
    });

    it('the nearest case: after "Yes", a send that works shows no message at any point', async () => {
      guestIds(['01']);
      open('#/data', A);
      await flush();
      const release = holdSends();
      button('Yes', note()).click();
      await flush();
      expect(unsaved()).toBeNull();
      release();
      await flush();
      expect(unsaved()).toBeNull();
      expect(solvedHere()).toBe('Solved in your account: 1');
    });
  });

  describe('Observation 1: "Yes", then a send that fails', () => {
    it('the focus that was on "Yes" is on "Try again" when the message comes', async () => {
      guestIds(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      const yes = button('Yes', note());
      yes.focus();
      yes.click();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
      expect(document.activeElement).toBe(retryUnsaved());
    });

    it('the nearest case: a focus the person moved during the send stays where they put it', async () => {
      guestIds(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      const release = holdSends();
      const yes = button('Yes', note());
      yes.focus();
      yes.click();
      await flush();
      const elsewhere = button('Delete my progress');
      elsewhere.focus();
      release();
      await flush();
      expect(text(note())).toContain(UNSAVED_TEXT.count(2));
      expect(document.activeElement).toBe(elsewhere);
    });
  });

  describe('R6.2-3 a save answered while "Delete my progress" ran', () => {
    it('is shown when the deletion fails', async () => {
      waitingFor(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      link.recordAnswer = null;
      const release = holdSends();
      retryUnsaved().click();
      const releaseDeletion = holdDeletion(true);
      deleteProgress();
      await flush();
      release();
      await flush();
      expect(link.rows.get(A.id)!.has('01')).toBe(true);
      expect(solvedHere()).toBe('Solved in your account: 0');
      releaseDeletion();
      await flush();
      expect(Object.keys(account.read())).toEqual(['01']);
      expect(solvedHere()).toBe('Solved in your account: 1');
      expect(text(note())).toContain(UNSAVED_TEXT.count(1));
    });

    it('the nearest case: when the deletion works, the save is not shown and is gone from the account', async () => {
      waitingFor(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      link.recordAnswer = null;
      const release = holdSends();
      retryUnsaved().click();
      const releaseDeletion = holdDeletion(false);
      deleteProgress();
      await flush();
      release();
      await flush();
      releaseDeletion();
      await flush();
      expect(account.read()).toEqual({});
      expect(solvedHere()).toBe('Solved in your account: 0');
      expect(link.rows.get(A.id)?.size ?? 0).toBe(0);
    });

    it('another form: a change of person during the deletion shows nothing of A\'s to B', async () => {
      waitingFor(['01', '07']);
      link.recordAnswer = () => ({ ok: false, invalid: false });
      open('#/data', A);
      await flush();
      link.recordAnswer = null;
      const release = holdSends();
      retryUnsaved().click();
      const releaseDeletion = holdDeletion(true);
      deleteProgress();
      await flush();
      release();
      await flush();
      link.emit(null);
      link.emit(B);
      releaseDeletion();
      await flush();
      expect(account.read()).toEqual({});
    });
  });
});
