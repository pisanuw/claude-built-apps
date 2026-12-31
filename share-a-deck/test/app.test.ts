// @vitest-environment jsdom
/**
 * The page under jsdom with fakes: AC-1 (home and a deck page), AC-4 (the pause), AC-5 (a round to its results),
 * AC-6 (the router's screens and Back), AC-7 (sign-in in the top bar and touch_person). The same steps run in a real
 * browser in e2e/m1.spec.ts.
 */
import fs from 'node:fs';
import type { Session, User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountSignIn, type AuthClient } from '../src/lib/auth';
import { SIGN_IN_CSS } from '../src/lib/signin-styles';
import { previewAuthClient, previewSendLink, PREVIEW_SIGN_IN } from '../src/lib/preview';
import { SupabasePersonStore, type PersonStore } from '../src/lib/repository';
import { seeded } from '../src/core/random';
import { STARTERS } from '../src/core/starters';
import { mountApp, type App, type AppDeps, type Person } from '../src/ui/app';

const HTML = fs.readFileSync('index.html', 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script type="module"'));

let app: App | null = null;
let clock = 0;
const intervals = new Map<number, () => void>();
let nextHandle = 1;
/** Runs the page's ticks for `ms`, 100 ms at a time, moving the fake clock. */
const run = (ms: number) => {
  for (let t = 0; t < ms; t += 100) {
    clock += 100;
    for (const fn of [...intervals.values()]) fn();
  }
};

function start(over: Partial<AppDeps> = {}): App {
  document.body.innerHTML = BODY;
  const root = document.getElementById('app')!;
  app = mountApp(root, {
    mountSignIn: null,
    onPerson: (cb) => cb(null),
    storeFor: () => null,
    now: () => clock,
    rng: () => seeded(7),
    setInterval: (fn) => {
      const h = nextHandle++;
      intervals.set(h, fn);
      return h;
    },
    clearInterval: (h) => void intervals.delete(h as number),
    ...over,
  });
  return app;
}

const main = () => document.querySelector('main')!;
const buttonNamed = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name);
const press = (name: string) => {
  const b = buttonNamed(name);
  if (!b) throw new Error(`no button "${name}" in: ${main().textContent}`);
  b.click();
};
const visit = (hash: string) => {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  clock = 0;
  intervals.clear();
  history.replaceState(null, '', '/');
  sessionStorage.clear();
});
afterEach(() => {
  app?.dispose();
  app = null;
  setHidden(false);
});

describe('AC-1 the home page and a deck page', () => {
  it('shows the name, one sentence and at least 8 starter decks as buttons with title and card count', () => {
    start();
    expect(main().querySelector('h1')?.textContent).toBe('Share-a-Deck');
    expect(main().querySelector('.tagline')?.textContent).toMatch(/^[A-Z].+\.$/);
    const decks = [...main().querySelectorAll<HTMLButtonElement>('.deck-list button')];
    expect(decks.length).toBeGreaterThanOrEqual(8);
    expect(decks.length).toBe(STARTERS.length);
    for (const [i, b] of decks.entries()) {
      expect(b.textContent).toBe(`${STARTERS[i].title}${STARTERS[i].cards.length} cards`);
      expect(b.querySelector('.deck-title')?.textContent).toBe(STARTERS[i].title);
    }
  });

  it('choosing a deck opens #/starter/<id> with an enabled "Play on a phone"', () => {
    start();
    press('Animals40 cards'.replace('40', String(STARTERS[0].cards.length)));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(window.location.hash).toBe('#/starter/animals');
    expect(main().querySelector('h1')?.textContent).toBe('Animals');
    const play = buttonNamed('Play on a phone')!;
    expect(play.disabled).toBe(false);
    play.click();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(window.location.hash).toBe('#/starter/animals/phone');
    expect(buttonNamed('Start round')).toBeTruthy();
    expect(app!.route()).toEqual({ name: 'mode', deck: { kind: 'starter', id: 'animals' }, mode: 'phone' });
  });
});

describe('AC-5 a round on the buttons, to the results', () => {
  it('counts down 3-2-1, takes Correct twice and Pass once, and ends at 60 seconds with the results', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    const count = () => main().querySelector('.countdown')?.textContent;
    expect(count()).toBe('3');
    run(1000);
    expect(count()).toBe('2');
    run(1000);
    expect(count()).toBe('1');
    run(1000);
    expect(buttonNamed('Correct')).toBeTruthy();
    expect(document.activeElement).toBe(buttonNamed('Correct'));
    const animals = STARTERS[0].cards.map((c) => c.t);
    const word = () => main().querySelector('.word')!.textContent!;
    const seen: string[] = [];
    for (const a of ['Correct', 'Correct', 'Pass']) {
      expect(animals).toContain(word());
      seen.push(word());
      press(a);
    }
    expect(main().querySelector('.score')?.textContent).toBe('Score: 2');
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 60');
    run(59_000);
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 1');
    run(1_000);
    expect(main().textContent).toContain('Time is up');
    expect([...main().querySelectorAll('.count-line')].map((p) => p.textContent)).toEqual(['Correct: 2', 'Passed: 1']);
    expect([...main().querySelectorAll('ul[aria-label="Correct words"] li')].map((li) => li.textContent)).toEqual(seen.slice(0, 2));
    expect([...main().querySelectorAll('ul[aria-label="Passed words"] li')].map((li) => li.textContent)).toEqual(seen.slice(2));
    expect(buttonNamed('Play again')).toBeTruthy();
    // R1.1-3: the focus is on the result line, not on "Play again".
    expect(document.activeElement).toBe(main().querySelector('.result-reason'));
    expect(intervals.size).toBe(0);
    press('Play again');
    expect(main().querySelector('.countdown')?.textContent).toBe('3');
    run(3000);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 0');
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 60');
  });

  it('ends when the deck runs out first, and "Choose another deck" goes home', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    for (let i = 0; i < STARTERS[0].cards.length; i++) press(i % 2 ? 'Pass' : 'Correct');
    expect(main().textContent).toContain('You went through the whole deck');
    press('Choose another deck');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(window.location.hash).toBe('#/');
    expect(main().querySelector('h1')?.textContent).toBe('Share-a-Deck');
  });

  it('an Enter held as the round ends, or pressed after, does not start a new round; a press on "Play again" does (R1.1-3)', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    const correct = buttonNamed('Correct')!;
    run(59_900);
    // The key goes down on Correct, and the time runs out while it is held.
    correct.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: false, cancelable: true, bubbles: true }));
    run(100);
    expect(main().textContent).toContain('Time is up');
    const focused = document.activeElement as HTMLElement;
    expect(focused.classList.contains('result-reason')).toBe(true);
    // The repeats land on the result line: nothing there acts, and a repeat on any button of the screen is cancelled.
    const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true, bubbles: true });
    focused.dispatchEvent(repeat);
    const again = buttonNamed('Play again')!;
    const heldOnAgain = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true, bubbles: true });
    again.dispatchEvent(heldOnAgain);
    expect(heldOnAgain.defaultPrevented).toBe(true);
    const heldSpace = new KeyboardEvent('keydown', { key: ' ', repeat: true, cancelable: true, bubbles: true });
    buttonNamed('Choose another deck')!.dispatchEvent(heldSpace);
    expect(heldSpace.defaultPrevented).toBe(true);
    expect(main().textContent).toContain('Time is up');
    // A first press on "Play again" is not cancelled, and its click starts the next round.
    const fresh = new KeyboardEvent('keydown', { key: 'Enter', repeat: false, cancelable: true, bubbles: true });
    again.dispatchEvent(fresh);
    expect(fresh.defaultPrevented).toBe(false);
    again.click();
    expect(main().querySelector('.countdown')?.textContent).toBe('3');
  });

  it('an answer button ignores a held key (a repeated keydown), and takes the first press', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    const correct = buttonNamed('Correct')!;
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true });
    correct.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    const first = new KeyboardEvent('keydown', { key: 'Enter', repeat: false, cancelable: true });
    correct.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);
    const space = new KeyboardEvent('keydown', { key: ' ', repeat: true, cancelable: true });
    buttonNamed('Pass')!.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
  });
});

describe('AC-4 the pause', () => {
  it('pauses when the page is hidden, holds the time until "Resume", and ends once at 0', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    run(10_000);
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 50');
    const word = main().querySelector('.word')!.textContent;
    setHidden(true);
    expect(main().querySelector('.paused')?.textContent).toBe('Paused');
    expect(buttonNamed('Resume')).toBeTruthy();
    run(30_000);
    setHidden(false);
    expect(main().querySelector('.paused')?.textContent).toBe('Paused');
    press('Resume');
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 50');
    expect(main().querySelector('.word')!.textContent).toBe(word);
    run(50_000);
    expect(main().textContent).toContain('Time is up');
    run(5_000);
    expect(main().querySelectorAll('.result-reason').length).toBe(1);
  });

  it('pauses the countdown too, and leaves setup and results alone', () => {
    start();
    visit('#/starter/animals/phone');
    setHidden(true);
    expect(buttonNamed('Start round')).toBeTruthy();
    setHidden(false);
    press('Start round');
    run(1000);
    setHidden(true);
    run(10_000);
    press('Resume');
    expect(main().querySelector('.countdown')?.textContent).toBe('2');
    run(2000);
    expect(buttonNamed('Correct')).toBeTruthy();
  });

  it('a late or doubled tick shows the same time (the clock is read, ticks are not counted)', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    clock += 2_500;
    for (const fn of [...intervals.values()]) fn();
    for (const fn of [...intervals.values()]) fn();
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 58');
  });

  it('leaving the round stops its ticks and its visibility listener', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    expect(intervals.size).toBe(1);
    visit('#/');
    expect(intervals.size).toBe(0);
    setHidden(true);
    expect(main().querySelector('.paused')).toBeNull();
  });
});

describe('AC-6 the screens of the router', () => {
  it('opens each built route, and "That page is not here" with a link back for the rest', () => {
    start();
    for (const [hash, heading] of [
      ['#/', 'Share-a-Deck'],
      ['#/starter/space', 'Space'],
      ['#/starter/space/phone', 'Space'],
      ['#/starter/space/screen', 'Space'],
      ['#/starter/space/imposter', 'Space'],
      ['#/starter/space/print', 'Space'],
      ['#/make', 'Make a deck'],
      ['#/edit/new', 'Edit your deck'],
      ['#/draft', 'Your deck'],
      ['#/draft/phone', 'Your deck'],
    ]) {
      visit(hash);
      expect(main().querySelector('h1')?.textContent, hash).toBe(heading);
    }
    // Milestone 4: the draft's routes are drawn in every build once the tab has a draft (the editor above made one).
    // Milestone 5a: My decks, My data, a saved deck and its editor (signed out here, so each asks to sign in).
    // Milestone 5b: the shared links (with no link calls in this page, "not here") and the admin page (signed out).
    for (const [hash, heading] of [
      ['#/mine', 'My decks'],
      ['#/data', 'My data'],
      ['#/edit/00000000-0000-4000-8000-000000000001', 'My decks'],
      ['#/mine/00000000-0000-4000-8000-000000000001', 'My decks'],
      ['#/mine/00000000-0000-4000-8000-000000000001/screen', 'My decks'],
    ]) {
      visit(hash);
      expect(main().querySelector('h1')?.textContent, hash).toBe(heading);
      expect(main().textContent, hash).toContain('Sign in');
    }
    visit('#/admin');
    expect(main().querySelector('h1')?.textContent).toBe('This page is for HintWise admins');
    // Milestone 6: the privacy page.
    visit('#/privacy');
    expect(main().querySelector('h1')?.textContent).toBe('Privacy');
    expect(app!.route()).toEqual({ name: 'privacy' });
    for (const hash of ['#/nowhere', '#/starter/none', '#/starter/none/phone', '#/starter/none/print', '#/d/!!', '#/d/ember777cake', '#/d/ember777cake/imposter']) {
      visit(hash);
      expect(main().querySelector('h1')?.textContent, hash).toBe('That page is not here');
      const back = main().querySelector<HTMLAnchorElement>('a')!;
      expect(back.textContent).toBe('Back to the decks');
      expect(back.getAttribute('href')).toBe('#/');
      expect(app!.route()).toEqual({ name: 'notFound' });
    }
  });

  it('moves the focus to the new screen after a route change', () => {
    start();
    visit('#/starter/space');
    expect(document.activeElement?.tagName).toBe('H1');
    expect(document.activeElement?.textContent).toBe('Space');
    visit('#/starter/space/phone');
    expect(document.activeElement?.textContent).toBe('Start round');
    visit('#/nowhere');
    expect(document.activeElement?.tagName).toBe('H1');
  });
});

/** A fake of the supabase-js auth surface, as the template's test/auth.test.ts has it. */
function fakeAuth(session: Session | null) {
  type Listener = (event: string, s: Session | null) => void;
  const listeners: Listener[] = [];
  const auth = {
    signInWithOAuth: vi.fn(async () => ({ data: { provider: 'google', url: 'https://accounts.google.com/o' }, error: null })),
    verifyOtp: vi.fn(async () => ({ data: { user: null, session: null }, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    getSession: vi.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: vi.fn((cb: Listener) => {
      listeners.push(cb);
      return { data: { subscription: { id: 's', callback: cb, unsubscribe: vi.fn() } } };
    }),
  };
  return { client: { auth } as unknown as AuthClient, emit: (event: string, s: Session | null) => listeners.forEach((l) => l(event, s)) };
}
const sessionOf = (id: string, email: string) => ({ access_token: `tok-${id}`, user: { id, email } as User }) as Session;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('AC-7 sign-in in the top bar, and touch_person', () => {
  /** Runs the page with the template's mountSignIn and onAuth over one fake client, as main.ts does live. */
  async function signedPage(session: Session | null, touch: () => Promise<void> = async () => undefined) {
    const fake = fakeAuth(session);
    const store: PersonStore = { touchPerson: vi.fn(touch) };
    const { onAuth } = await import('../src/lib/auth');
    start({
      mountSignIn: (el) => void mountSignIn(el, { client: fake.client, profileClient: false, completeFromUrl: false, storage: null }),
      onPerson: (cb) => void onAuth((u) => cb(u ? ({ id: u.id, email: u.email ?? null } as Person) : null), fake.client),
      storeFor: () => store,
    });
    await flush();
    return { fake, store };
  }

  it('draws "Sign in with Google" and "Email code" at the right of the top bar; round icons with full names below 640 px', async () => {
    const { store } = await signedPage(null);
    const bar = document.querySelector('header.top-bar')!;
    expect(bar.lastElementChild?.lastElementChild?.id).toBe('signin');
    expect([...bar.lastElementChild!.children].map((c) => c.tagName.toLowerCase())).toEqual(['hw-theme-toggle', 'div']);
    const names = [...bar.querySelectorAll('#signin button')].filter((b) => !b.closest('[hidden]')).map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(names).toEqual(['Sign in with Google', 'Email code']);
    expect(SIGN_IN_CSS).toMatch(/@media \(max-width: 639(\.98)?px\)/);
    expect(store.touchPerson).not.toHaveBeenCalled();
  });

  it('signed in, shows the person, and "Delete my account" and "Sign out" in the panel', async () => {
    await signedPage(sessionOf('u1', 'ann@example.com'));
    await flush();
    const slot = document.getElementById('signin')!;
    expect(slot.textContent).toContain('ann@example.com');
    const person = [...slot.querySelectorAll('button')].find((b) => b.textContent?.includes('ann@example.com'))!;
    person.click();
    expect(slot.textContent).toContain('Delete my account');
    expect([...slot.querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') ?? b.textContent)?.includes('Sign out'))).toBe(true);
  });

  it('calls touch_person once per page load: at load with a session, not again for the same person', async () => {
    const { fake, store } = await signedPage(sessionOf('u1', 'ann@example.com'));
    expect(store.touchPerson).toHaveBeenCalledTimes(1);
    // The library repeats SIGNED_IN when the tab is shown again, and TOKEN_REFRESHED: the same person is not counted again.
    fake.emit('SIGNED_IN', sessionOf('u1', 'ann@example.com'));
    fake.emit('TOKEN_REFRESHED', sessionOf('u1', 'ann@example.com'));
    expect(store.touchPerson).toHaveBeenCalledTimes(1);
    // Another person signing in on the same page is counted for them.
    fake.emit('SIGNED_OUT', null);
    fake.emit('SIGNED_IN', sessionOf('u2', 'bo@example.com'));
    expect(store.touchPerson).toHaveBeenCalledTimes(2);
  });

  it('calls it when a sign-in completes on a page loaded signed out', async () => {
    const { fake, store } = await signedPage(null);
    expect(store.touchPerson).not.toHaveBeenCalled();
    fake.emit('SIGNED_IN', sessionOf('u3', 'cy@example.com'));
    expect(store.touchPerson).toHaveBeenCalledTimes(1);
  });

  it('ignores a failure of touch_person: nothing on the page changes', async () => {
    document.body.innerHTML = BODY;
    const { store } = await signedPage(sessionOf('u4', 'di@example.com'), async () => {
      throw new Error('offline');
    });
    await flush();
    expect(store.touchPerson).toHaveBeenCalledTimes(1);
    expect(main().querySelector('h1')?.textContent).toBe('Share-a-Deck');
    expect(document.body.textContent).not.toMatch(/offline|error/i);
  });

  it('the live store calls the schema function touch_person, and reports its error', async () => {
    const rpc = vi.fn(async () => ({ data: { ok: true } as unknown, error: null as { message: string } | null }));
    await new SupabasePersonStore({ rpc }).touchPerson();
    expect(rpc).toHaveBeenCalledWith('touch_person');
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
    await expect(new SupabasePersonStore({ rpc }).touchPerson()).rejects.toThrow('denied');
  });

  it('the preview build draws the same buttons, signs nobody in and says where sign-in works', async () => {
    const client = previewAuthClient();
    const { data } = await client.auth.getSession();
    expect(data.session).toBeNull();
    const sub = client.auth.onAuthStateChange(() => undefined);
    sub.data.subscription.unsubscribe();
    expect((await client.auth.signInWithOAuth({ provider: 'google' })).error?.message).toBe(PREVIEW_SIGN_IN);
    expect(await client.auth.signOut()).toEqual({ error: null });
    expect(await previewSendLink()).toEqual({ status: 'error', message: PREVIEW_SIGN_IN });
    start({ mountSignIn: (el) => void mountSignIn(el, { client, profileClient: false, completeFromUrl: false, storage: null }) });
    await flush();
    expect([...document.querySelectorAll('#signin button')].slice(0, 2).map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())).toEqual(['Sign in with Google', 'Email code']);
  });
});
