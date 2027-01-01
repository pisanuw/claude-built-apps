// @vitest-environment jsdom
/**
 * Milestone 5a on the page under jsdom, with a fake person and the in-memory repository standing for the database
 * (test/deck-repository.test.ts runs the same calls against migration 0001): the adult confirmation (AC-58), saving and
 * editing (AC-59), My decks (AC-60), the sign-in path from a signed-out Save (AC-61), the change of person (AC-62) and
 * My data (AC-70), with the carried TR-sad-1 (saved decks), TR-sad-4 and the recheck's "Untitled deck" nit.
 * e2e/m5.spec.ts runs the same flows in Chromium against a real Postgres.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRAFT_KEY, type Draft } from '../src/core/deck';
import { DECK_LIMIT_SENTENCE } from '../src/core/limits';
import { HIDDEN_WORDS } from '../src/core/messages';
import { seeded } from '../src/core/random';
import type { MakerRequest } from '../src/core/prompt';
import { DRAFT_BY_KEY, PENDING_KEY } from '../src/lib/draft-store';
import { memoryStorage, type Allowance } from '../src/lib/llm';
import type { MakeMode, MakerCalls } from '../src/lib/maker';
import { DeckRefusal, MemoryWorld, type DeckInput, type DeckRepository } from '../src/lib/repository';
import { DELETED_MESSAGE, SIGN_IN_CHANGED, deleteAccountControl, type AccountClient } from '../src/lib/account';
import { mountApp, type App, type AppDeps, type Person } from '../src/ui/app';

const HTML = fs.readFileSync('index.html', 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script type="module"'));
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

let app: App | null = null;
let personCb: ((p: Person | null) => void) | null = null;
let session: Map<string, string>;
let world: MemoryWorld;
let downloads: { name: string; text: string }[];

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

function start(over: Partial<AppDeps> = {}): App {
  document.body.innerHTML = BODY;
  app = mountApp(document.getElementById('app')!, {
    mountSignIn: (el) => {
      el.append(Object.assign(document.createElement('button'), { textContent: 'Sign in with Google' }));
      el.append(Object.assign(document.createElement('button'), { textContent: 'Sign out', className: 'hw-signin-signout' }));
    },
    onPerson: (cb) => {
      personCb = cb;
      cb(null);
    },
    storeFor: () => null,
    decksFor: (p) => world.repository(p.id),
    rng: () => seeded(5),
    setInterval: () => 0,
    clearInterval: () => undefined,
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    nav: {},
    orientation: () => undefined,
    screenAngle: () => 0,
    audio: () => undefined,
    draftStorage: () => ({ getItem: (k) => session.get(k) ?? null, setItem: (k, v) => void session.set(k, v), removeItem: (k) => void session.delete(k) }),
    keyStorage: () => memoryStorage(),
    download: (name, text) => void downloads.push({ name, text }),
    accountControl: () => Object.assign(document.createElement('details'), { innerHTML: '<summary>Delete my account</summary>' }),
    when: (iso) => `when ${iso.slice(0, 10)}`,
    clipboard: () => null,
    ...over,
  });
  return app;
}
/** Who is signed in now, as the live client's session would say at the moment a request leaves (R5a.1-7). */
let whoNow: string | null = null;
const signIn = (id: string) => {
  whoNow = id;
  personCb!({ id, email: `${id.slice(-1)}@example.com` });
};
const pressSignOut = () => {
  document.querySelector<HTMLButtonElement>('#signin .hw-signin-signout')!.click();
  whoNow = null;
  personCb!(null);
};

const main = () => document.querySelector('main')!;
const text = () => main().textContent ?? '';
const buttonNamed = (name: string) => [...main().querySelectorAll('button')].find((b) => !b.hidden && !b.closest('[hidden]') && (b.getAttribute('aria-label') ?? b.textContent)?.trim() === name);
const press = (name: string) => {
  const b = buttonNamed(name);
  if (!b) throw new Error(`no button "${name}" in: ${text()}`);
  b.click();
};
/** Presses a Share button and confirms the share question when it is on show (AC-87: Share asks first). */
const pressShare = async (name = 'Share') => {
  press(name);
  await flush();
  await shareYes();
};
/** Confirms the share question if it is on show. */
async function shareYes() {
  const d = main().querySelector<HTMLElement>('[role="dialog"]');
  if (d?.querySelector('h2')?.textContent !== 'Share this deck?') return;
  [...d.querySelectorAll('button')].find((x) => x.textContent === 'Share deck')!.click();
  await flush();
}
const visit = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const typeInto = (el: HTMLInputElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const dialog = () => main().querySelector<HTMLElement>('[role="dialog"]');
const words = (n: number, p = 'Word') => Array.from({ length: n }, (_, i) => ({ t: `${p} ${i + 1}` }));
const pasted = (cards: { t: string; h?: string }[], over: Partial<Draft> = {}) => session.set(DRAFT_KEY, JSON.stringify({ title: 'Planets', topic: '', cards, source: 'pasted', ...over }));
const decksOf = (id: string) => [...world.decks.values()].filter((d) => d.owner === id);
const callsOf = (fn: string) => world.calls.filter((c) => c.endsWith(` ${fn}`)).length;
const confirmAdult = async () => {
  main().querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!.click();
  press('Confirm and save');
  await flush();
};
const input = (d: DeckInput) => d;

beforeEach(async () => {
  whoNow = null;
  session = new Map();
  world = new MemoryWorld();
  downloads = [];
  history.replaceState(null, '', '/');
  await new Promise((r) => setTimeout(r, 0));
});
afterEach(() => {
  app?.dispose();
  app = null;
  personCb = null;
});

describe('AC-58 the adult confirmation', () => {
  it('asks before the first save, saves nothing until it is confirmed, calls confirm_adult once and never asks again', async () => {
    world.addPerson(A, false);
    pasted(words(6));
    start();
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    expect(dialog()!.textContent).toContain('Accounts are for adults. Are you 18 or older?');
    expect(dialog()!.querySelector('label')!.textContent).toBe('I am 18 or older');
    expect(buttonNamed('Confirm and save')).toBeDefined();
    expect(buttonNamed('Cancel')).toBeDefined();
    expect(dialog()!.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(dialog()!.querySelector('input'));
    // Not ticked: it says so and stays.
    press('Confirm and save');
    await flush();
    expect(dialog()!.textContent).toContain('Tick "I am 18 or older" to go on, or press Cancel.');
    expect(decksOf(A)).toHaveLength(0);
    expect(callsOf('confirm_adult')).toBe(0);
    // Cancel: nothing saved, the focus back on Save.
    press('Cancel');
    await flush();
    expect(dialog()).toBeNull();
    expect(decksOf(A)).toHaveLength(0);
    expect((document.activeElement as HTMLElement).textContent).toBe('Save');
    // Again, ticked: confirmed once and saved.
    press('Save');
    await flush();
    await confirmAdult();
    expect(callsOf('confirm_adult')).toBe(1);
    expect(decksOf(A)).toHaveLength(1);
    expect(location.hash).toBe(`#/edit/${decksOf(A)[0].id}`);
    await flush();
    expect(text()).toContain('Saved to My decks.');
    // An edit and a second save: no dialog, no second confirm_adult.
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Mercury');
    press('Save');
    await flush();
    expect(dialog()).toBeNull();
    expect(text()).toContain('Your changes are saved.');
    expect(decksOf(A)[0].cards[0].t).toBe('Mercury');
    // Share does not ask either, and a new deck saved the same day neither.
    visit('#/edit/new');
    pasted(words(7));
    visit('#/mine');
    visit('#/edit/new');
    await pressShare('Share');
    expect(dialog()).toBeNull();
    expect(callsOf('confirm_adult')).toBe(1);
    expect(decksOf(A)).toHaveLength(2);
  });

  it('Share asks the same question before sharing, and a confirmed person is never asked', async () => {
    world.addPerson(B, false);
    pasted(words(6));
    start();
    signIn(B);
    visit('#/edit/new');
    await pressShare('Share');
    expect(dialog()!.textContent).toContain('Accounts are for adults. Are you 18 or older?');
    press('Cancel');
    await flush();
    expect(decksOf(B)).toHaveLength(0);
    world.addPerson(A, true);
    signIn(A);
    pasted(words(6));
    visit('#/mine');
    visit('#/edit/new');
    press('Save');
    await flush();
    expect(dialog()).toBeNull();
    expect(decksOf(A)).toHaveLength(1);
    expect(callsOf('confirm_adult')).toBe(0);
  });

  it('says on the page that children should not sign in', () => {
    start();
    expect(text()).toContain('Children should not sign in');
    visit('#/mine');
    expect(text()).toContain('Children should not sign in');
  });
});

describe('AC-59 save, change, delete; the limit; a shared deck; the database’s refusals in words', () => {
  it('saves a new deck, changes it, deletes it, and lists them newest-changed first', async () => {
    world.addPerson(A, true);
    pasted(words(6), { title: 'First' });
    start();
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    const first = decksOf(A)[0].id;
    pasted(words(6), { title: 'Second' });
    visit('#/edit/new');
    press('Save');
    await flush();
    visit('#/mine');
    await flush();
    expect([...main().querySelectorAll('.saved-deck h2')].map((h) => h.textContent)).toEqual(['Second', 'First']);
    visit(`#/edit/${first}`);
    await flush();
    typeInto(main().querySelector<HTMLInputElement>('input[id$="-title"]')!, 'First, changed');
    press('Save');
    await flush();
    visit('#/mine');
    await flush();
    expect([...main().querySelectorAll('.saved-deck h2')].map((h) => h.textContent)).toEqual(['First, changed', 'Second']);
    press('Delete deck: Second');
    await flush();
    press('Delete deck');
    await flush();
    expect([...main().querySelectorAll('.saved-deck h2')].map((h) => h.textContent)).toEqual(['First, changed']);
    expect(text()).toContain('Deleted Second.');
  });

  it('RTT-3, R6.F4-2: a deck deleted in another tab: Delete deck says it is not in your decks, never "Deleted", and the list drops it', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    const gone = await repo.create(input({ title: 'Gone', topic: '', cards: words(6), source: 'typed' }));
    await repo.create(input({ title: 'Kept', topic: '', cards: words(6), source: 'typed' }));
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    expect([...main().querySelectorAll('.saved-deck h2')].map((h) => h.textContent).sort()).toEqual(['Gone', 'Kept']);
    // The other tab deletes it.
    await world.repository(A).remove(gone.id);
    press('Delete deck: Gone');
    await flush();
    press('Delete deck');
    await flush();
    expect(text()).toContain('This deck is not in your decks');
    expect(text()).not.toContain('Deleted Gone.');
    expect([...main().querySelectorAll('.saved-deck h2')].map((h) => h.textContent)).toEqual(['Kept']);
  });

  it('RTT-3, the nearest case: a delete that fails (no connection) keeps the row and says so', async () => {
    world.addPerson(A, true);
    await world.repository(A).create(input({ title: 'Kept', topic: '', cards: words(6), source: 'typed' }));
    start({ decksFor: (p) => Object.assign(world.repository(p.id), { remove: () => Promise.reject(new Error('offline')) }) });
    signIn(A);
    visit('#/mine');
    await flush();
    press('Delete deck: Kept');
    await flush();
    press('Delete deck');
    await flush();
    expect(text()).not.toContain('Deleted Kept.');
    expect(text()).not.toContain('This deck is not in your decks');
    expect([...main().querySelectorAll('.saved-deck h2')].map((h) => h.textContent)).toEqual(['Kept']);
  });

  it("refuses the 51st deck with the database's sentence as it is", async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    for (let i = 0; i < 50; i++) await repo.create(input({ title: `D${i}`, topic: '', cards: words(1), source: 'typed' }));
    pasted(words(6));
    start();
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    expect(main().querySelector('.save-outcome')!.textContent).toBe(DECK_LIMIT_SENTENCE);
    expect(decksOf(A)).toHaveLength(50);
  });

  it('a shared deck’s editor says changes show on the link at once, and they do', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    const d = await repo.create(input({ title: 'Class deck', topic: '', cards: words(6), source: 'typed' }));
    const code = await repo.share(d.id);
    start();
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    expect(text()).toContain('Changes show on your link right away');
    expect(main().querySelector<HTMLInputElement>('.share-link')!.value).toBe(`https://share-a-deck.hintwise.org/#/d/${code}`);
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Changed card');
    press('Save');
    await flush();
    expect(await repo.shared(code)).toMatchObject({ status: 'ok', cards: [{ t: 'Changed card' }, ...words(6).slice(1)] });
  });

  it('a not_kid_safe refusal the browser could not see names each failing field with its text and a way to change it', async () => {
    world.addPerson(A, true);
    const real = world.repository(A);
    const d = await real.create(input({ title: 'Zorblax facts', topic: '', cards: words(6), source: 'typed' }));
    await real.share(d.id);
    // The database knows a term an admin added ("zorblax"); the browser's frozen list does not, so the editor marks none.
    const repo: DeckRepository = Object.assign(Object.create(real), {
      update: async () => {
        throw new DeckRefusal('not_kid_safe', 'not_kid_safe', [
          { field: 'Title', category: 'profanity' },
          { field: 'Card 2', category: 'profanity' },
          { field: "Card 2's clue", category: 'profanity' },
        ]);
      },
    });
    start({ decksFor: () => repo });
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    // A marked card before it: the database's "Card 2" is the editor's card 3 (marked cards are not saved, AC-47).
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'shit');
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[2], 'Zorblax');
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-clue')[2], 'A zorblax clue');
    expect(main().querySelectorAll('.card-row.marked')).toHaveLength(1);
    press('Save');
    await flush();
    const out = main().querySelector('.save-outcome')!;
    expect(out.textContent).toContain('Some of this deck is not kid-safe. Change or remove these, then try again:');
    const items = [...out.querySelectorAll('li')].map((li) => li.querySelector('span')!.textContent);
    expect(items).toEqual(['Title: Zorblax facts', 'Card 3: Zorblax', "Card 3's clue: A zorblax clue"]);
    expect(out.textContent).toContain('(rude words)');
    expect(out.textContent).not.toMatch(/failed to save|not_kid_safe/i);
    press('Edit Card 3');
    expect(document.activeElement).toBe(main().querySelectorAll('.card-text')[2]);
    press("Edit Card 3's clue");
    expect(document.activeElement).toBe(main().querySelectorAll('.card-clue')[2]);
    press('Edit Title');
    expect((document.activeElement as HTMLElement).id).toMatch(/-title$/);
  });

  it('a save that cannot reach the database says so in words, and a bad_card refusal names the link', async () => {
    world.addPerson(A, true);
    const real = world.repository(A);
    let fail = true;
    const repo: DeckRepository = Object.assign(Object.create(real), {
      create: async () => {
        if (fail) throw new TypeError('Failed to fetch');
        throw new DeckRefusal('bad_card', 'bad_card', [{ field: 'Topic note', category: 'link' }]);
      },
    });
    pasted(words(6), { topic: 'class page' });
    start({ decksFor: () => repo });
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    expect(main().querySelector('.save-outcome')!.textContent).toBe('We could not reach your decks. Check your connection and try again.');
    expect(text()).not.toContain('Failed to fetch');
    fail = false;
    press('Save');
    await flush();
    expect(main().querySelector('.save-outcome')!.textContent).toContain('Links and email addresses cannot be in a deck.');
    expect(main().querySelector('.save-outcome li span')!.textContent).toBe('Topic note: class page');
  });

  it('TR-sad-4: a shared deck edited below 5 cards cannot be saved, and the editor says why', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    const d = await repo.create(input({ title: 'Five', topic: '', cards: words(5), source: 'typed' }));
    await repo.share(d.id);
    start();
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    press('Remove card 1');
    expect(buttonNamed('Save')!.getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('At least 5 cards to play');
    press('Save');
    await flush();
    expect((await repo.get(d.id))!.cards).toHaveLength(5);
  });
});

describe('AC-60 My decks', () => {
  it('signed out, loading, empty and failed', async () => {
    start();
    visit('#/mine');
    expect(text()).toContain('Sign in to see your saved decks');
    press('Sign in');
    expect(document.activeElement!.textContent).toBe('Sign in with Google');
    world.addPerson(A, true);
    let release: () => void = () => undefined;
    let fails = 1;
    const real = world.repository(A);
    const repo: DeckRepository = Object.assign(Object.create(real), {
      list: () =>
        new Promise((resolve, reject) => {
          release = () => (fails-- > 0 ? reject(new Error('offline')) : resolve(real.list()));
        }),
    });
    app!.dispose();
    start({ decksFor: () => repo });
    signIn(A);
    visit('#/mine');
    expect(text()).toContain('Loading your decks...');
    release();
    await flush();
    expect(text()).toContain('We could not load your decks. Check your connection and try again.');
    expect(text()).not.toContain('offline');
    press('Try again');
    expect(text()).toContain('Loading your decks...');
    release();
    await flush();
    expect(text()).toContain('No decks yet');
    expect([...main().querySelectorAll('a')].find((a) => a.textContent === 'Make a deck')!.getAttribute('href')).toBe('#/make');
  });

  it('three decks: title, count, source, sharing state with the hidden reason, last change, and the buttons', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    const typed = await repo.create(input({ title: 'Typed deck', topic: '', cards: words(6), source: 'typed' }));
    const made = await repo.create(input({ title: 'Made deck', topic: 'Planets', cards: words(30), source: 'generated' }));
    await repo.share(made.id);
    const hidden = await repo.create(input({ title: 'Hidden deck', topic: '', cards: words(12), source: 'copied' }));
    await repo.share(hidden.id);
    Object.assign(world.decks.get(hidden.id)!, { status: 'hidden', hiddenReason: 'reports' });
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    const rows = [...main().querySelectorAll<HTMLElement>('.saved-deck')];
    expect(rows.map((r) => r.querySelector('h2')!.textContent)).toEqual(['Hidden deck', 'Made deck', 'Typed deck']);
    expect(rows.map((r) => r.querySelector('.deck-meta')!.textContent)).toEqual(['12 cards · Copied · Hidden', '30 cards · Made from a topic · Shared', '6 cards · Typed · Not shared']);
    expect(rows[0].querySelector('.hidden-reason')!.textContent).toBe(HIDDEN_WORDS.reports);
    expect(rows[1].querySelector('.hidden-reason')).toBeNull();
    expect(rows[2].textContent).toContain(`Last changed when ${typed.updatedAt.slice(0, 10)}`);
    const names = (r: HTMLElement) => [...r.querySelectorAll('button')].map((b) => b.textContent);
    expect(names(rows[2])).toEqual(['Play', 'Edit', 'Duplicate', 'Share', 'Delete deck']);
    expect(names(rows[1])).toEqual(['Play', 'Edit', 'Duplicate', 'Stop sharing', 'Delete deck']);
    // A hidden deck: no Share, but Duplicate (AC-60, AC-67).
    expect(names(rows[0])).toEqual(['Play', 'Edit', 'Duplicate', 'Delete deck']);
    expect([...main().querySelectorAll('a')].find((x) => x.textContent === 'My data')!.getAttribute('href')).toBe('#/data');
  });

  it('the three hidden reasons in words', () => {
    expect(HIDDEN_WORDS).toEqual({
      reports: 'Hidden for review after reports from people with the link. The old link no longer plays.',
      admin: 'Hidden by a HintWise admin. The old link no longer plays.',
      term: 'Hidden because a word in it is now on the kid-safe list. The old link no longer plays.',
    });
  });

  it('Duplicate makes a new unshared copy (of a hidden deck too), titled "Copy of" and cut to 60', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    const long = 'L'.repeat(58);
    const d = await repo.create(input({ title: long, topic: 'A note', cards: [{ t: 'Cat', h: 'Purrs' }, ...words(5)], source: 'pasted' }));
    await repo.share(d.id);
    Object.assign(world.decks.get(d.id)!, { status: 'hidden', hiddenReason: 'term' });
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    press(`Duplicate: ${long}`);
    await flush();
    const copy = decksOf(A).find((x) => x.id !== d.id)!;
    expect(copy).toMatchObject({ title: `Copy of ${long}`.slice(0, 60), topic: 'A note', cards: [{ t: 'Cat', h: 'Purrs' }, ...words(5)], source: 'copied', status: 'ok', shareCode: null });
    expect(copy.title).toHaveLength(60);
    expect(text()).toContain(`Made Copy of ${'L'.repeat(52)}.`);
    // The copy can be shared again, and gets a new link.
    await pressShare(`Share: ${copy.title}`);
    expect(world.decks.get(copy.id)!.shareCode).toMatch(/^[23456789a-z]{12}$/);
    expect(world.decks.get(copy.id)!.shareCode).not.toBe(world.decks.get(d.id)!.shareCode);
    expect(main().querySelector<HTMLInputElement>('.share-link')!.value).toContain('#/d/');
  });

  it('Delete asks first; Cancel keeps the deck; Play and Edit open the deck; Stop sharing asks and says the link is dead', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    const d = await repo.create(input({ title: 'Animals', topic: '', cards: words(8), source: 'typed' }));
    const code = await repo.share(d.id);
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    press('Delete deck: Animals');
    expect(dialog()!.textContent).toContain('Delete "Animals"? This cannot be undone.');
    press('Cancel');
    await flush();
    expect(world.decks.has(d.id)).toBe(true);
    press('Stop sharing: Animals');
    press('Stop sharing');
    await flush();
    expect(text()).toContain('Sharing stopped. The old link no longer works.');
    expect(await repo.shared(code)).toEqual({ status: 'not_found' });
    expect(main().querySelector('.deck-meta')!.textContent).toContain('Not shared');
    press('Play: Animals');
    await flush();
    expect(location.hash).toBe(`#/mine/${d.id}/phone`);
    expect(buttonNamed('Start round')).toBeDefined();
    visit(`#/mine/${d.id}`);
    await flush();
    expect(main().querySelector('h1')!.textContent).toBe('Animals');
    expect(buttonNamed('Play the imposter game')).toBeDefined();
    visit('#/mine');
    await flush();
    press('Edit: Animals');
    await flush();
    expect(main().querySelectorAll<HTMLInputElement>('.card-text')[0].value).toBe('Word 1');
    visit('#/edit/00000000-0000-4000-8000-0000000000ff');
    await flush();
    expect(main().querySelector('h1')!.textContent).toBe('This deck is not in your decks');
  });

  it('TR-sad-1 and the recheck’s nit: a saved title is drawn without direction controls, and an invisible one as "Untitled deck"', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    await repo.create(input({ title: '\u202Etihs', topic: '', cards: words(6), source: 'typed' }));
    await repo.create(input({ title: '\u00a0\u200b', topic: '', cards: words(6), source: 'typed' }));
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    expect([...main().querySelectorAll('.saved-deck h2')].map((h) => h.textContent)).toEqual(['Untitled deck', 'tihs']);
    expect(text()).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
  });
});

describe('AC-61 a signed-out Save waits for the sign-in', () => {
  it('the emailed code: the same deck is saved after sign-in and the adult question', async () => {
    world.addPerson(A, false);
    pasted(words(6), { title: 'Waiting deck' });
    start();
    visit('#/edit/new');
    press('Save');
    await flush();
    expect(text()).toContain('Sign in to save your deck. It stays in this tab while you sign in, and is saved when you are back.');
    expect(session.get(PENDING_KEY)).toBe('save');
    expect(document.activeElement!.textContent).toBe('Sign in with Google');
    // The live check's observation (D-176): the focus is at the top, so the sentence is there too, right under the heading.
    const top = main().querySelector('h1')!.nextElementSibling!;
    expect(top.className).toBe('signin-needed');
    expect(top.textContent).toBe('Sign in to save your deck. It stays in this tab while you sign in, and is saved when you are back.');
    expect(top.querySelector('[role]')).toBeNull();
    signIn(A);
    await flush();
    expect(location.hash).toBe('#/edit/new');
    expect(dialog()).not.toBeNull();
    await confirmAdult();
    expect(decksOf(A).map((d) => d.title)).toEqual(['Waiting deck']);
    expect(session.has(PENDING_KEY)).toBe(false);
    expect(session.has(DRAFT_KEY)).toBe(false);
  });

  it('Google: back at /?code= without the route, a reload there keeps the draft and the pending save, and the save completes', async () => {
    world.addPerson(A, false);
    pasted(words(6), { title: 'Google deck' });
    start();
    visit('#/edit/new');
    await pressShare('Share');
    expect(session.get(PENDING_KEY)).toBe('share');
    // m6 acceptance, observation 3: a waiting Share asks "Share this deck?" after the sign-in, so it promises no save.
    expect(text()).toContain('Sign in to share your deck. It stays in this tab while you sign in, and you are asked whether to share it when you are back.');
    expect(main().querySelector('.signin-needed')!.textContent).toBe('Sign in to share your deck. It stays in this tab while you sign in, and you are asked whether to share it when you are back.');
    expect(text()).not.toContain('is saved when you are back');
    // Google's sign-in leaves the page and comes back to the address without the route.
    app!.dispose();
    history.replaceState(null, '', '/?code=fake');
    start();
    expect(location.hash).toBe('#/edit/new');
    expect(main().querySelectorAll<HTMLInputElement>('.card-text')).toHaveLength(6);
    signIn(A);
    await flush();
    expect(dialog()).not.toBeNull();
    // A reload while the question is open: neither the draft nor the pending action is lost.
    app!.dispose();
    history.replaceState(null, '', '/?code=fake');
    start();
    expect(location.hash).toBe('#/edit/new');
    expect(session.get(PENDING_KEY)).toBe('share');
    expect(JSON.parse(session.get(DRAFT_KEY)!).title).toBe('Google deck');
    signIn(A);
    await flush();
    await confirmAdult();
    await shareYes();
    expect(decksOf(A)).toHaveLength(1);
    expect(decksOf(A)[0].shareCode).toMatch(/^[23456789a-z]{12}$/);
    await flush();
    expect(main().querySelector<HTMLInputElement>('.share-link')!.value).toBe(`https://share-a-deck.hintwise.org/#/d/${decksOf(A)[0].shareCode}`);
    expect(session.has(PENDING_KEY)).toBe(false);
  });

  it('home without ?code= is not sent to the editor, and a blocked resumed Save ends the pending action', async () => {
    world.addPerson(A, true);
    pasted(words(3), { title: 'Short' });
    session.set(PENDING_KEY, 'save');
    start();
    expect(location.hash).toBe('');
    signIn(A);
    await flush();
    expect(location.hash).toBe('#/edit/new');
    expect(decksOf(A)).toHaveLength(0);
    expect(session.has(PENDING_KEY)).toBe(false);
  });
});

describe('AC-62 a change of person on the same page', () => {
  interface Held extends MakerCalls {
    asks: { req: MakerRequest; mode: MakeMode; signal: AbortSignal }[];
    release(v: unknown): void;
  }
  const allowance = (left: number): Allowance => ({ allowed: true, scope: null, resets_at: null, calls_left: left, limits: [] });
  function heldMaker(): Held {
    let r: (v: never) => void = () => undefined;
    const m: Held = {
      asks: [],
      release: (v) => r(v as never),
      ask: (req, mode, signal) => {
        m.asks.push({ req, mode, signal });
        return new Promise((res) => (r = res)) as ReturnType<MakerCalls['ask']>;
      },
      check: async () => allowance(m.asks.length ? 9 : 3),
    };
    return m;
  }

  it('nothing of A’s is left in the page, sessionStorage or Undo once A signs out and B signs in; B sees only B’s decks', async () => {
    world.addPerson(A, true);
    world.addPerson(B, true);
    await world.repository(A).create(input({ title: 'Alpha private', topic: '', cards: words(6, 'Alfa'), source: 'typed' }));
    await world.repository(B).create(input({ title: 'Bravo deck', topic: '', cards: words(6), source: 'typed' }));
    start();
    signIn(A);
    pasted(words(8, 'Secret'), { title: 'Alpha draft' });
    visit('#/edit/new');
    press('Remove card 1');
    expect(buttonNamed('Undo')!.getAttribute('aria-disabled')).toBeNull();
    expect(session.get(DRAFT_BY_KEY)).toBe(A);
    pressSignOut();
    signIn(B);
    await flush();
    expect(text()).not.toContain('Secret');
    // The editor on the screen keeps an empty draft for whoever is signed in now; nothing of A's is left.
    expect(session.get(DRAFT_BY_KEY)).not.toBe(A);
    expect([...session.values()].join(' ')).not.toMatch(/Secret|Alpha/);
    expect(JSON.parse(session.get(DRAFT_KEY) ?? '{"cards":[]}').cards).toEqual([]);
    press('Undo');
    expect(main().querySelectorAll('.card-text')).toHaveLength(0);
    visit('#/mine');
    await flush();
    expect(text()).toContain('Bravo deck');
    expect(text()).not.toContain('Alpha');
  });

  it('A’s pending save (the question open) is dropped, and an answer that arrives after the change lands nowhere', async () => {
    world.addPerson(A, false);
    world.addPerson(B, true);
    pasted(words(6), { title: 'Alpha deck' });
    start();
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    expect(dialog()).not.toBeNull();
    pressSignOut();
    signIn(B);
    await flush();
    expect(dialog()).toBeNull();
    expect(decksOf(A)).toHaveLength(0);
    expect(decksOf(B)).toHaveLength(0);
    // A save of A's in flight when B signs in: its answer is dropped, B's page does not open A's deck.
    world.addPerson(A, true);
    pressSignOut();
    signIn(A);
    pasted(words(6), { title: 'Alpha two' });
    let finish: () => void = () => undefined;
    const real = world.repository(A);
    const slow: DeckRepository = Object.assign(Object.create(real), { create: (d: DeckInput) => new Promise((res) => (finish = () => res(real.create(d)))) });
    app!.dispose();
    start({ decksFor: (p) => (p.id === A ? slow : world.repository(p.id)) });
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    pressSignOut();
    signIn(B);
    finish();
    await flush();
    expect(location.hash).toBe('#/edit/new');
    expect(text()).not.toContain('Alpha two');
    expect(text()).not.toContain('Saved to My decks.');
  });

  it('A’s draft stays when the library reports nobody without "Sign out", and goes when another person signs in', async () => {
    start();
    signIn(A);
    pasted(words(6), { title: 'Kept' });
    visit('#/edit/new');
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Edited by A');
    expect(session.get(DRAFT_BY_KEY)).toBe(A);
    personCb!(null);
    expect(JSON.parse(session.get(DRAFT_KEY)!).title).toBe('Kept');
    signIn(A);
    expect(JSON.parse(session.get(DRAFT_KEY)!).title).toBe('Kept');
    personCb!(null);
    signIn(B);
    expect(session.get(DRAFT_KEY) ?? '').not.toContain('Kept');
    expect(main().querySelectorAll('.card-text')).toHaveLength(0);
  });

  it('a draft made while signed out is kept for whoever signs in, and becomes theirs', () => {
    pasted(words(6), { title: 'Anyone' });
    start();
    visit('#/edit/new');
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Typed signed out');
    expect(session.has(DRAFT_BY_KEY)).toBe(false);
    signIn(B);
    expect(JSON.parse(session.get(DRAFT_KEY)!).cards[0].t).toBe('Typed signed out');
    expect(session.get(DRAFT_BY_KEY)).toBe(B);
    expect(main().querySelectorAll<HTMLInputElement>('.card-text')[0].value).toBe('Typed signed out');
  });

  it('a signed-out draft taken by a person who signs in on another screen is theirs, so it does not pass on to the next', () => {
    pasted(words(6), { title: 'Taken on home' });
    start();
    signIn(A);
    expect(session.get(DRAFT_BY_KEY)).toBe(A);
    personCb!(null);
    signIn(B);
    expect(session.has(DRAFT_KEY)).toBe(false);
  });

  it('a make still running when A signs out is cancelled and dropped; B sees B’s allowance, not A’s', async () => {
    const maker = heldMaker();
    start({ maker });
    signIn(A);
    visit('#/make');
    await flush();
    expect(text()).toContain('3 deck makes left today');
    const topicLabel = [...main().querySelectorAll('label')].find((l) => l.textContent === 'Topic')!;
    typeInto(document.getElementById(topicLabel.htmlFor) as HTMLInputElement, 'Planets');
    press('Make a deck');
    await flush();
    expect(maker.asks).toHaveLength(1);
    expect(maker.asks[0].signal.aborted).toBe(false);
    pressSignOut();
    signIn(B);
    await flush();
    expect(maker.asks[0].signal.aborted).toBe(true);
    maker.release({ content: [{ type: 'text', text: JSON.stringify({ refused: false, cards: words(20, 'Planet') }) }], stop_reason: 'end_turn' } as unknown);
    await flush();
    expect(location.hash).toBe('#/make');
    expect(session.get(DRAFT_KEY) ?? '').not.toContain('Planet');
    expect(text()).not.toContain('Planet 1');
    expect(text()).toContain('9 deck makes left today');
    expect(text()).not.toContain('3 deck makes left today');
  });
});

describe('AC-70 My data', () => {
  it('signed out, it says to sign in', () => {
    start();
    visit('#/data');
    expect(text()).toContain('Sign in to download or delete your saved decks.');
  });

  it('downloads the export as share-a-deck-decks.json; deletes every deck after DELETE is typed; Delete my account is there', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    for (const t of ['One', 'Two', 'Three']) await repo.create(input({ title: t, topic: '', cards: words(6), source: 'typed' }));
    world.addPerson(B, true);
    await world.repository(B).create(input({ title: 'Not mine', topic: '', cards: words(6), source: 'typed' }));
    start();
    signIn(A);
    visit('#/data');
    expect(text()).toContain('Delete my account');
    press('Download my decks');
    await flush();
    expect(downloads).toHaveLength(1);
    expect(downloads[0].name).toBe('share-a-deck-decks.json');
    const data = JSON.parse(downloads[0].text);
    expect(data.format).toBe('share-a-deck-export-1');
    expect(data.decks.map((d: { title: string }) => d.title)).toEqual(['One', 'Two', 'Three']);
    expect(downloads[0].text).not.toContain('Not mine');
    press('Delete all my decks');
    const box = dialog()!.querySelector<HTMLInputElement>('input')!;
    expect(document.activeElement).toBe(box);
    expect(dialog()!.textContent).toContain('Type DELETE to confirm');
    box.value = 'delete';
    dialog()!.querySelector<HTMLButtonElement>('button.primary')!.click();
    await flush();
    expect(dialog()!.textContent).toContain('Type DELETE in capitals to confirm.');
    expect(decksOf(A)).toHaveLength(3);
    box.value = 'DELETE';
    dialog()!.querySelector<HTMLButtonElement>('button.primary')!.click();
    await flush();
    expect(text()).toContain('3 decks deleted.');
    expect(decksOf(A)).toHaveLength(0);
    expect(decksOf(B)).toHaveLength(1);
    visit('#/mine');
    await flush();
    expect(text()).toContain('No decks yet');
  });

  it('a failure says so in words', async () => {
    world.addPerson(A, true);
    const real = world.repository(A);
    const repo: DeckRepository = Object.assign(Object.create(real), { exportData: () => Promise.reject(new Error('boom')), deleteAll: () => Promise.reject(new Error('boom')) });
    start({ decksFor: () => repo });
    signIn(A);
    visit('#/data');
    press('Download my decks');
    await flush();
    expect(text()).toContain('We could not reach your data. Check your connection and try again.');
    expect(text()).not.toContain('boom');
    expect(downloads).toHaveLength(0);
  });

  it('AC-78: "Getting your decks..." while the file is read; a failure offers "Try again", which reads again; a file with no decks says so; a failed delete asks again', async () => {
    world.addPerson(A, true);
    const real = world.repository(A);
    let failing = true;
    let release: () => void = () => undefined;
    const repo: DeckRepository = Object.assign(Object.create(real), {
      exportData: () => (failing ? Promise.reject(new Error('boom')) : new Promise((r) => (release = () => r(real.exportData())))),
      deleteAll: () => Promise.reject(new Error('boom')),
    });
    start({ decksFor: () => repo });
    signIn(A);
    visit('#/data');
    press('Download my decks');
    expect(text()).toContain('Getting your decks...');
    await flush();
    expect(text()).toContain('We could not reach your data. Check your connection and try again.');
    failing = false;
    press('Try again');
    expect(text()).toContain('Getting your decks...');
    release();
    await flush();
    expect(downloads).toHaveLength(1);
    expect(text()).toContain('Your decks are downloaded as share-a-deck-decks.json.');
    expect(text()).toContain('You have no saved decks yet, so the file holds none.');
    // The nearest case: with a deck, the empty sentence is not shown.
    await real.create(input({ title: 'Planets', topic: '', cards: words(6), source: 'typed' }));
    press('Download my decks');
    release();
    await flush();
    expect(downloads).toHaveLength(2);
    expect(text()).not.toContain('the file holds none');
    // A failed "Delete all my decks": "Try again" asks the DELETE question again, never deletes without it.
    press('Delete all my decks');
    main().querySelector<HTMLInputElement>('#delete-all-word')!.value = 'DELETE';
    dialog()!.querySelector<HTMLButtonElement>('button.primary')!.click();
    await flush();
    expect(text()).toContain('We could not reach your data.');
    press('Try again');
    expect(dialog()!.textContent).toContain('Type DELETE to confirm');
    expect(main().querySelector<HTMLInputElement>('#delete-all-word')!.value).toBe('');
  });
});

describe('My decks: refusals and failures in words', () => {
  it('Duplicate at 50 decks says the database’s sentence; Share of a short deck says why; a failed delete says so', async () => {
    world.addPerson(A, true);
    const real = world.repository(A);
    const few = await real.create(input({ title: 'Short', topic: '', cards: words(3), source: 'typed' }));
    for (let i = 0; i < 49; i++) await real.create(input({ title: `D${i}`, topic: '', cards: words(1), source: 'typed' }));
    let failRemove = true;
    const repo: DeckRepository = Object.assign(Object.create(real), { remove: (id: string) => (failRemove ? Promise.reject(new Error('offline')) : real.remove(id)) });
    start({ decksFor: () => repo });
    signIn(A);
    visit('#/mine');
    await flush();
    press('Duplicate: Short');
    await flush();
    expect(main().querySelector('.library-status')!.textContent).toBe(DECK_LIMIT_SENTENCE);
    await pressShare('Share: Short');
    expect(main().querySelector('.library-status')!.textContent).toBe('A deck needs at least 5 cards to be shared.');
    press('Delete deck: Short');
    press('Delete deck');
    await flush();
    expect(main().querySelector('.library-status')!.textContent).toBe('We could not reach your decks. Check your connection and try again.');
    expect(world.decks.has(few.id)).toBe(true);
    failRemove = false;
  });

  it('the default download makes a file link and clicks it', async () => {
    world.addPerson(A, true);
    const made: string[] = [];
    const clicked: string[] = [];
    const url = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void };
    url.createObjectURL = (b: Blob) => (made.push(b.type), 'blob:x');
    url.revokeObjectURL = () => undefined;
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      clicked.push(this.download);
    };
    try {
      start({ download: undefined });
      signIn(A);
      visit('#/data');
      press('Download my decks');
      await flush();
      expect(made).toEqual(['application/json']);
      expect(clicked).toEqual(['share-a-deck-decks.json']);
    } finally {
      HTMLAnchorElement.prototype.click = click;
    }
  });
});

describe('a person reported before the first screen is drawn', () => {
  it('is taken without an error, and their decks are listed', async () => {
    world.addPerson(A, true);
    await world.repository(A).create(input({ title: 'Early', topic: '', cards: words(6), source: 'typed' }));
    history.replaceState(null, '', '#/mine');
    start({ onPerson: (cb) => cb({ id: A, email: 'a@example.com' }) });
    await flush();
    expect(text()).toContain('Early');
  });
});


/**
 * A repository that, like the live one (one supabase-js client), acts for whoever is signed in when each call leaves,
 * not for the person it was made for. `hold` keeps a call waiting until its gate is opened (R5a.1-7).
 */
function sessionRepo(hold: Partial<Record<keyof DeckRepository, Promise<void>>> = {}): DeckRepository {
  return new Proxy({} as DeckRepository, {
    get: (_t, k: string) =>
      async (...args: unknown[]) => {
        await hold[k as keyof DeckRepository];
        const r = world.repository(whoNow ?? 'nobody') as unknown as Record<string, (...a: unknown[]) => unknown>;
        return r[k](...args);
      },
  });
}
const gate = () => {
  let open: () => void = () => undefined;
  const p = new Promise<void>((r) => (open = r));
  return { p, open: () => open() };
};

describe('round 1 fixes: a Share of a new deck that saved it (R5a.1-1, M5a-D1)', () => {
  const cases: [string, (real: DeckRepository) => Partial<DeckRepository>, string][] = [
    ['sharing_blocked', () => ({ share: () => Promise.reject(new DeckRefusal('sharing_blocked')) }), 'A HintWise admin has turned off sharing'],
    ['a term only the database knows', () => ({ share: () => Promise.reject(new DeckRefusal('not_kid_safe', 'not_kid_safe', [{ field: 'Card 2', category: 'profanity' }])) }), 'Card 2: Word 2 (rude words)'],
    ['a lost share_deck', () => ({ share: () => Promise.reject(new TypeError('Failed to fetch')) }), 'We could not reach your decks.'],
  ];
  for (const [name, fail, words_] of cases) {
    it(`${name}: the deck is saved once, its editor opens with the answer, and Save and Share again keep one deck`, async () => {
      world.addPerson(A, true);
      const real = world.repository(A);
      let failing = true;
      const broken = fail(real);
      const repo: DeckRepository = Object.assign(Object.create(real), { share: (id: string) => (failing ? broken.share!(id) : real.share(id)) });
      pasted(words(6), { title: 'Planets' });
      start({ decksFor: () => repo });
      signIn(A);
      visit('#/edit/new');
      await pressShare('Share');
      expect(decksOf(A)).toHaveLength(1);
      const id = decksOf(A)[0].id;
      expect(location.hash).toBe(`#/edit/${id}`);
      expect(text()).toContain('Saved to My decks.');
      expect(main().querySelector('.save-outcome')!.textContent).toContain(words_);
      if (name.startsWith('a term')) {
        press('Edit Card 2');
        expect(document.activeElement).toBe(main().querySelectorAll('.card-text')[1]);
      }
      expect(session.get(DRAFT_KEY) ?? '').not.toContain('Planets');
      press('Save');
      await flush();
      expect(decksOf(A)).toHaveLength(1);
      failing = false;
      await pressShare('Share');
      expect(decksOf(A)).toHaveLength(1);
      expect(decksOf(A)[0].shareCode).toMatch(/^[23456789a-z]{12}$/);
    });
  }
});

describe('round 1 fixes: AC-48 on both editors (R5a.1-2, Manager’s REJECT)', () => {
  it('a saved deck’s Play and "More ways to play" open that deck, with another draft in the tab and with none; unsaved changes hold Play back', async () => {
    world.addPerson(A, true);
    const d = await world.repository(A).create(input({ title: 'Saved planets', topic: '', cards: words(6, 'Planet'), source: 'typed' }));
    pasted(words(6, 'Other'), { title: 'Other deck' });
    start();
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    press('Play');
    await flush();
    expect(location.hash).toBe(`#/mine/${d.id}/phone`);
    expect(text()).toContain('Saved planets');
    expect(text()).not.toContain('Other deck');
    visit(`#/edit/${d.id}`);
    await flush();
    press('More ways to play');
    await flush();
    expect(location.hash).toBe(`#/mine/${d.id}`);
    expect(main().querySelector('h1')!.textContent).toBe('Saved planets');
    // An unsaved change: Play waits, and says why; after Save it plays the changed deck.
    session.delete(DRAFT_KEY);
    visit(`#/edit/${d.id}`);
    await flush();
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Mercury');
    expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBe('true');
    expect(buttonNamed('More ways to play')!.getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('Save your changes to play them.');
    press('Play');
    expect(location.hash).toBe(`#/edit/${d.id}`);
    press('Save');
    await flush();
    expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBeNull();
    press('Play');
    await flush();
    expect(location.hash).toBe(`#/mine/${d.id}/phone`);
    expect(world.decks.get(d.id)!.cards[0].t).toBe('Mercury');
  });

  it('the unsaved deck’s Play still opens #/draft/phone', () => {
    pasted(words(6));
    start();
    visit('#/edit/new');
    press('Play');
    expect(location.hash).toBe('#/draft/phone');
  });
});

describe('round 1 fixes: the editor of a hidden deck (R5a.1-3, M5a-D2)', () => {
  for (const reason of ['reports', 'admin', 'term'] as const) {
    it(`hidden for ${reason}: no share panel, no "Changes show", no Share; the reason and how to share a copy`, async () => {
      world.addPerson(A, true);
      const repo = world.repository(A);
      const d = await repo.create(input({ title: 'Hidden', topic: '', cards: words(6), source: 'typed' }));
      await repo.share(d.id);
      Object.assign(world.decks.get(d.id)!, { status: 'hidden', hiddenReason: reason });
      start();
      signIn(A);
      visit(`#/edit/${d.id}`);
      await flush();
      expect(text()).not.toContain('Shared. Anyone with the link');
      expect(main().querySelector('.share-link')).toBeNull();
      expect(main().querySelector<HTMLElement>('.changes-note')!.hidden).toBe(true);
      expect(buttonNamed('Share')).toBeUndefined();
      expect(text()).toContain(HIDDEN_WORDS[reason]);
      expect(text()).toContain('Duplicate it to share a copy.');
      expect(buttonNamed('Save')).toBeDefined();
    });
  }
});

describe('round 1 fixes: the smaller ones', () => {
  it('M5a-D3: #/make says the sign-in is for adults where it asks to sign in', () => {
    start();
    visit('#/make');
    expect(text()).toContain('Sign in, or use your own key');
    expect(text()).toContain('Children should not sign in');
  });

  it('R5a.1-4: Duplicate and Share pressed twice run once', async () => {
    world.addPerson(A, true);
    await world.repository(A).create(input({ title: 'Planets', topic: '', cards: words(6), source: 'typed' }));
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    const dup = buttonNamed('Duplicate: Planets')!;
    dup.click();
    dup.click();
    await flush();
    expect(decksOf(A).map((x) => x.title).sort()).toEqual(['Copy of Planets', 'Planets']);
    const share = buttonNamed('Share: Planets')!;
    share.click();
    share.click();
    await flush();
    // One question, however many presses: the second press is held while the first is under way.
    expect(main().querySelectorAll('[role="dialog"]')).toHaveLength(1);
    await shareYes();
    expect(callsOf('share_deck')).toBe(1);
    // The focus goes to the new link, not to the page's body (Manager's observation 1).
    expect(document.activeElement).toBe(main().querySelector('.share-link'));
  });

  it('Manager’s observations 1 to 3: Cancel first in Delete and Stop sharing; the heading after Duplicate and Stop sharing; Sign in on a saved deck’s routes', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    const d = await repo.create(input({ title: 'Animals', topic: '', cards: words(6), source: 'typed' }));
    await repo.share(d.id);
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    press('Delete deck: Animals');
    expect((document.activeElement as HTMLElement).textContent).toBe('Cancel');
    press('Cancel');
    await flush();
    press('Stop sharing: Animals');
    expect((document.activeElement as HTMLElement).textContent).toBe('Cancel');
    dialog()!.querySelector<HTMLButtonElement>('button.primary')!.click();
    await flush();
    expect(document.activeElement).toBe(main().querySelector('h1'));
    buttonNamed('Duplicate: Animals')!.focus();
    press('Duplicate: Animals');
    await flush();
    expect(document.activeElement).toBe(main().querySelector('h1'));
    pressSignOut();
    for (const h of [`#/mine/${d.id}`, `#/edit/${d.id}`]) {
      visit(h);
      expect(buttonNamed('Sign in')).toBeDefined();
    }
  });

  it('R5a.1-5: after "Delete my account" on My data, the signed-out page says the account is deleted', async () => {
    world.addPerson(A, true);
    let done: (m: string) => void = () => undefined;
    start({ accountControl: (onDone) => ((done = onDone), Object.assign(document.createElement('details'), { innerHTML: '<summary>Delete my account</summary>' })) });
    signIn(A);
    visit('#/data');
    // The platform's function ends the session before it answers.
    pressSignOut();
    expect(text()).toContain('Sign in to download or delete your saved decks.');
    done(DELETED_MESSAGE);
    expect(text()).toContain(DELETED_MESSAGE);
    visit('#/mine');
    visit('#/data');
    expect(text()).not.toContain('are deleted');
  });

  it('"Delete my account" on My data deletes nobody when the session is no longer the shown person\'s', async () => {
    world.addPerson(A, true);
    let session = A;
    const sent: unknown[] = [];
    const client = { auth: { getSession: async () => ({ data: { session: { access_token: `${session}-token`, user: { id: session } } }, error: null }), signOut: async () => ({ error: null }) } } as unknown as AccountClient;
    const env = { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: 'anon' };
    const send = (async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ status: 'error', message: 'Not now.' }), { status: 500 }))) as unknown as typeof fetch;
    start({ accountControl: (onDone, personId) => deleteAccountControl({ client, env, fetch: send, expectedUserId: personId, onDone }) });
    signIn(A);
    visit('#/data');
    const box = main().querySelector('.hw-account-delete')!;
    const word = box.querySelector('input')!;
    word.value = 'DELETE';
    word.dispatchEvent(new Event('input'));
    const pressDelete = () => box.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const said = () => box.querySelector('[role="status"]')!.textContent;
    // Another tab signed B in; this page was not told.
    session = B;
    pressDelete();
    await vi.waitFor(() => expect(said()).toBe(SIGN_IN_CHANGED));
    expect(sent).toEqual([]);
    // The same press with A's own session goes out, for A.
    session = A;
    pressDelete();
    await vi.waitFor(() => expect(said()).toBe('Not now.'));
    expect(sent).toEqual([{ confirm: 'DELETE', expectedUserId: A }]);
  });

  it('R5a.1-6: until the library says who is signed in, the person’s screens say they are checking, not "Sign in"', async () => {
    world.addPerson(A, true);
    await world.repository(A).create(input({ title: 'Mine', topic: '', cards: words(6), source: 'typed' }));
    let report: (p: Person | null) => void = () => undefined;
    for (const h of ['#/mine', '#/data', '#/edit/00000000-0000-4000-8000-000000000001', '#/mine/00000000-0000-4000-8000-000000000001/phone']) {
      app?.dispose();
      history.replaceState(null, '', h);
      start({ onPerson: (cb) => (report = cb) });
      expect(text(), h).toContain('Checking your sign-in...');
      expect(text(), h).not.toContain('Sign in to');
    }
    app!.dispose();
    history.replaceState(null, '', '#/mine');
    start({ onPerson: (cb) => (report = cb) });
    report({ id: A, email: 'a@example.com' });
    await flush();
    expect(text()).toContain('Mine');
    app!.dispose();
    start({ onPerson: (cb) => (report = cb) });
    report(null);
    expect(text()).toContain('Sign in to see your saved decks');
  });
});

describe('round 1 fixes: the guards the mutation pass left without a test (R5a.1-7)', () => {
  it('(b) an adult check answered after B signed in does not save A’s deck under B’s session', async () => {
    world.addPerson(A, true);
    world.addPerson(B, true);
    const g = gate();
    pasted(words(6), { title: 'Alpha deck' });
    start({ decksFor: () => sessionRepo({ adultConfirmed: g.p }) });
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    pressSignOut();
    signIn(B);
    g.open();
    await flush();
    expect(decksOf(B)).toHaveLength(0);
    expect(decksOf(A)).toHaveLength(0);
  });

  it('(a) a confirmation answered after B signed in does not save A’s deck under B’s session', async () => {
    world.addPerson(A, false);
    world.addPerson(B, true);
    const g = gate();
    pasted(words(6), { title: 'Alpha deck' });
    start({ decksFor: () => sessionRepo({ confirmAdult: g.p }) });
    signIn(A);
    visit('#/edit/new');
    press('Save');
    await flush();
    const box = dialog()!;
    box.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    box.querySelector<HTMLButtonElement>('button.primary')!.click();
    await flush();
    pressSignOut();
    signIn(B);
    g.open();
    await flush();
    expect(decksOf(B)).toHaveLength(0);
  });

  it('(c) Save pressed twice while the first is under way saves once', async () => {
    world.addPerson(A, true);
    pasted(words(6), { title: 'Once' });
    start();
    signIn(A);
    visit('#/edit/new');
    const save = buttonNamed('Save')!;
    save.click();
    save.click();
    await flush();
    expect(decksOf(A)).toHaveLength(1);
  });

  it('(d) a pending Save that the database refuses after sign-in is over: it is not pressed again at the next sign-in', async () => {
    world.addPerson(A, true);
    const repo = world.repository(A);
    for (let i = 0; i < 50; i++) await repo.create(input({ title: `D${i}`, topic: '', cards: words(1), source: 'typed' }));
    pasted(words(6), { title: 'Fifty-first' });
    start();
    visit('#/edit/new');
    press('Save');
    signIn(A);
    await flush();
    expect(main().querySelector('.save-outcome')!.textContent).toBe(DECK_LIMIT_SENTENCE);
    expect(session.has(PENDING_KEY)).toBe(false);
  });

  it('(e) after a "Sign out", a later session lost without one keeps the next person’s draft', () => {
    start();
    signIn(A);
    pressSignOut();
    signIn(B);
    pasted(words(6), { title: 'Bravo draft' });
    visit('#/edit/new');
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Bravo card');
    whoNow = null;
    personCb!(null);
    expect(session.get(DRAFT_KEY) ?? '').toContain('Bravo card');
  });
});

/** The page holds `s` anywhere: its text, an attribute, or a box's value (a share link is in a box). */
const pageHas = (s: string) => main().innerHTML.includes(s) || [...main().querySelectorAll('input')].some((i) => i.value.includes(s));
/** A's repository whose reads of any deck but `keep` are lost while `lost.on` is set, and whose Share may be refused. */
function losingRepo(id: string, keep: string[], lost: { on: boolean }, share?: () => Promise<string>): DeckRepository {
  const real = world.repository(id);
  return Object.assign(Object.create(real), {
    get: (d: string) => (lost.on && !keep.includes(d) ? Promise.reject(new TypeError('Failed to fetch')) : real.get(d)),
    share: (d: string) => (share ? share() : real.share(d)),
  });
}

describe('round 2 fixes: what a Save or Share hands over is for its own route and person (R5a.2-1)', () => {
  const answers: [string, (() => Promise<string>) | undefined, string][] = [
    ['shared', undefined, 'Shared. Anyone with the link'],
    ['refused', () => Promise.reject(new DeckRefusal('sharing_blocked')), 'A HintWise admin has turned off sharing'],
    ['lost', () => Promise.reject(new TypeError('Failed to fetch')), 'We could not reach your decks.'],
  ];
  for (const [name, share, said] of answers) {
    it(`${name}: the new deck's read lost, then another deck's editor shows no link, note or answer of it; Try again shows them`, async () => {
      world.addPerson(A, true);
      const other = await world.repository(A).create(input({ title: 'Other deck', topic: '', cards: words(6, 'Other'), source: 'typed' }));
      const lost = { on: true };
      const repo = losingRepo(A, [other.id], lost, share);
      pasted(words(6), { title: 'Planets' });
      start({ decksFor: () => repo });
      signIn(A);
      visit('#/edit/new');
      await pressShare('Share');
      const planets = decksOf(A).find((d) => d.title === 'Planets')!;
      expect(location.hash).toBe(`#/edit/${planets.id}`);
      expect(text()).toContain('We could not open the deck');
      visit('#/mine');
      await flush();
      press('Edit: Other deck');
      await flush();
      expect(location.hash).toBe(`#/edit/${other.id}`);
      expect(main().querySelector<HTMLInputElement>('input[id$="-title"]')!.value).toBe('Other deck');
      expect(text()).not.toContain('Saved to My decks.');
      expect(text()).not.toContain(said);
      expect(main().querySelector('.share-area')!.childElementCount).toBe(0);
      if (planets.shareCode) expect(pageHas(planets.shareCode)).toBe(false);
      // Back on the lost deck's route, the hand-over went with the other screen: only what the database holds shows.
      lost.on = false;
      visit(`#/edit/${planets.id}`);
      await flush();
      expect(text()).not.toContain('Saved to My decks.');
      if (name !== 'shared') expect(text()).not.toContain(said);
    });

    it(`${name}: "Try again" on the lost read of the new deck still shows its link or its answer`, async () => {
      world.addPerson(A, true);
      const lost = { on: true };
      pasted(words(6), { title: 'Planets' });
      start({ decksFor: () => losingRepo(A, [], lost, share) });
      signIn(A);
      visit('#/edit/new');
      await pressShare('Share');
      expect(text()).toContain('We could not open the deck');
      press('Try again');
      await flush();
      expect(text()).toContain('We could not open the deck');
      lost.on = false;
      press('Try again');
      await flush();
      const planets = decksOf(A)[0];
      expect(main().querySelector<HTMLInputElement>('input[id$="-title"]')!.value).toBe('Planets');
      expect(text()).toContain(said);
      if (name === 'shared') expect(pageHas(planets.shareCode!)).toBe(true);
      else expect(text()).toContain('Saved to My decks.');
    });

    it(`${name}: A's read lost, A signs out and B signs in: B's editor shows nothing of A's`, async () => {
      world.addPerson(A, true);
      world.addPerson(B, true);
      const bDeck = await world.repository(B).create(input({ title: 'Bravo deck', topic: '', cards: words(6, 'Bravo'), source: 'typed' }));
      const lost = { on: true };
      const repoA = losingRepo(A, [], lost, share);
      pasted(words(6), { title: 'Planets' });
      start({ decksFor: (p) => (p.id === A ? repoA : world.repository(p.id)) });
      signIn(A);
      visit('#/edit/new');
      await pressShare('Share');
      const planets = decksOf(A)[0];
      expect(text()).toContain('We could not open the deck');
      pressSignOut();
      signIn(B);
      await flush();
      visit(`#/edit/${bDeck.id}`);
      await flush();
      expect(main().querySelector<HTMLInputElement>('input[id$="-title"]')!.value).toBe('Bravo deck');
      expect(text()).not.toContain('Saved to My decks.');
      expect(text()).not.toContain(said);
      expect(main().querySelector('.share-area')!.childElementCount).toBe(0);
      if (planets.shareCode) expect(pageHas(planets.shareCode)).toBe(false);
    });
  }

  it('a change of person without leaving the route drops it too: a session lost without "Sign out" and found again', async () => {
    world.addPerson(A, true);
    const lost = { on: true };
    pasted(words(6), { title: 'Planets' });
    start({ decksFor: () => losingRepo(A, [], lost, () => Promise.reject(new DeckRefusal('sharing_blocked'))) });
    signIn(A);
    visit('#/edit/new');
    await pressShare('Share');
    expect(text()).toContain('We could not open the deck');
    // The library loses the session and finds it again: the route is the same, the person changed twice.
    whoNow = null;
    personCb!(null);
    lost.on = false;
    signIn(A);
    await flush();
    expect(main().querySelector<HTMLInputElement>('input[id$="-title"]')!.value).toBe('Planets');
    expect(text()).not.toContain('Saved to My decks.');
    expect(text()).not.toContain('A HintWise admin has turned off sharing');
  });

});

describe('round 2 fixes: a hand-over is used once, by the read of its own deck (R5a.2-1)', () => {
  it('a slow read of another deck, answered after the new deck’s Share, does not take the new deck’s answer', async () => {
    world.addPerson(A, true);
    const slow = await world.repository(A).create(input({ title: 'Slow deck', topic: '', cards: words(6, 'Slow'), source: 'typed' }));
    const real = world.repository(A);
    const gates = new Map<string, () => void>();
    const repo: DeckRepository = Object.assign(Object.create(real), {
      get: (id: string) => new Promise((res) => gates.set(id, () => res(real.get(id)))),
      share: () => Promise.reject(new DeckRefusal('sharing_blocked')),
    });
    pasted(words(6), { title: 'Planets' });
    start({ decksFor: () => repo });
    signIn(A);
    visit(`#/edit/${slow.id}`);
    await flush();
    visit('#/edit/new');
    await pressShare('Share');
    const planets = decksOf(A).find((d) => d.title === 'Planets')!;
    expect(location.hash).toBe(`#/edit/${planets.id}`);
    gates.get(slow.id)!();
    await flush();
    gates.get(planets.id)!();
    await flush();
    expect(main().querySelector<HTMLInputElement>('input[id$="-title"]')!.value).toBe('Planets');
    expect(text()).toContain('Saved to My decks.');
    expect(main().querySelector('.save-outcome')!.textContent).toContain('A HintWise admin has turned off sharing');
  });

  it('My data’s farewell is for the signed-out page, and is shown there once', async () => {
    world.addPerson(A, true);
    let done: (m: string) => void = () => undefined;
    start({ accountControl: (onDone) => ((done = onDone), Object.assign(document.createElement('details'), { innerHTML: '<summary>Delete my account</summary>' })) });
    signIn(A);
    visit('#/data');
    await flush();
    done('Sign in again, then open "Delete my account" within 15 minutes.');
    // My data drawn again while A is still signed in: not for A's page, and not used up.
    visit('#/data');
    await flush();
    expect(text()).not.toContain('within 15 minutes');
    whoNow = null;
    personCb!(null);
    expect(text()).toContain('within 15 minutes');
    visit('#/data');
    expect(text()).not.toContain('within 15 minutes');
  });
});

describe('round 2 fixes: a saved deck’s Share saves its changes (R5a.2-2, M5a-D4)', () => {
  it('Share with a change: the deck is updated and shared, Play opens the saved deck with the change', async () => {
    world.addPerson(A, true);
    const d = await world.repository(A).create(input({ title: 'Saved planets', topic: '', cards: words(6, 'Planet'), source: 'typed' }));
    start();
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Mercury');
    expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBe('true');
    await pressShare('Share');
    expect(world.decks.get(d.id)!.cards[0].t).toBe('Mercury');
    expect(text()).toContain('Shared. Anyone with the link');
    expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBeNull();
    expect(buttonNamed('More ways to play')!.getAttribute('aria-disabled')).toBeNull();
    expect(text()).not.toContain('Save your changes to play them.');
    press('Play');
    await flush();
    expect(location.hash).toBe(`#/mine/${d.id}/phone`);
  });

  const refusals: [string, () => Promise<string>, string][] = [
    ['refused', () => Promise.reject(new DeckRefusal('sharing_blocked')), 'A HintWise admin has turned off sharing'],
    ['lost', () => Promise.reject(new TypeError('Failed to fetch')), 'We could not reach your decks.'],
  ];
  for (const [name, share, said] of refusals) {
    it(`a ${name} Share after the update says the changes are saved, and Play plays them`, async () => {
      world.addPerson(A, true);
      const d = await world.repository(A).create(input({ title: 'Saved planets', topic: '', cards: words(6, 'Planet'), source: 'typed' }));
      start({ decksFor: () => losingRepo(A, [d.id], { on: false }, share) });
      signIn(A);
      visit(`#/edit/${d.id}`);
      await flush();
      typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Mercury');
      await pressShare('Share');
      expect(world.decks.get(d.id)!.cards[0].t).toBe('Mercury');
      const out = main().querySelector('.save-outcome')!;
      expect(out.textContent).toContain('Your changes are saved.');
      expect(out.textContent).toContain(said);
      expect(out.querySelector('[role="status"]')!.textContent).toBe('Your changes are saved.');
      expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBeNull();
      press('Play');
      await flush();
      expect(location.hash).toBe(`#/mine/${d.id}/phone`);
    });
  }

  it('a Share refused before any update (the deck’s own check) keeps Play held and says nothing is saved', async () => {
    world.addPerson(A, true);
    const d = await world.repository(A).create(input({ title: 'Saved planets', topic: '', cards: words(6, 'Planet'), source: 'typed' }));
    const real = world.repository(A);
    start({ decksFor: () => Object.assign(Object.create(real), { update: () => Promise.reject(new DeckRefusal('sharing_blocked')) }) });
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    typeInto(main().querySelectorAll<HTMLInputElement>('.card-text')[0], 'Mercury');
    await pressShare('Share');
    expect(text()).toContain('A HintWise admin has turned off sharing');
    expect(text()).not.toContain('Your changes are saved.');
    expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('a new deck’s editor opened by a refused Share says "Saved to My decks." once, not also "Your changes are saved."', async () => {
    world.addPerson(A, true);
    pasted(words(6), { title: 'Planets' });
    start({ decksFor: () => losingRepo(A, [], { on: false }, () => Promise.reject(new DeckRefusal('sharing_blocked'))) });
    signIn(A);
    visit('#/edit/new');
    await pressShare('Share');
    expect(text()).toContain('Saved to My decks.');
    expect(text()).toContain('A HintWise admin has turned off sharing');
    expect(text()).not.toContain('Your changes are saved.');
  });
});

describe('round 2 fixes: the smaller ones (R5a.2-3 to R5a.2-5)', () => {
  it('R5a.2-3: "Sign in again" says its sentence before the sign-out, and the signed-out My data shows it once', async () => {
    world.addPerson(A, true);
    let done: (m: string) => void = () => undefined;
    start({ accountControl: (onDone) => ((done = onDone), Object.assign(document.createElement('details'), { innerHTML: '<summary>Delete my account</summary>' })) });
    signIn(A);
    visit('#/data');
    await flush();
    const sentence = 'Sign in again, then open "Delete my account" within 15 minutes.';
    done(sentence);
    // The account control signs out next; the library reports nobody (not the panel's "Sign out").
    whoNow = null;
    personCb!(null);
    await flush();
    expect(text()).toContain('Sign in to download or delete your saved decks.');
    expect(text()).toContain(sentence);
    visit('#/mine');
    visit('#/data');
    expect(text()).not.toContain(sentence);
  });

  it('R5a.2-3: the farewell is not carried to another screen, nor to a person who signs in', async () => {
    world.addPerson(A, true);
    let done: (m: string) => void = () => undefined;
    start({ accountControl: (onDone) => ((done = onDone), Object.assign(document.createElement('details'), { innerHTML: '<summary>Delete my account</summary>' })) });
    signIn(A);
    visit('#/data');
    await flush();
    done('Sign in again, then open "Delete my account" within 15 minutes.');
    signIn(B);
    whoNow = null;
    personCb!(null);
    await flush();
    expect(text()).not.toContain('within 15 minutes');
    signIn(A);
    visit('#/data');
    await flush();
    done('Sign in again, then open "Delete my account" within 15 minutes.');
    visit('#/mine');
    whoNow = null;
    personCb!(null);
    visit('#/data');
    expect(text()).not.toContain('within 15 minutes');
  });

  it('R5a.2-4: a sign-in on #/make keeps what was typed: the topic, the choices and the paste box', () => {
    start();
    visit('#/make');
    const topicBox = main().querySelector<HTMLInputElement>('.maker-fields input[type="text"]')!;
    typeInto(topicBox, 'farm animals');
    const count = main().querySelectorAll<HTMLSelectElement>('.maker-fields select');
    count[count.length - 1].selectedIndex = 1;
    count[count.length - 1].dispatchEvent(new Event('change', { bubbles: true }));
    const paste = main().querySelector<HTMLTextAreaElement>('textarea')!;
    paste.value = 'cat\ndog\nfox';
    signIn(A);
    expect(main().querySelector('.maker-fields input[type="text"]')).toBe(topicBox);
    expect(topicBox.value).toBe('farm animals');
    expect(count[count.length - 1].selectedIndex).toBe(1);
    expect(main().querySelector('textarea')).toBe(paste);
    expect(paste.value).toBe('cat\ndog\nfox');
  });

  it('R5a.2-4: a change from a person (a lost session, or another person) still draws #/make again', () => {
    start();
    signIn(A);
    visit('#/make');
    const topicBox = main().querySelector<HTMLInputElement>('.maker-fields input[type="text"]')!;
    typeInto(topicBox, 'farm animals');
    whoNow = null;
    personCb!(null);
    const after = main().querySelector<HTMLInputElement>('.maker-fields input[type="text"]')!;
    expect(after).not.toBe(topicBox);
    expect(after.value).toBe('');
  });

  it('R5a.2-4: a round on the draft deck goes on at a sign-in, and a draft of somebody else’s still goes', () => {
    pasted(words(6), { title: 'Planets' });
    start();
    visit('#/draft/phone');
    const round = main().firstElementChild;
    signIn(A);
    expect(main().firstElementChild).toBe(round);
    visit('#/draft');
    // The library loses A's session without "Sign out": the draft is still A's. B signs in from nobody.
    whoNow = null;
    personCb!(null);
    expect(text()).toContain('Planets');
    const deck = main().firstElementChild;
    signIn(B);
    // A's draft, and B signed in: the draft goes, and the screen with it.
    expect(main().firstElementChild).not.toBe(deck);
    expect(text()).not.toContain('Planets');
  });

  it('R5a.2-5 (a, b): a saved deck whose only change is a clue, or the topic note, holds Play until it is saved', async () => {
    world.addPerson(A, true);
    const d = await world.repository(A).create(input({ title: 'Saved planets', topic: '', cards: words(6, 'Planet'), source: 'typed' }));
    start();
    signIn(A);
    for (const change of [() => typeInto(main().querySelectorAll<HTMLInputElement>('.card-clue')[0], 'Closest to the sun'), () => typeInto(main().querySelector<HTMLInputElement>('input[id$="-topic"]')!, 'The solar system')]) {
      visit('#/mine');
      visit(`#/edit/${d.id}`);
      await flush();
      expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBeNull();
      change();
      expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBe('true');
      expect(text()).toContain('Save your changes to play them.');
      press('Save');
      await flush();
      expect(buttonNamed('Play')!.getAttribute('aria-disabled')).toBeNull();
    }
    expect(world.decks.get(d.id)!.cards[0].h).toBe('Closest to the sun');
    expect(world.decks.get(d.id)!.topic).toBe('The solar system');
  });

  it('R5a.2-5 (d): main.ts hands "Delete my account" its onDone and the shown person', () => {
    const src = fs.readFileSync('src/main.ts', 'utf8').replace(/\s+/g, ' ');
    expect(src).toMatch(/accountControl: live \? \(onDone, personId\) => deleteAccountControl\(\{ client: getSupabase\(\), expectedUserId: personId, onDone \}\)/);
  });

  it('R5a.2-5 (e): deck_shared is counted once for each share that worked, and never for a refused one', async () => {
    world.addPerson(A, true);
    const events: string[] = [];
    let refuse = false;
    const real = world.repository(A);
    pasted(words(6), { title: 'Planets' });
    start({ track: (name) => void events.push(name), decksFor: () => Object.assign(Object.create(real), { share: (id: string) => (refuse ? Promise.reject(new DeckRefusal('sharing_blocked')) : real.share(id)) }) });
    signIn(A);
    visit('#/edit/new');
    await pressShare('Share');
    expect(events.filter((e) => e === 'deck_shared')).toHaveLength(1);
    await pressShare('Share');
    expect(events.filter((e) => e === 'deck_shared')).toHaveLength(2);
    refuse = true;
    await pressShare('Share');
    expect(text()).toContain('A HintWise admin has turned off sharing');
    expect(events.filter((e) => e === 'deck_shared')).toHaveLength(2);
    expect(events.filter((e) => e === 'deck_saved')).toHaveLength(1);
  });
});
