// @vitest-environment jsdom
/**
 * Milestone 5b on the page under jsdom, with a fake person and MemoryWorld standing for the database (test/sharing.test.ts
 * runs the same calls against migration 0001): the shared page (AC-64), every mode from it (AC-65), the report (AC-66),
 * hidden and missing decks with the fixtures (AC-67), "Make my own copy" (AC-68, and AC-62's pending copy), plays
 * counted (AC-69), the admin panel (AC-71 to AC-73), text never as markup (AC-74) and the events (AC-75), with the
 * carried TR-sad-1, TR-sad-2 and TR-sad-4 on these pages and RC-2's "remove the term first".
 * e2e/m5b.spec.ts runs the same flows in Chromium against a real Postgres.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DECK_LIMIT_SENTENCE } from '../src/core/limits';
import { HIDDEN_WORDS } from '../src/core/messages';
import { seeded } from '../src/core/random';
import { DRAFT_KEY } from '../src/core/deck';
import { PENDING_COPY_KEY, PENDING_KEY } from '../src/lib/draft-store';
import { memoryStorage } from '../src/lib/llm';
import type { MakerCalls } from '../src/lib/maker';
import { MemoryWorld, type MemoryDeck } from '../src/lib/repository';
import { REPORTER_KEY } from '../src/lib/reporter';
import { FIXTURE_HIDDEN, FIXTURE_OWNER, FIXTURE_SHARED, InMemoryAdmin, InMemoryPublicDecks, seedFixtures, type AdminApi, type PublicDecks } from '../src/lib/sharing';
import type { AppEvent, EventProps } from '../src/lib/analytics';
import { mountApp, type App, type AppDeps, type Person } from '../src/ui/app';
import { sharedScreen } from '../src/ui/shared';

const HTML = fs.readFileSync('index.html', 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script type="module"'));
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const ADMIN = '00000000-0000-4000-8000-0000000000ad';

let app: App | null = null;
let personCb: ((p: Person | null) => void) | null = null;
let session: Map<string, string>;
let local: Map<string, string>;
let world: MemoryWorld;
let events: [AppEvent, EventProps | undefined][];
let clock = 0;
const intervals = new Map<number, () => void>();
let nextHandle = 1;

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
/** Runs the page's ticks for `ms`, 100 ms at a time, moving the fake clock. */
const run = (ms: number) => {
  for (let t = 0; t < ms; t += 100) {
    clock += 100;
    for (const fn of [...intervals.values()]) fn();
  }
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
    adminFor: (p) => new InMemoryAdmin(world, p.id),
    publicDecks: new InMemoryPublicDecks(world),
    reporterStorage: () => ({ getItem: (k) => local.get(k) ?? null, setItem: (k, v) => void local.set(k, v) }),
    now: () => clock,
    rng: () => seeded(5),
    setInterval: (fn) => {
      const h = nextHandle++;
      intervals.set(h, fn);
      return h;
    },
    clearInterval: (h) => void intervals.delete(h as number),
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    nav: {},
    orientation: () => undefined,
    screenAngle: () => 0,
    audio: () => undefined,
    storage: () => null,
    draftStorage: () => ({ getItem: (k) => session.get(k) ?? null, setItem: (k, v) => void session.set(k, v), removeItem: (k) => void session.delete(k) }),
    keyStorage: () => memoryStorage(),
    when: (iso) => `when ${iso.slice(0, 10)}`,
    clipboard: () => null,
    track: (name, props) => void events.push([name, props]),
    print: () => undefined,
    locale: () => 'en-US',
    fullscreen: () => null,
    overflows: () => false,
    ...over,
  });
  return app;
}
const signIn = (id: string) => personCb!({ id, email: `${id.slice(-2)}@example.com` });
const pressSignOut = () => {
  document.querySelector<HTMLButtonElement>('#signin .hw-signin-signout')!.click();
  personCb!(null);
};

const main = () => document.querySelector('main')!;
const text = () => main().textContent ?? '';
const h1 = () => main().querySelector('h1')?.textContent;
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
const dialog = () => main().querySelector<HTMLElement>('[role="dialog"]');
const confirmDialog = async (name: string) => {
  const b = [...dialog()!.querySelectorAll('button')].find((x) => x.textContent === name)!;
  b.click();
  await flush();
};
const cancelDialog = async () => confirmDialog('Cancel');
const words = (n: number, p = 'Word') => Array.from({ length: n }, (_, i) => ({ t: `${p} ${i + 1}` }));
const callsOf = (fn: string) => world.calls.filter((c) => c.endsWith(` ${fn}`)).length;
const decksOf = (id: string) => [...world.decks.values()].filter((d) => d.owner === id);

/** A shared deck of `owner` in the world, with its code. */
function sharedDeck(owner: string, over: Partial<MemoryDeck> = {}): MemoryDeck {
  if (!world.people.has(owner)) world.addPerson(owner, true);
  const at = world.stamp();
  const d: MemoryDeck = {
    id: `00000000-0000-4000-8000-${(0xd00000 + world.decks.size).toString(16).padStart(12, '0')}`,
    owner,
    title: 'Farm animals',
    topic: 'Grade 1',
    cards: words(8, 'Animal'),
    source: 'typed',
    status: 'ok',
    hiddenReason: null,
    shareCode: world.freshCode(),
    sharedAt: at,
    plays: 0,
    lastPlayedAt: null,
    createdAt: at,
    updatedAt: at,
    ...over,
  };
  world.decks.set(d.id, d);
  return d;
}

beforeEach(async () => {
  session = new Map();
  local = new Map();
  world = new MemoryWorld();
  events = [];
  clock = 0;
  intervals.clear();
  history.replaceState(null, '', '/');
  await new Promise((r) => setTimeout(r, 0));
});
afterEach(() => {
  app?.dispose();
  app = null;
  personCb = null;
});

describe('AC-64 the shared page', () => {
  it('says "Opening the deck...", then shows the title, the count and the note, no author, and the six buttons, from one shared_deck call', async () => {
    const d = sharedDeck(A, { title: 'Sample class deck', topic: 'Things in a classroom', cards: words(12, 'Thing') });
    world.people.get(A)!.email = 'owner-secret@example.com';
    let release!: () => void;
    world.hold = (fn) => (fn === 'shared_deck' ? new Promise<void>((r) => (release = r)) : undefined);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(text()).toBe('Opening the deck...');
    release();
    await flush();
    expect(h1()).toBe('Sample class deck');
    expect(text()).toContain('12 cards');
    expect(text()).toContain('Things in a classroom');
    expect(text()).not.toContain('owner-secret');
    expect(text()).not.toContain(A);
    for (const b of ['Play on a phone', 'Play on the classroom screen', 'Play the imposter game', 'Print cards', 'Make my own copy', 'Report this deck']) expect(buttonNamed(b), b).toBeDefined();
    expect(world.calls).toEqual(['anon shared_deck']);
    // The page is where children arrive: the line about accounts is on it (Manager's note on D-106).
    expect(text()).toContain('Children should not sign in');
  });

  it('draws direction controls out of the deck’s texts, so what is shown is what was checked (TR-sad-1)', async () => {
    const d = sharedDeck(A, { title: '\u202Etihs deck', topic: '\u202Eeton', cards: [{ t: '\u202Etihs' }, ...words(5)] });
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(h1()).toBe('tihs deck');
    expect(text()).toContain('eton');
    expect(text()).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
    visit(`#/d/${d.shareCode}/print`);
    await flush();
    expect(text()).toContain('tihs');
    expect(text()).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
  });

  it('a shared deck edited below 5 cards says it has too few cards, offers no mode, and each mode says so (TR-sad-4)', async () => {
    const d = sharedDeck(A, { cards: words(3) });
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(text()).toContain('This deck has too few cards to play');
    expect(buttonNamed('Play on a phone')).toBeUndefined();
    expect(buttonNamed('Report this deck')).toBeDefined();
    for (const m of ['phone', 'screen', 'imposter', 'print']) {
      visit(`#/d/${d.shareCode}/${m}`);
      await flush();
      expect(text(), m).toContain('This deck has too few cards to play');
      expect(main().querySelector('a')!.getAttribute('href')).toBe('#/');
    }
    expect(callsOf('count_play')).toBe(0);
  });

  it('a failed read says "We could not open the deck" with "Try again", which reads it again', async () => {
    const d = sharedDeck(A);
    let fail = true;
    const links = new InMemoryPublicDecks(world);
    const flaky: PublicDecks = { ...links, shared: (c) => (fail ? Promise.reject(new Error('offline')) : links.shared(c)), report: links.report.bind(links), countPlay: links.countPlay.bind(links) };
    start({ publicDecks: flaky });
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(h1()).toBe('We could not open the deck');
    fail = false;
    press('Try again');
    await flush();
    expect(h1()).toBe('Farm animals');
  });
});

describe('AC-65 and AC-69 every mode from the link, and plays counted', () => {
  it('plays a round on a phone with the deck’s cards, counts one play per round start and none for the page, and Play again counts again', async () => {
    const d = sharedDeck(A, { cards: words(8, 'Cow') });
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(callsOf('count_play')).toBe(0);
    press('Play on a phone');
    await flush();
    expect(callsOf('count_play')).toBe(0);
    press('Start round');
    await flush();
    expect(callsOf('count_play')).toBe(1);
    run(3_000);
    expect(main().querySelector('.word')!.textContent).toMatch(/^Cow \d$/);
    press('Correct');
    run(61_000);
    expect(text()).toContain('Time is up');
    press('Play again');
    await flush();
    expect(callsOf('count_play')).toBe(2);
    expect(d.plays).toBe(2);
    expect(events.filter(([n]) => n === 'deck_started')).toEqual([
      ['deck_started', { mode: 'phone' }],
      ['deck_started', { mode: 'phone' }],
    ]);
    expect(events.filter(([n]) => n === 'round_finished')).toEqual([['round_finished', undefined]]);
  });

  it('plays the classroom screen, the imposter game and the print sheet without signing in, each with the deck’s cards', async () => {
    const d = sharedDeck(A, { title: 'Moons', cards: words(6, 'Moon') });
    start();
    visit(`#/d/${d.shareCode}/screen`);
    await flush();
    press('Start round');
    expect(main().querySelector('.stage-word, .word')!.textContent).toMatch(/^Moon \d$/);
    expect(callsOf('count_play')).toBe(1);
    visit(`#/d/${d.shareCode}/imposter`);
    await flush();
    press('Start game');
    expect(callsOf('count_play')).toBe(2);
    visit(`#/d/${d.shareCode}/print`);
    await flush();
    expect(text()).toContain('Moon 1');
    expect(text()).toContain('Moon 6');
    press('Print');
    // Opening or printing the sheet is not a round (D-127).
    expect(callsOf('count_play')).toBe(2);
    expect(d.plays).toBe(2);
    expect(events.map(([n, p]) => [n, p?.mode ?? p?.format ?? null])).toEqual([
      ['deck_started', 'screen'],
      ['deck_started', 'imposter'],
      ['print_opened', 'cards'],
    ]);
    expect(world.calls.every((c) => c.startsWith('anon '))).toBe(true);
  });

  it('a failed count is ignored and the round goes on', async () => {
    const d = sharedDeck(A);
    const links = new InMemoryPublicDecks(world);
    let counted = 0;
    start({ publicDecks: { shared: (c) => links.shared(c), report: (...a) => links.report(...a), countPlay: () => (counted++, Promise.reject(new Error('offline'))) } });
    visit(`#/d/${d.shareCode}/phone`);
    await flush();
    press('Start round');
    await flush();
    run(3_000);
    expect(counted).toBe(1);
    expect(buttonNamed('Correct')).toBeDefined();
  });

  it('the owner’s My decks shows "Played N times" with "(counted per round, approximate)"; a deck never shared shows none', async () => {
    sharedDeck(A, { title: 'Played deck', plays: 3 });
    world.repository(A);
    await world.repository(A).create({ title: 'Private deck', topic: '', cards: words(6), source: 'typed' });
    start();
    signIn(A);
    visit('#/mine');
    await flush();
    const rows = [...main().querySelectorAll('.saved-deck')];
    const played = rows.find((r) => r.textContent?.includes('Played deck'))!;
    expect(played.querySelector('.plays')!.textContent).toBe('Played 3 times (counted per round, approximate)');
    expect(rows.find((r) => r.textContent?.includes('Private deck'))!.querySelector('.plays')).toBeNull();
    world.decks.get([...world.decks.values()].find((x) => x.title === 'Played deck')!.id)!.plays = 1;
    visit('#/');
    visit('#/mine');
    await flush();
    expect(main().querySelector('.plays')!.textContent).toBe('Played 1 time (counted per round, approximate)');
  });
});

describe('AC-66 report this deck', () => {
  async function openForm(code: string) {
    visit(`#/d/${code}`);
    await flush();
    press('Report this deck');
  }
  const choose = (label: string) => {
    const l = [...main().querySelectorAll('label')].find((x) => x.textContent === label)!;
    (document.getElementById(l.htmlFor) as HTMLInputElement).click();
  };

  it('asks for a reason, says not to write names, sends the code, a new device id, the reason and the note, and thanks', async () => {
    const d = sharedDeck(A);
    const sent: unknown[][] = [];
    const links = new InMemoryPublicDecks(world);
    start({ publicDecks: { shared: (c) => links.shared(c), countPlay: (c) => links.countPlay(c), report: (...a) => (sent.push(a), links.report(...a)) } });
    await openForm(d.shareCode!);
    expect(local.has(REPORTER_KEY)).toBe(false);
    expect(text()).toContain('Please do not write names or contact details');
    for (const r of ['Not safe for children', 'Personal information', 'Spam', 'Other']) expect(text()).toContain(r);
    expect(main().querySelector('textarea')!.getAttribute('maxlength')).toBe('200');
    press('Send report');
    await flush();
    expect(text()).toContain('Choose what is wrong first.');
    expect(sent).toEqual([]);
    expect(local.has(REPORTER_KEY)).toBe(false);
    choose('Spam');
    const note = main().querySelector('textarea')!;
    note.value = `  ${'n'.repeat(210)}  `;
    press('Send report');
    await flush();
    expect(text()).toContain('Thank you. The deck will be checked.');
    const id = local.get(REPORTER_KEY)!;
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(sent).toEqual([[d.shareCode, id, 'spam', 'n'.repeat(200)]]);
    expect(world.reports).toHaveLength(1);
    expect(events).toEqual([['report_sent', undefined]]);
    // A second report from this device says so and sends nothing new.
    press('Report this deck');
    await flush();
    expect(text()).toContain('You already reported this deck.');
    expect(sent).toHaveLength(1);
  });

  it('after a reload the database answers that this device already reported it; a hidden deck is already under review', async () => {
    const d = sharedDeck(A);
    start();
    await openForm(d.shareCode!);
    choose('Other');
    press('Send report');
    await flush();
    app!.dispose();
    start();
    await openForm(d.shareCode!);
    choose('Not safe for children');
    press('Send report');
    await flush();
    expect(text()).toContain('You already reported this deck.');
    expect(world.reports).toHaveLength(1);
    expect(events.filter(([n]) => n === 'report_sent')).toHaveLength(1);
    // Two other devices report it while this page is open: it is hidden, and a new report says so.
    const other = sharedDeck(B);
    app!.dispose();
    local.clear();
    start();
    await openForm(other.shareCode!);
    const links = new InMemoryPublicDecks(world);
    for (let i = 1; i <= 3; i++) await links.report(other.shareCode!, `${i}`.padStart(32, 'a'), 'spam', null);
    choose('Spam');
    press('Send report');
    await flush();
    expect(text()).toContain('This deck is already under review.');
  });

  it('AC-87: the report is a labelled dialog; the focus goes into it, back to "Report this deck" on Escape or Cancel; what was typed is kept', async () => {
    const d = sharedDeck(A);
    start();
    await openForm(d.shareCode!);
    const opener = buttonNamed('Report this deck')!;
    for (const how of ['escape', 'cancel'] as const) {
      const dlg = main().querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dlg.getAttribute('aria-modal')).toBe('true');
      expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)!.textContent).toBe('Report this deck');
      expect(opener.getAttribute('aria-haspopup')).toBe('dialog');
      expect(document.activeElement).toBe(dlg.querySelector('input[type="radio"]'));
      expect(dlg.querySelector('.report-form textarea')).not.toBeNull();
      choose('Personal information');
      dlg.querySelector('textarea')!.value = 'A child’s name';
      if (how === 'escape') dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      else press('Cancel');
      await flush();
      expect(main().querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
      expect(world.reports).toHaveLength(0);
      press('Report this deck');
      expect(main().querySelector<HTMLInputElement>('input[value="personal_info"]')!.checked).toBe(true);
      expect(main().querySelector('textarea')!.value).toBe('A child’s name');
    }
    // The nearest case: Send report sends it, and the focus comes back to the button.
    press('Send report');
    await flush();
    expect(world.reports).toHaveLength(1);
    expect(document.activeElement).toBe(opener);
  });

  it('keeps the id in page memory when the storage is blocked, and says so when the report cannot be sent', async () => {
    const d = sharedDeck(A);
    const links = new InMemoryPublicDecks(world);
    let fail = true;
    start({
      reporterStorage: () => {
        throw new Error('SecurityError');
      },
      publicDecks: { shared: (c) => links.shared(c), countPlay: (c) => links.countPlay(c), report: (...a) => (fail ? Promise.reject(new Error('offline')) : links.report(...a)) },
    });
    await openForm(d.shareCode!);
    choose('Spam');
    press('Send report');
    await flush();
    expect(text()).toContain('We could not send the report. Check your connection and try again.');
    fail = false;
    // AC-87: opened again, the dialog still holds the reason chosen.
    press('Report this deck');
    expect(main().querySelector<HTMLInputElement>('input[value="spam"]')!.checked).toBe(true);
    press('Send report');
    await flush();
    expect(text()).toContain('Thank you. The deck will be checked.');
    expect(world.reports[0].reporter).toMatch(/^[0-9a-f]{32}:/);
  });
});

describe('AC-67 hidden, unknown and removed decks, and the fixtures', () => {
  it('the hidden fixture is under review, an unknown code and a deck shared then deleted are "not here" in the same words, each with a link to the decks', async () => {
    seedFixtures(world);
    start();
    visit(`#/d/${FIXTURE_HIDDEN}`);
    await flush();
    expect(h1()).toBe('This deck is under review and cannot be played right now');
    expect(main().querySelector('a')!.getAttribute('href')).toBe('#/');
    visit('#/d/zzzzzzzzzzzz');
    await flush();
    const unknown = h1();
    expect(unknown).toBe('This deck is not here. The link may be wrong, or the owner may have removed it');
    // The fixtures' owner shares a deck and deletes it in the same page session.
    signIn(FIXTURE_OWNER);
    const made = await world.repository(FIXTURE_OWNER).create({ title: 'Short-lived', topic: '', cards: words(6), source: 'typed' });
    visit('#/mine');
    await flush();
    await pressShare('Share: Short-lived');
    const code = (main().querySelector<HTMLInputElement>('.share-link')!.value).slice(-12);
    press('Delete deck: Short-lived');
    await flush();
    await confirmDialog('Delete deck');
    expect(world.decks.has(made.id)).toBe(false);
    visit(`#/d/${code}`);
    await flush();
    expect(h1()).toBe(unknown);
    expect(main().querySelector('a')!.getAttribute('href')).toBe('#/');
    visit(`#/d/${FIXTURE_SHARED}`);
    await flush();
    expect(h1()).toBe('Sample class deck');
    expect(text()).toContain('12 cards');
  });

  it('the owner’s My decks shows the hidden fixture as "Hidden" with its reason, and no Share: only Duplicate', async () => {
    seedFixtures(world);
    start();
    signIn(FIXTURE_OWNER);
    visit('#/mine');
    await flush();
    const row = [...main().querySelectorAll('.saved-deck')].find((r) => r.textContent?.includes('Reported deck'))!;
    expect(row.textContent).toContain('Hidden');
    expect(row.querySelector('.hidden-reason')!.textContent).toBe(HIDDEN_WORDS.reports);
    const names = [...row.querySelectorAll('button')].map((b) => b.textContent);
    expect(names).toContain('Duplicate');
    expect(names).not.toContain('Share');
    expect(names).not.toContain('Stop sharing');
  });
});

describe('AC-68 make my own copy', () => {
  it('signed in as an adult: copy_shared_deck, then the copy opens in the editor, private, "Copy of" the title', async () => {
    const d = sharedDeck(A, { title: 'Sample class deck', topic: 'A note', cards: [{ t: 'Pencil', h: 'Write' }, ...words(5)] });
    world.addPerson(B, true);
    start();
    signIn(B);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    const copy = decksOf(B)[0];
    expect(copy).toMatchObject({ title: 'Copy of Sample class deck', topic: 'A note', source: 'copied', shareCode: null });
    expect(copy.cards[0]).toEqual({ t: 'Pencil', h: 'Write' });
    expect(location.hash).toBe(`#/edit/${copy.id}`);
    await flush();
    expect(main().querySelector<HTMLInputElement>('#ed' + main().querySelector('input')!.id.slice(2))!.value).toBe('Copy of Sample class deck');
    expect(text()).toContain('Your copy is in My decks.');
    expect(callsOf('copy_shared_deck')).toBe(1);
  });

  it('asks the adult question first, and Cancel copies nothing', async () => {
    const d = sharedDeck(A);
    world.addPerson(B, false);
    start();
    signIn(B);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(dialog()!.textContent).toContain('Accounts are for adults. Are you 18 or older?');
    await cancelDialog();
    expect(decksOf(B)).toHaveLength(0);
    expect(callsOf('copy_shared_deck')).toBe(0);
    press('Make my own copy');
    await flush();
    main().querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!.click();
    await confirmDialog('Confirm and save');
    expect(decksOf(B)).toHaveLength(1);
  });

  it('signed out: asks to sign in, keeps the copy in the tab, and after the sign-in comes back to the same deck and makes it', async () => {
    const d = sharedDeck(A, { title: 'Weather' });
    world.addPerson(B, true);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(text()).toContain('Sign in to make your own copy. You come back to this deck when you are signed in.');
    expect(document.activeElement?.textContent).toBe('Sign in with Google');
    expect(session.get(PENDING_COPY_KEY)).toBe(d.shareCode);
    expect(callsOf('copy_shared_deck')).toBe(0);
    // The emailed code is typed on another screen: the page goes back to the deck.
    visit('#/');
    signIn(B);
    await flush();
    expect(location.hash).toMatch(/^#\/edit\/[0-9a-f-]{36}$/);
    expect(decksOf(B).map((x) => x.title)).toEqual(['Copy of Weather']);
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
  });

  it('a copy waiting is not pressed again while still signed out; a sign-in on a starter deck’s page goes back to the shared deck', async () => {
    const d = sharedDeck(A, { title: 'Weather' });
    world.addPerson(B, true);
    session.set(PENDING_COPY_KEY, d.shareCode!);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(h1()).toBe('Weather');
    expect(text()).not.toContain('Sign in to make your own copy');
    expect(document.activeElement?.textContent).not.toBe('Sign in with Google');
    visit('#/starter/space');
    signIn(B);
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['Copy of Weather']);
  });

  it('a stored value that is not a share code is no copy waiting', async () => {
    session.set(PENDING_COPY_KEY, 'javascript:alert(1)');
    world.addPerson(B, true);
    history.replaceState(null, '', '/?code=fake');
    start();
    expect(location.hash).toBe('');
    signIn(B);
    await flush();
    expect(location.hash).toBe('');
    expect(callsOf('copy_shared_deck')).toBe(0);
  });

  it('back from Google’s sign-in at /?code= with a copy waiting: the shared deck, which makes it', async () => {
    const d = sharedDeck(A, { title: 'Rivers' });
    world.addPerson(B, true);
    session.set(PENDING_COPY_KEY, d.shareCode!);
    history.replaceState(null, '', '/?code=fake');
    start();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    signIn(B);
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['Copy of Rivers']);
  });

  it('refusals in words: the 50-deck limit with the database sentence, and a deck hidden meanwhile', async () => {
    const d = sharedDeck(A);
    world.addPerson(B, true);
    for (let i = 0; i < 50; i++) await world.repository(B).create({ title: `D${i}`, topic: '', cards: words(1), source: 'typed' });
    start();
    signIn(B);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(text()).toContain(DECK_LIMIT_SENTENCE);
    world.decks.get(d.id)!.status = 'hidden';
    press('Make my own copy');
    await flush();
    expect(text()).toContain('This deck is under review and cannot be copied right now.');
    app!.dispose();
    const broken = start({ decksFor: () => ({ ...world.repository(B), adultConfirmed: async () => true, copyShared: () => Promise.reject(new Error('offline')) }) as never });
    signIn(B);
    visit(`#/d/${sharedDeck(A).shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(text()).toContain('We could not reach your decks.');
    expect(broken).toBe(app);
  });
});

describe('AC-62 a pending copy of A never reaches B', () => {
  it('A’s adult question for a copy goes when A signs out; B signs in to no question, no copy and nothing of A’s', async () => {
    const d = sharedDeck(ADMIN, { title: 'Kimplanet' });
    world.addPerson(A, false);
    world.addPerson(B, true);
    start();
    signIn(A);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(dialog()).not.toBeNull();
    pressSignOut();
    signIn(B);
    await flush();
    expect(dialog()).toBeNull();
    expect(decksOf(A)).toHaveLength(0);
    expect(decksOf(B)).toHaveLength(0);
    expect(callsOf('confirm_adult')).toBe(0);
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
    expect(document.body.innerHTML).not.toContain(A);
  });

  it('a copy held at the database when A signs out never opens for B', async () => {
    const d = sharedDeck(ADMIN, { title: 'Kimplanet' });
    world.addPerson(A, true);
    world.addPerson(B, true);
    let release!: () => void;
    world.hold = (fn) => (fn === 'copy_shared_deck' ? new Promise<void>((r) => (release = r)) : undefined);
    start();
    signIn(A);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(callsOf('copy_shared_deck')).toBe(1);
    pressSignOut();
    signIn(B);
    await flush();
    release();
    await flush();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    expect(decksOf(B)).toHaveLength(0);
    expect(text()).not.toContain('Your copy is in My decks.');
  });

  it('a copy asked for while signed out and not yet made goes with "Sign out", and is not made for the next person', async () => {
    const d = sharedDeck(ADMIN);
    world.addPerson(A, true);
    world.addPerson(B, true);
    const links = new InMemoryPublicDecks(world);
    let offline = false;
    start({ publicDecks: { shared: (c) => (offline ? Promise.reject(new Error('offline')) : links.shared(c)), report: (...x) => links.report(...x), countPlay: (c) => links.countPlay(c) } });
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(session.get(PENDING_COPY_KEY)).toBe(d.shareCode);
    // A signs in while the deck cannot be read: the copy still waits.
    offline = true;
    signIn(A);
    await flush();
    expect(h1()).toBe('We could not open the deck');
    expect(session.get(PENDING_COPY_KEY)).toBe(d.shareCode);
    pressSignOut();
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
    offline = false;
    signIn(B);
    await flush();
    expect(decksOf(A)).toHaveLength(0);
    expect(decksOf(B)).toHaveLength(0);
    expect(callsOf('copy_shared_deck')).toBe(0);
  });
});

describe('AC-71 the admin page’s gate', () => {
  it('signed out: "This page is for HintWise admins" and no admin call at all', async () => {
    start();
    visit('#/admin');
    await flush();
    expect(h1()).toBe('This page is for HintWise admins');
    expect(world.calls).toEqual([]);
  });

  it('a signed-in non-admin: the one admin_stats() call that decides, and nothing more', async () => {
    world.addPerson(A, true);
    start();
    signIn(A);
    visit('#/admin');
    await flush();
    expect(h1()).toBe('This page is for HintWise admins');
    expect(world.calls.filter((c) => / admin_/.test(c))).toEqual([`${A} admin_stats`]);
  });

  it('a failed first read says so with "Try again"', async () => {
    world.addPerson(ADMIN, true);
    world.admins.add(ADMIN);
    let fail = true;
    start({ adminFor: (p) => (fail ? ({ stats: () => Promise.reject(new Error('offline')) } as unknown as AdminApi) : new InMemoryAdmin(world, p.id)) });
    signIn(ADMIN);
    visit('#/admin');
    await flush();
    expect(text()).toContain('We could not load the admin panel.');
    fail = false;
    visit('#/');
    visit('#/admin');
    await flush();
    expect(h1()).toBe('Admin');
  });
});

describe('AC-72 and AC-73 the admin panel', () => {
  async function asAdmin() {
    world.addPerson(ADMIN, true);
    world.people.get(ADMIN)!.email = 'admin@example.com';
    world.admins.add(ADMIN);
    start();
    signIn(ADMIN);
    visit('#/admin');
    await flush();
  }
  const reportRow = (title: string) => [...main().querySelectorAll('.admin-report')].find((r) => r.querySelector('h3')?.textContent === title) as HTMLElement | undefined;

  it('shows the summary, the people newest first with "Sharing blocked" and "Allow sharing again", and the reports list', async () => {
    world.addPerson(A, true);
    Object.assign(world.people.get(A)!, { email: 'ann@example.com', name: 'Ann', shareBlockedAt: world.stamp() });
    const d = sharedDeck(B, { title: 'Bad deck', cards: words(9) });
    world.people.get(B)!.email = 'bob@example.com';
    const links = new InMemoryPublicDecks(world);
    await links.report(d.shareCode!, 'a'.repeat(32), 'unsafe', 'rude');
    await links.report(d.shareCode!, 'b'.repeat(32), 'spam', null);
    await asAdmin();
    expect(h1()).toBe('Admin');
    const counts = [...main().querySelectorAll('.admin-counts dt')].map((dt) => `${dt.textContent}: ${dt.nextElementSibling!.textContent}`);
    expect(counts).toEqual(['People: 3', 'New in the last 7 days: 3', 'Decks: 1', 'Shared decks: 1', 'Plays: 0', 'Open reports: 2']);
    const rows = [...main().querySelectorAll('.admin-people-table tbody tr')].map((r) => r.querySelector('td')!.textContent);
    expect(rows).toEqual(['admin@example.com', 'bob@example.com', 'ann@example.com']);
    // The table's scroll box can be reached and scrolled by keyboard (axe scrollable-region-focusable, Manager's note).
    const box = main().querySelector<HTMLElement>('.table-wrap')!;
    expect([box.getAttribute('tabindex'), box.getAttribute('role'), box.getAttribute('aria-label')]).toEqual(['0', 'region', 'People who signed in']);
    const ann = main().querySelector(`tr[data-user="${A}"]`)!;
    expect(ann.textContent).toContain('Ann');
    expect(ann.textContent).toContain('Sharing blocked');
    const row = reportRow('Bad deck')!;
    expect(row.textContent).toContain('9 cards · 2 open reports · Spam, Not safe for children');
    expect(row.textContent).toContain('Owner: bob@example.com');
    // Allow sharing again, from the people list: asked first; Cancel does nothing.
    press(`Allow sharing again: ann@example.com`);
    await flush();
    expect(dialog()!.textContent).toContain('Allow ann@example.com to share again?');
    await cancelDialog();
    expect(world.people.get(A)!.shareBlockedAt).not.toBeNull();
    press(`Allow sharing again: ann@example.com`);
    await flush();
    await confirmDialog('Allow sharing again');
    expect(world.people.get(A)!.shareBlockedAt).toBeNull();
    expect(main().querySelector(`tr[data-user="${A}"]`)!.textContent).not.toContain('Sharing blocked');
    expect(text()).toContain('Done.');
  });

  it('"Show the cards" lists the cards and each open report; Hide, Restore, Dismiss reports and Delete deck each ask, act and refresh', async () => {
    const d = sharedDeck(B, { title: 'Bad deck', cards: [{ t: 'Word 1', h: 'A clue' }, ...words(5, 'X')] });
    const links = new InMemoryPublicDecks(world);
    await links.report(d.shareCode!, 'a'.repeat(32), 'personal_info', 'Has a phone number');
    await asAdmin();
    press('Show the cards: Bad deck');
    await flush();
    const area = reportRow('Bad deck')!.querySelector('.admin-deck')!;
    expect([...area.querySelectorAll('.admin-cards li')].map((li) => li.textContent)).toEqual(['Word 1 (clue: A clue)', 'X 1', 'X 2', 'X 3', 'X 4', 'X 5']);
    expect(area.querySelector('.admin-report-notes')!.textContent).toMatch(/^Personal information · when \d{4}-\d\d-\d\d · Has a phone number$/);
    press('Hide: Bad deck');
    await flush();
    expect(dialog()!.textContent).toContain('Hide "Bad deck"?');
    await confirmDialog('Hide');
    expect(d.status).toBe('hidden');
    expect(reportRow('Bad deck')!.textContent).toContain(HIDDEN_WORDS.admin);
    press('Restore: Bad deck');
    await flush();
    expect(dialog()!.textContent).toContain('its old link plays again');
    await confirmDialog('Restore');
    expect(d.status).toBe('ok');
    // Restored with its reports dismissed: it leaves the list.
    expect(reportRow('Bad deck')).toBeUndefined();
    expect(text()).toContain('No reported decks');
    await links.report(d.shareCode!, 'c'.repeat(32), 'spam', 'again');
    visit('#/');
    visit('#/admin');
    await flush();
    press('Dismiss reports: Bad deck');
    await flush();
    await confirmDialog('Dismiss reports');
    expect(world.reports.filter((r) => !r.dismissedAt)).toHaveLength(0);
    expect(world.reports.every((r) => r.note === null || r.dismissedAt === null)).toBe(true);
    await links.report(d.shareCode!, 'd'.repeat(32), 'spam', null);
    visit('#/');
    visit('#/admin');
    await flush();
    press('Delete deck: Bad deck');
    await flush();
    expect(dialog()!.textContent).toContain('This cannot be undone.');
    await confirmDialog('Delete deck');
    expect(world.decks.has(d.id)).toBe(false);
    expect(text()).toContain('No reported decks');
  });

  it('restoring a deck hidden by a term says to remove the term first (RC-2)', async () => {
    sharedDeck(B, { title: 'Term deck', status: 'hidden', hiddenReason: 'term' });
    await asAdmin();
    press('Restore: Term deck');
    await flush();
    expect(dialog()!.textContent).toContain('Remove the term first');
    await cancelDialog();
    expect([...world.decks.values()][0].status).toBe('hidden');
  });

  it('"Block this person’s sharing" repeats the block while a share under way escaped it (TR-sad-2), and "Allow sharing again" undoes the mark', async () => {
    const d = sharedDeck(B, { title: 'Bad deck' });
    await new InMemoryPublicDecks(world).report(d.shareCode!, 'a'.repeat(32), 'spam', null);
    world.people.get(B)!.email = 'bob@example.com';
    // A share in flight lands just after the first block: the deck is shared again once.
    let escaped = false;
    const admin = (p: Person): AdminApi => {
      const real = new InMemoryAdmin(world, p.id);
      return Object.assign(Object.create(real) as AdminApi, {
        block: async (id: string) => {
          const n = await real.block(id);
          if (!escaped) {
            escaped = true;
            d.shareCode = world.freshCode();
          }
          return n;
        },
      });
    };
    world.addPerson(ADMIN, true);
    world.admins.add(ADMIN);
    start({ adminFor: admin });
    signIn(ADMIN);
    visit('#/admin');
    await flush();
    press("Block this person's sharing: Bad deck");
    await flush();
    expect(dialog()!.textContent).toContain('Block sharing for bob@example.com?');
    await confirmDialog("Block this person's sharing");
    expect(callsOf('admin_block_sharing')).toBe(2);
    expect(d.shareCode).toBeNull();
    expect(world.people.get(B)!.shareBlockedAt).not.toBeNull();
    expect(main().querySelector(`tr[data-user="${B}"]`)!.textContent).toContain('Sharing blocked');
    expect(reportRow('Bad deck')!.textContent).toContain('Sharing blocked');
    press('Allow sharing again: Bad deck');
    await flush();
    await confirmDialog('Allow sharing again');
    expect(world.people.get(B)!.shareBlockedAt).toBeNull();
  });

  it('says so when a share keeps escaping the block three times', async () => {
    const d = sharedDeck(B, { title: 'Bad deck' });
    await new InMemoryPublicDecks(world).report(d.shareCode!, 'a'.repeat(32), 'spam', null);
    const admin = (p: Person): AdminApi => {
      const real = new InMemoryAdmin(world, p.id);
      return Object.assign(Object.create(real) as AdminApi, {
        block: async (id: string) => {
          const n = await real.block(id);
          d.shareCode = world.freshCode();
          return n;
        },
      });
    };
    world.addPerson(ADMIN, true);
    world.admins.add(ADMIN);
    start({ adminFor: admin });
    signIn(ADMIN);
    visit('#/admin');
    await flush();
    press("Block this person's sharing: Bad deck");
    await flush();
    await confirmDialog("Block this person's sharing");
    expect(callsOf('admin_block_sharing')).toBe(3);
    expect(main().querySelector('.admin-status')!.textContent).toBe('Still sharing 1 deck: a share was under way. Block again.');
    expect(main().querySelector(`tr[data-user="${B}"]`)!.textContent).toContain('Still sharing 1 deck');
  });

  it('the blocked-terms box adds a term twice (TR-sad-2) and says how many decks it hid, refuses a one-letter term in words, and removes a term', async () => {
    sharedDeck(B, { title: 'Odd', cards: [{ t: 'A quuxly thing' }, ...words(5)] });
    await asAdmin();
    const term = main().querySelector<HTMLInputElement>('#admin-term')!;
    press('Add term');
    await flush();
    expect(text()).toContain('Type a term first.');
    term.value = 'a';
    press('Add term');
    await flush();
    await confirmDialog('Add term');
    expect(text()).toContain('That term was refused: it needs at least two letters from a to z');
    term.value = 'Quuxly';
    (main().querySelector<HTMLSelectElement>('#admin-category')!).value = 'hate';
    press('Add term');
    await flush();
    expect(dialog()!.textContent).toContain('Add "Quuxly" to the blocked terms?');
    await confirmDialog('Add term');
    expect(callsOf('admin_add_blocked_term')).toBe(3);
    expect(text()).toContain('Added "quuxly". 1 shared deck was hidden.');
    expect(world.terms).toEqual([{ term: 'quuxly', category: 'hate' }]);
    expect([...world.decks.values()][0]).toMatchObject({ status: 'hidden', hiddenReason: 'term' });
    expect(reportRow('Odd')).toBeDefined();
    term.value = 'quuxly';
    press('Remove term');
    await flush();
    await confirmDialog('Remove term');
    expect(text()).toContain('Removed "quuxly". Decks it hid stay hidden until you restore them.');
    expect(world.terms).toEqual([]);
  });

  it('a person who stops being an admin meanwhile sees the gate sentence; a deck gone meanwhile is said and the list read again', async () => {
    const d = sharedDeck(B, { title: 'Gone deck', status: 'hidden', hiddenReason: 'admin' });
    await asAdmin();
    world.decks.delete(d.id);
    press('Restore: Gone deck');
    await flush();
    await confirmDialog('Restore');
    expect(text()).toContain('That deck or person is no longer there.');
    expect(text()).toContain('No reported decks');
    sharedDeck(B, { title: 'Next', status: 'hidden', hiddenReason: 'admin' });
    visit('#/');
    visit('#/admin');
    await flush();
    world.admins.delete(ADMIN);
    press('Restore: Next');
    await flush();
    await confirmDialog('Restore');
    expect(h1()).toBe('This page is for HintWise admins');
  });

  it('AC-62 for the admin: after a change of person, nothing of the admin’s panel is shown to the next one', async () => {
    world.addPerson(A, true);
    Object.assign(world.people.get(A)!, { email: 'ann@example.com' });
    await asAdmin();
    expect(text()).toContain('ann@example.com');
    pressSignOut();
    signIn(A);
    await flush();
    expect(h1()).toBe('This page is for HintWise admins');
    expect(text()).not.toContain('ann@example.com');
    expect(text()).not.toContain('admin@example.com');
  });
});

describe('AC-63 the Share step says what anyone with the link will see', () => {
  it('beside Share in the editor until the deck is shared, again after Stop sharing, and on My decks', async () => {
    world.addPerson(A, true);
    const d = await world.repository(A).create({ title: 'Planets', topic: '', cards: words(6), source: 'typed' });
    start();
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    const what = 'Sharing makes a link. Anyone with the link sees the title, the topic note, and the cards with their clues, and nothing about you.';
    const line = () => main().querySelector<HTMLElement>('.share-what')!;
    expect(line().textContent).toBe(what);
    expect(line().hidden).toBe(false);
    expect(buttonNamed('Share')!.getAttribute('aria-describedby')).toContain(line().id);
    await pressShare('Share');
    expect(line().hidden).toBe(true);
    press('Stop sharing');
    await flush();
    await confirmDialog('Stop sharing');
    expect(line().hidden).toBe(false);
    visit('#/mine');
    await flush();
    expect(main().querySelector('.share-what')!.textContent).toBe(what);
  });

  it('a hidden deck’s editor links to My decks, where Duplicate is', async () => {
    world.addPerson(A, true);
    const d = sharedDeck(A, { status: 'hidden', hiddenReason: 'reports' });
    start();
    signIn(A);
    visit(`#/edit/${d.id}`);
    await flush();
    expect(text()).toContain('Duplicate it to share a copy.');
    expect([...main().querySelectorAll('.share-area a')].map((a) => a.getAttribute('href'))).toEqual(['#/mine']);
    expect(main().querySelector('.share-what')).toBeNull();
  });
});

describe('the admin page before the sign-in library has answered', () => {
  it('says it is checking the sign-in, then asks the database for an admin, or shows the gate for nobody', async () => {
    world.addPerson(ADMIN, true);
    world.admins.add(ADMIN);
    start({ onPerson: (cb) => void (personCb = cb) });
    visit('#/admin');
    expect(h1()).toBe('Admin');
    expect(text()).toContain('Checking your sign-in...');
    expect(world.calls).toEqual([]);
    personCb!({ id: ADMIN, email: 'admin@example.com' });
    await flush();
    expect(main().querySelector('.admin-counts')).not.toBeNull();
    app!.dispose();
    start({ onPerson: (cb) => void (personCb = cb) });
    visit('#/admin');
    personCb!(null);
    await flush();
    expect(h1()).toBe('This page is for HintWise admins');
  });
});

describe('round 1 fixes (review-m5b-r1.md)', () => {
  /** A visitor presses "Make my own copy" signed out on #/d/<code>, and does not sign in (Reviewer's probe). */
  async function copyWaiting(title = 'Weather') {
    const d = sharedDeck(ADMIN, { title });
    world.addPerson(B, true);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(session.get(PENDING_COPY_KEY)).toBe(d.shareCode);
    return d;
  }
  const ownDeck = () => session.set(DRAFT_KEY, JSON.stringify({ title: 'My own deck', topic: '', cards: words(6), source: 'pasted' }));

  it('R5b.1-1: a Save pressed signed out (AC-61) is the one completed at the sign-in, not an older waiting copy', async () => {
    await copyWaiting();
    ownDeck();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    expect(session.get(PENDING_KEY)).toBe('save');
    expect(session.get(PENDING_COPY_KEY)).toBeDefined();
    signIn(B);
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
    expect(location.hash).toMatch(/^#\/edit\/[0-9a-f-]{36}$/);
    expect(text()).not.toContain('Your copy is in My decks.');
    expect(session.has(PENDING_KEY)).toBe(false);
    // The copy is not made, and the saved deck's editor says so with a link back to its deck (D-135).
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
    const notice = main().querySelector('.copy-notice')!;
    expect(notice.textContent).toBe('The copy of the shared deck you asked for was not made, because a Save was waiting too. Open the shared deck to make your copy');
    expect(notice.querySelector('a')!.getAttribute('href')).toMatch(/^#\/d\/[23456789a-z]{12}$/);
    // Nothing is copied later: the deck's page opens with no copy, and the sentence is gone from other screens.
    visit(notice.querySelector('a')!.getAttribute('href')!);
    await flush();
    expect(h1()).toBe('Weather');
    expect(decksOf(B)).toHaveLength(1);
    visit('#/mine');
    visit(`#/edit/${decksOf(B)[0].id}`);
    await flush();
    expect(main().querySelector('.copy-notice')).toBeNull();
  });

  it('R5b.1-1: the same through Google’s return at /?code=', async () => {
    await copyWaiting();
    ownDeck();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    app!.dispose();
    history.replaceState(null, '', '/?code=fake');
    start();
    expect(location.hash).toBe('#/edit/new');
    signIn(B);
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
    expect(location.hash).toMatch(/^#\/edit\/[0-9a-f-]{36}$/);
    expect(main().querySelector('.copy-notice')).not.toBeNull();
  });

  it('R5b.1-1, the other order: a Save, then a copy pressed; at the sign-in on the deck’s page the Save completes and the copy is said not made', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    ownDeck();
    start();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    expect(session.get(PENDING_KEY)).toBe('save');
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(session.get(PENDING_KEY)).toBe('save');
    expect(session.get(PENDING_COPY_KEY)).toBe(d.shareCode);
    signIn(B);
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
    expect(location.hash).toMatch(/^#\/edit\/[0-9a-f-]{36}$/);
    expect(main().querySelector('.copy-notice a')!.getAttribute('href')).toBe(`#/d/${d.shareCode}`);
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
  });

  it('R5b.1-2: a copy that could not be made at the sign-in (deck hidden meanwhile) stops waiting; a later sign-in leaves a starter round alone', async () => {
    const d = await copyWaiting();
    Object.assign(d, { status: 'hidden', hiddenReason: 'reports' });
    visit('#/');
    signIn(B);
    await flush();
    expect(h1()).toBe('This deck is under review and cannot be played right now');
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
    visit('#/starter/animals/phone');
    press('Start round');
    run(3_000);
    const word = main().querySelector('.word')!.textContent;
    pressSignOut();
    signIn(B);
    await flush();
    expect(main().querySelector('.word')?.textContent).toBe(word);
    // Restored later: its link opens without making a copy nobody pressed for.
    Object.assign(d, { status: 'ok', hiddenReason: null });
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(h1()).toBe('Weather');
    expect(decksOf(B)).toHaveLength(0);
  });

  it('M5b-D1 (R5b.1-2): a copy whose read failed at the sign-in ends when the visitor leaves its page; a session lost on a starter round leaves the round going', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    const links = new InMemoryPublicDecks(world);
    let offline = false;
    start({ publicDecks: { shared: (c) => (offline ? Promise.reject(new Error('offline')) : links.shared(c)), report: (...a) => links.report(...a), countPlay: (c) => links.countPlay(c) } });
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    offline = true;
    signIn(B);
    await flush();
    expect(session.get(PENDING_COPY_KEY)).toBe(d.shareCode);
    visit('#/starter/animals/phone');
    press('Start round');
    run(3_000);
    const word = main().querySelector('.word')!.textContent;
    personCb!(null);
    await flush();
    expect(main().querySelector('.word')?.textContent).toBe(word);
    // M5b-D1: the copy waited for that one sign-in; leaving its deck's page ended it, so nothing is copied later.
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
    offline = false;
    signIn(B);
    await flush();
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(h1()).toBe('Weather');
    expect(decksOf(B)).toHaveLength(0);
  });

  it('M5b-D1: after a failed read at the sign-in, "Try again" on that page still makes the copy', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    const links = new InMemoryPublicDecks(world);
    let offline = false;
    start({ publicDecks: { shared: (c) => (offline ? Promise.reject(new Error('offline')) : links.shared(c)), report: (...a) => links.report(...a), countPlay: (c) => links.countPlay(c) } });
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    offline = true;
    signIn(B);
    await flush();
    expect(h1()).toBe('We could not open the deck');
    offline = false;
    press('Try again');
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['Copy of Weather']);
  });

  it('R5b.1-1: a tab holding both a waiting Save and a waiting copy (from before this fix) completes the Save', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    ownDeck();
    session.set(PENDING_KEY, 'save');
    session.set(PENDING_COPY_KEY, d.shareCode!);
    start();
    visit('#/edit/new');
    await flush();
    signIn(B);
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
  });

  it('R5b.1-4 (c): a people list that cannot be read after the block is "not known" too', async () => {
    const d = sharedDeck(B, { title: 'Bad deck' });
    await new InMemoryPublicDecks(world).report(d.shareCode!, 'a'.repeat(32), 'spam', null);
    let lose = false;
    await adminWith((real) => ({ users: () => (lose ? Promise.reject(new Error('offline')) : real.users()), block: async (id: string) => ((lose = true), real.block(id)) }));
    press("Block this person's sharing: Bad deck");
    await flush();
    await confirmDialog("Block this person's sharing");
    expect(main().querySelector('.admin-status')!.textContent).toContain('Sharing is blocked. Whether a share under way escaped the block could not be checked');
  });

  it('R5b.1-2: a removed deck ends the wait the same way', async () => {
    const d = await copyWaiting();
    world.decks.delete(d.id);
    signIn(B);
    await flush();
    expect(h1()).toBe('This deck is not here. The link may be wrong, or the owner may have removed it');
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
  });

  it('R5b.1-3: a shared deck’s phone and classroom rounds go on at a sign-in or sign-out from another tab, with no second read', async () => {
    const d = sharedDeck(ADMIN, { cards: words(8, 'Cow') });
    world.addPerson(B, true);
    start();
    visit(`#/d/${d.shareCode}/phone`);
    await flush();
    press('Start round');
    await flush();
    run(3_000);
    const word = main().querySelector('.word')?.textContent;
    expect(word).toMatch(/^Cow \d$/);
    signIn(B);
    await flush();
    expect(main().querySelector('.word')?.textContent).toBe(word);
    pressSignOut();
    await flush();
    expect(main().querySelector('.word')?.textContent).toBe(word);
    expect(callsOf('shared_deck')).toBe(1);
    visit(`#/d/${d.shareCode}/screen`);
    await flush();
    press('Start round');
    signIn(B);
    await flush();
    expect(buttonNamed('Start round')).toBeUndefined();
    expect(main().querySelector('.stage-word')!.textContent).toMatch(/^Cow \d$/);
  });

  it('R5b.1-3: a report half written on the shared page stays at a sign-in from another tab', async () => {
    const d = sharedDeck(ADMIN);
    world.addPerson(B, true);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Report this deck');
    main().querySelector('textarea')!.value = 'Half a note';
    signIn(B);
    await flush();
    expect(main().querySelector<HTMLElement>('.report-form')!.hidden).toBe(false);
    expect(main().querySelector('textarea')!.value).toBe('Half a note');
    expect(callsOf('shared_deck')).toBe(1);
  });

  it('R5b.1-3: the deck page is drawn again for a copy under way, so "Making your copy..." does not stay', async () => {
    const d = sharedDeck(ADMIN, { title: 'Kimplanet' });
    world.addPerson(A, true);
    world.addPerson(B, true);
    let release!: () => void;
    world.hold = (fn) => (fn === 'copy_shared_deck' ? new Promise<void>((r) => (release = r)) : undefined);
    start();
    signIn(A);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(text()).toContain('Making your copy...');
    pressSignOut();
    await flush();
    expect(text()).not.toContain('Making your copy...');
    release();
    await flush();
    expect(text()).not.toContain('Making your copy...');
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
  });

  async function adminWith(over: (real: InMemoryAdmin) => Partial<AdminApi>) {
    world.addPerson(ADMIN, true);
    world.admins.add(ADMIN);
    const real = new InMemoryAdmin(world, ADMIN);
    const api = Object.assign(Object.create(real) as AdminApi, over(real));
    start({ adminFor: () => api });
    signIn(ADMIN);
    visit('#/admin');
    await flush();
  }

  it('R5b.1-4 (a): an action that worked and a lost re-read say the action is done and offer "Try again" for the lists', async () => {
    const d = sharedDeck(B, { title: 'Bad deck', status: 'hidden', hiddenReason: 'admin' });
    let lose = false;
    await adminWith((real) => ({ users: () => (lose ? Promise.reject(new Error('offline')) : real.users()) }));
    lose = true;
    press('Delete deck: Bad deck');
    await flush();
    await confirmDialog('Delete deck');
    expect(world.decks.has(d.id)).toBe(false);
    const status = main().querySelector('.admin-status')!.textContent!;
    expect(status).not.toContain('That did not work');
    expect(status).toContain('Done. The lists could not be read again, so they may be out of date.');
    lose = false;
    press('Try again');
    await flush();
    expect(main().querySelector('.admin-status')!.textContent).toBe('Done.');
    expect(text()).toContain('No reported decks');
  });

  it('R5b.1-4 (a): the same for a term added while the lists cannot be read, and an action that failed still says so', async () => {
    sharedDeck(B, { title: 'Odd', cards: [{ t: 'A quuxly thing' }, ...words(5)] });
    let lose = false;
    let failHide = false;
    await adminWith((real) => ({ reports: () => (lose ? Promise.reject(new Error('offline')) : real.reports()), hide: (id: string) => (failHide ? Promise.reject(new Error('offline')) : real.hide(id)) }));
    lose = true;
    main().querySelector<HTMLInputElement>('#admin-term')!.value = 'quuxly';
    press('Add term');
    await flush();
    await confirmDialog('Add term');
    expect(main().querySelector('.term-status')!.textContent).toContain('Added "quuxly". 1 shared deck was hidden. The lists could not be read again');
    lose = false;
    sharedDeck(B, { title: 'Reported', status: 'ok' });
    await new InMemoryPublicDecks(world).report([...world.decks.values()].find((x) => x.title === 'Reported')!.shareCode!, 'a'.repeat(32), 'spam', null);
    visit('#/');
    visit('#/admin');
    await flush();
    failHide = true;
    press('Hide: Reported');
    await flush();
    await confirmDialog('Hide');
    expect(main().querySelector('.admin-status')!.textContent).toBe('That did not work. Check your connection and try again.');
  });

  it('R5b.1-4 (b): a deck gone meanwhile with a lost re-read says both, with no unhandled failure', async () => {
    const d = sharedDeck(B, { title: 'Gone deck', status: 'hidden', hiddenReason: 'admin' });
    let lose = false;
    await adminWith((real) => ({ stats: () => (lose ? Promise.reject(new Error('offline')) : real.stats()) }));
    world.decks.delete(d.id);
    lose = true;
    press('Restore: Gone deck');
    await flush();
    await confirmDialog('Restore');
    expect(main().querySelector('.admin-status')!.textContent).toContain('That deck or person is no longer there. The list is read again. The lists could not be read again');
  });

  it('R5b.1-4 (c): a person the people list does not show (past its 2,000 newest) is not taken as sharing nothing', async () => {
    const d = sharedDeck(B, { title: 'Bad deck' });
    await new InMemoryPublicDecks(world).report(d.shareCode!, 'a'.repeat(32), 'spam', null);
    await adminWith((real) => ({ users: async () => (await real.users()).filter((p) => p.userId !== B) }));
    press("Block this person's sharing: Bad deck");
    await flush();
    await confirmDialog("Block this person's sharing");
    expect(world.people.get(B)!.shareBlockedAt).not.toBeNull();
    expect(main().querySelector('.admin-status')!.textContent).toBe('Sharing is blocked. Whether a share under way escaped the block could not be checked: block again to be sure.');
    expect(callsOf('admin_block_sharing')).toBe(1);
  });

  it('R5b.1-5 (M2): a copy waiting for one deck is never made from another deck’s page', async () => {
    const x = sharedDeck(ADMIN, { title: 'Waiting deck' });
    const y = sharedDeck(ADMIN, { title: 'Other deck' });
    world.addPerson(B, true);
    const links = new InMemoryPublicDecks(world);
    let offline = false;
    start({ publicDecks: { shared: (c) => (offline && c === x.shareCode ? Promise.reject(new Error('offline')) : links.shared(c)), report: (...a) => links.report(...a), countPlay: (c) => links.countPlay(c) } });
    visit(`#/d/${x.shareCode}`);
    await flush();
    press('Make my own copy');
    offline = true;
    signIn(B);
    await flush();
    expect(h1()).toBe('We could not open the deck');
    expect(session.get(PENDING_COPY_KEY)).toBe(x.shareCode);
    visit(`#/d/${y.shareCode}`);
    await flush();
    expect(h1()).toBe('Other deck');
    expect(decksOf(B)).toHaveLength(0);
    expect(callsOf('copy_shared_deck')).toBe(0);
  });

  it('R5b.1-5 (M6): after a reload, the database’s "already reported" is remembered, so the next press sends nothing', async () => {
    const d = sharedDeck(A);
    const sent: unknown[] = [];
    const links = new InMemoryPublicDecks(world);
    const pub: PublicDecks = { shared: (c) => links.shared(c), countPlay: (c) => links.countPlay(c), report: (...a) => (sent.push(a), links.report(...a)) };
    const choose = (label: string) => {
      const l = [...main().querySelectorAll('label')].find((x) => x.textContent === label)!;
      (document.getElementById(l.htmlFor) as HTMLInputElement).click();
    };
    start({ publicDecks: pub });
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Report this deck');
    choose('Spam');
    press('Send report');
    await flush();
    app!.dispose();
    start({ publicDecks: pub });
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Report this deck');
    choose('Other');
    press('Send report');
    await flush();
    expect(text()).toContain('You already reported this deck.');
    expect(sent).toHaveLength(2);
    press('Report this deck');
    await flush();
    expect(main().querySelector('.report-form')).toBeNull();
    expect(text()).toContain('You already reported this deck.');
    expect(sent).toHaveLength(2);
  });

  it('R5b.1-5 (M7): rounds of a saved deck and of the draft count no play; only a link’s do (D-127)', async () => {
    world.addPerson(A, true);
    const own = sharedDeck(A, { title: 'Mine and shared' });
    ownDeck();
    let counted = 0;
    const links = new InMemoryPublicDecks(world);
    start({ publicDecks: { shared: (c) => links.shared(c), report: (...a) => links.report(...a), countPlay: (c) => (counted++, links.countPlay(c)) } });
    signIn(A);
    for (const hash of [`#/mine/${own.id}/phone`, '#/draft/phone']) {
      visit(hash);
      await flush();
      press('Start round');
      await flush();
    }
    for (const hash of [`#/mine/${own.id}/screen`, '#/draft/screen']) {
      visit(hash);
      await flush();
      press('Start round');
    }
    expect(counted).toBe(0);
    expect(events.filter(([n]) => n === 'deck_started')).toHaveLength(4);
    visit(`#/d/${own.shareCode}/phone`);
    await flush();
    press('Start round');
    expect(counted).toBe(1);
  });
});

describe('fix after round 2 (review-m5b-r2.md)', () => {
  const NOT_MADE = 'The copy of the shared deck you asked for was not made, because a Save was waiting too. Open the shared deck to make your copy';
  const ownDeck = () => session.set(DRAFT_KEY, JSON.stringify({ title: 'My own deck', topic: '', cards: words(6), source: 'pasted' }));
  /** A copy and a Save both pressed signed out; the person B exists, an adult when `adult`. */
  async function bothWaiting(adult: boolean) {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, adult);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    ownDeck();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    return d;
  }

  it('R5b.2-1: a cancelled adult question leaves a true sentence: the copy was not made, and nothing claims a save', async () => {
    const d = await bothWaiting(false);
    signIn(B);
    await flush();
    expect(dialog()!.textContent).toContain('Accounts are for adults. Are you 18 or older?');
    await cancelDialog();
    expect(decksOf(B)).toHaveLength(0);
    expect(main().querySelector('.copy-notice')!.textContent).toBe(NOT_MADE);
    expect(main().querySelector('.copy-notice a')!.getAttribute('href')).toBe(`#/d/${d.shareCode}`);
    expect(text()).not.toMatch(/saved first|Saved to My decks/);
  });

  it('R5b.2-1: at the 51st deck the sentence and the database’s refusal do not contradict each other', async () => {
    await bothWaiting(true);
    for (let i = 0; i < 50; i++) await world.repository(B).create({ title: `D${i}`, topic: '', cards: words(5), source: 'typed' });
    signIn(B);
    await flush();
    expect(decksOf(B)).toHaveLength(50);
    expect(main().querySelector('.copy-notice')!.textContent).toBe(NOT_MADE);
    expect(text()).toContain(DECK_LIMIT_SENTENCE);
    expect(text()).not.toMatch(/saved first|Saved to My decks/);
  });

  it('R5b.2-1: after a Save that worked, the sentence is the same and the deck is saved', async () => {
    await bothWaiting(true);
    signIn(B);
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
    expect(main().querySelector('.copy-notice')!.textContent).toBe(NOT_MADE);
  });

  it('R5b.2-4: a Save waiting while the emailed code is typed on a shared deck’s page or a starter deck’s page completes (AC-61)', async () => {
    for (const page of ['shared', 'starter'] as const) {
      app?.dispose();
      session.clear();
      world = new MemoryWorld();
      const d = sharedDeck(ADMIN, { title: 'Weather' });
      world.addPerson(B, true);
      ownDeck();
      start();
      visit('#/edit/new');
      await flush();
      press('Save');
      await flush();
      visit(page === 'shared' ? `#/d/${d.shareCode}` : '#/starter/animals');
      await flush();
      signIn(B);
      await flush();
      expect(decksOf(B).map((x) => x.title), page).toEqual(['My own deck']);
      expect(location.hash, page).toMatch(/^#\/edit\/[0-9a-f-]{36}$/);
    }
  });

  it('R5b.2-4: a round in progress (starter or shared) still goes on with a Save waiting', async () => {
    const d = sharedDeck(ADMIN, { cards: words(8, 'Cow') });
    world.addPerson(B, true);
    ownDeck();
    start();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    visit(`#/d/${d.shareCode}/phone`);
    await flush();
    press('Start round');
    await flush();
    run(3_000);
    const word = main().querySelector('.word')?.textContent;
    expect(word).toMatch(/^Cow \d$/);
    signIn(B);
    await flush();
    expect(main().querySelector('.word')?.textContent).toBe(word);
    expect(session.get(PENDING_KEY)).toBe('save');
  });

  it('R5b.2-5 (M3): a resumed copy refused at the sign-in stops waiting, so a reload makes no second try', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    for (let i = 0; i < 50; i++) await world.repository(B).create({ title: `D${i}`, topic: '', cards: words(5), source: 'typed' });
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    signIn(B);
    await flush();
    expect(text()).toContain('50 saved decks');
    expect(session.has(PENDING_COPY_KEY)).toBe(false);
    app!.dispose();
    start();
    signIn(B);
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(callsOf('copy_shared_deck')).toBe(1);
  });

  it('R5b.2-5 (N14): a person no longer an admin at the re-read after an action sees the gate sentence', async () => {
    world.addPerson(ADMIN, true);
    world.admins.add(ADMIN);
    sharedDeck(B, { title: 'Bad deck', status: 'hidden', hiddenReason: 'admin' });
    start();
    signIn(ADMIN);
    visit('#/admin');
    await flush();
    let deleted = false;
    world.hold = (fn) => {
      // The admin row goes after the delete worked and before the lists are read again.
      if (fn === 'admin_delete_deck') deleted = true;
      else if (deleted) world.admins.delete(ADMIN);
    };
    press('Delete deck: Bad deck');
    await flush();
    await confirmDialog('Delete deck');
    expect([...world.decks.values()].some((x) => x.title === 'Bad deck')).toBe(false);
    expect(h1()).toBe('This page is for HintWise admins');
    expect(text()).not.toContain('Try again');
  });
});

describe('findings carried to milestone 6 (R5b.2-2, R5b.2-3, R5b.F1-1, R5b.F1-2)', () => {
  const ownDeck = () => session.set(DRAFT_KEY, JSON.stringify({ title: 'My own deck', topic: '', cards: words(6), source: 'pasted' }));
  /** A person whose session drops and comes back (another tab, a failed refresh): no "Sign out" press. */
  const dropSession = () => personCb!(null);
  const writeReport = (note: string) => {
    press('Report this deck');
    main().querySelector<HTMLInputElement>('input[type="radio"]')!.checked = true;
    main().querySelector('textarea')!.value = note;
  };
  const reportKept = (note: string) => {
    expect(main().querySelector<HTMLElement>('.report-form')!.hidden).toBe(false);
    expect(main().querySelector('textarea')!.value).toBe(note);
  };

  it('R5b.2-2: an adult question left open by leaving the page does not make a later shared page draw again at a change of person', async () => {
    const first = sharedDeck(ADMIN, { title: 'Kimplanet' });
    const second = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(A, false);
    start();
    signIn(A);
    visit(`#/d/${first.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(dialog()!.textContent).toContain('Accounts are for adults. Are you 18 or older?');
    // The site's name instead of an answer: the question never settles.
    visit('#/');
    await flush();
    visit(`#/d/${second.shareCode}`);
    await flush();
    writeReport('Half a note');
    const reads = callsOf('shared_deck');
    pressSignOut();
    await flush();
    reportKept('Half a note');
    expect(callsOf('shared_deck')).toBe(reads);
  });

  it('R5b.2-2, the nearest case: a copy under way on this page still draws it again at a change of person', async () => {
    const d = sharedDeck(ADMIN, { title: 'Kimplanet' });
    world.addPerson(A, false);
    start();
    signIn(A);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(dialog()).not.toBeNull();
    const reads = callsOf('shared_deck');
    pressSignOut();
    await flush();
    expect(dialog()).toBeNull();
    expect(callsOf('shared_deck')).toBe(reads + 1);
  });

  it('R5b.2-3: A’s copy refusal goes when A signs out and B signs in; it stays while A stays; a dropped session clears it too', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(A, true);
    world.addPerson(B, true);
    for (let i = 0; i < 50; i++) await world.repository(A).create({ title: `D${i}`, topic: '', cards: words(5), source: 'typed' });
    start();
    signIn(A);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(text()).toContain('50 saved decks');
    // The nearest case: A stays, the sentence stays.
    run(10_000);
    await flush();
    expect(text()).toContain('50 saved decks');
    pressSignOut();
    await flush();
    signIn(B);
    await flush();
    expect(text()).not.toContain('50 saved decks');
    expect(main().querySelector('.copy-status')!.textContent).toBe('');
    // Another form: the refusal again, then a session that drops without "Sign out".
    signIn(A);
    await flush();
    press('Make my own copy');
    await flush();
    expect(text()).toContain('50 saved decks');
    dropSession();
    await flush();
    expect(text()).not.toContain('50 saved decks');
    expect(callsOf('shared_deck')).toBe(1);
  });

  it('R5b.F1-1 (F1e): a Save waiting while an emailed code is typed on a shared page with a report half written keeps the note; the Save waits for the editor', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    ownDeck();
    start();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    visit(`#/d/${d.shareCode}`);
    await flush();
    writeReport('Half a note');
    signIn(B);
    await flush();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    reportKept('Half a note');
    expect(decksOf(B)).toHaveLength(0);
    expect(session.get(PENDING_KEY)).toBe('save');
    // The editor, opened later, completes the Save (AC-61).
    visit('#/edit/new');
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
  });

  it('R5b.F1-1 (F1f): a session that drops and comes back on a shared page with a report open keeps the note', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather', cards: words(8, 'Cow') });
    world.addPerson(B, true);
    ownDeck();
    start();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    // Signed in during the shared deck's round: the Save keeps waiting (R5b.2-4).
    visit(`#/d/${d.shareCode}/phone`);
    await flush();
    signIn(B);
    await flush();
    expect(session.get(PENDING_KEY)).toBe('save');
    visit(`#/d/${d.shareCode}`);
    await flush();
    writeReport('Half a note');
    const reads = callsOf('shared_deck');
    dropSession();
    await flush();
    signIn(B);
    await flush();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    reportKept('Half a note');
    expect(callsOf('shared_deck')).toBe(reads);
  });

  it('R5b.F1-1, the nearest case and another form: with the form closed the page still goes to the editor; open with nothing typed it stays', async () => {
    for (const open of [false, true]) {
      app?.dispose();
      session.clear();
      world = new MemoryWorld();
      const d = sharedDeck(ADMIN, { title: 'Weather' });
      world.addPerson(B, true);
      ownDeck();
      start();
      visit('#/edit/new');
      await flush();
      press('Save');
      await flush();
      visit(`#/d/${d.shareCode}`);
      await flush();
      if (open) press('Report this deck');
      signIn(B);
      await flush();
      if (open) {
        expect(location.hash).toBe(`#/d/${d.shareCode}`);
        expect(main().querySelector<HTMLElement>('.report-form')!.hidden).toBe(false);
      } else {
        expect(location.hash).toMatch(/^#\/edit\/[0-9a-f-]{36}$/);
        expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
      }
    }
  });

  it('R5b.F1-2 (X3): a starter round goes on at a sign-in with a Save waiting', async () => {
    world.addPerson(B, true);
    ownDeck();
    start();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    visit('#/starter/animals/phone');
    await flush();
    press('Start round');
    await flush();
    run(3_000);
    const word = main().querySelector('.word')?.textContent;
    expect(word).toBeTruthy();
    signIn(B);
    await flush();
    expect(location.hash).toBe('#/starter/animals/phone');
    expect(main().querySelector('.word')?.textContent).toBe(word);
    expect(session.get(PENDING_KEY)).toBe('save');
  });

  it('R5b.F1-2 (X7): a person with a Save waiting whose session drops on a shared page (form closed) keeps the page, with no second read', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather', cards: words(8, 'Cow') });
    world.addPerson(B, true);
    ownDeck();
    start();
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    visit(`#/d/${d.shareCode}/phone`);
    await flush();
    signIn(B);
    await flush();
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Report this deck');
    press('Cancel');
    // R6.1-4 (a): the Cancel settles before the session drops, so the page is not busy and only `!!person` keeps it.
    await flush();
    expect(main().querySelector('.report-form')).toBeNull();
    const reads = callsOf('shared_deck');
    const node = main().querySelector('.shared-page');
    dropSession();
    await flush();
    expect(callsOf('shared_deck')).toBe(reads);
    expect(main().querySelector('.shared-page')).toBe(node);
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
  });
});

describe('review of milestone 6 (R6.1-2, R6.1-4)', () => {
  const ownDeck = () => session.set(DRAFT_KEY, JSON.stringify({ title: 'My own deck', topic: '', cards: words(6), source: 'pasted' }));
  const writeReport = (note: string) => {
    press('Report this deck');
    main().querySelector<HTMLInputElement>('input[type="radio"]')!.checked = true;
    main().querySelector('textarea')!.value = note;
  };
  /** A Save asked for signed out, then the shared deck's page. */
  async function saveWaitingOn(code: string) {
    visit('#/edit/new');
    await flush();
    press('Save');
    await flush();
    visit(`#/d/${code}`);
    await flush();
  }

  it('R6.1-2: a report that could not be sent keeps its note; a sign-in with a Save waiting keeps the page', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    ownDeck();
    const links = new InMemoryPublicDecks(world);
    start({ publicDecks: { shared: (c) => links.shared(c), countPlay: (c) => links.countPlay(c), report: () => Promise.reject(new Error('offline')) } });
    await saveWaitingOn(d.shareCode!);
    writeReport('The third card names a real pupil');
    press('Send report');
    await flush();
    expect(text()).toContain('We could not send the report. Check your connection and try again.');
    signIn(B);
    await flush();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    expect(session.get(PENDING_KEY)).toBe('save');
    press('Report this deck');
    expect(main().querySelector('textarea')!.value).toBe('The third card names a real pupil');
  });

  it('R6.1-2, the nearest cases: a note written and cancelled keeps the page; a report sent does not hold it', async () => {
    for (const sent of [false, true]) {
      app?.dispose();
      session.clear();
      world = new MemoryWorld();
      const d = sharedDeck(ADMIN, { title: 'Weather' });
      world.addPerson(B, true);
      ownDeck();
      start();
      await saveWaitingOn(d.shareCode!);
      writeReport('A note');
      press(sent ? 'Send report' : 'Cancel');
      await flush();
      if (sent) expect(text()).toContain('Thank you.');
      signIn(B);
      await flush();
      if (sent) expect(location.hash).toMatch(/^#\/edit\/[0-9a-f-]{36}$/);
      else expect(location.hash).toBe(`#/d/${d.shareCode}`);
    }
  });

  it('Manager’s note on D-157: a Save kept waiting by a report says so on the page, and its link finishes it; a change of person clears it', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    ownDeck();
    start();
    await saveWaitingOn(d.shareCode!);
    expect(text()).not.toContain('Your deck is not saved yet');
    writeReport('A note');
    signIn(B);
    await flush();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    const status = main().querySelector('.save-status')!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toContain('You are signed in. Your deck is not saved yet: when you have finished here, open it to save it.');
    const link = [...status.querySelectorAll('a')].find((x) => x.textContent === 'Open my deck to save it')!;
    expect(link.getAttribute('href')).toBe('#/edit/new');
    personCb!(null);
    await flush();
    expect(main().querySelector('.save-status')!.textContent).toBe('');
    signIn(B);
    await flush();
    visit('#/edit/new');
    await flush();
    await flush();
    expect(decksOf(B).map((x) => x.title)).toEqual(['My own deck']);
  });

  it('R6.F2-1: a sign-in on a busy shared page with no Save waiting says nothing about a Save', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    writeReport('A note');
    signIn(B);
    await flush();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    expect(main().querySelector('.save-status')!.textContent).toBe('');
  });

  it('Manager’s T0 note on D-163: a Share kept waiting by a report says it is not shared yet, and its link’s editor asks first', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    ownDeck();
    start();
    visit('#/edit/new');
    await flush();
    press('Share');
    await flush();
    expect(session.get(PENDING_KEY)).toBe('share');
    visit(`#/d/${d.shareCode}`);
    await flush();
    writeReport('A note');
    press('Cancel');
    await flush();
    signIn(B);
    await flush();
    expect(location.hash).toBe(`#/d/${d.shareCode}`);
    const status = main().querySelector('.save-status')!;
    expect(status.textContent).toContain('You are signed in. Your deck is not shared yet: when you have finished here, open it to choose whether to share it.');
    expect(status.textContent).not.toContain('save');
    const link = [...status.querySelectorAll('a')].find((x) => x.textContent === 'Open my deck to share it')!;
    expect(link.getAttribute('href')).toBe('#/edit/new');
    visit('#/edit/new');
    await flush();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Share this deck?');
  });

  it('R6.F1-2 (S5, S6): a note with no reason, cancelled, and a reason with no note whose send failed, each keep the page', async () => {
    for (const form of ['note only, cancelled', 'reason only, send failed'] as const) {
      app?.dispose();
      session.clear();
      world = new MemoryWorld();
      const d = sharedDeck(ADMIN, { title: 'Weather' });
      world.addPerson(B, true);
      ownDeck();
      const links = new InMemoryPublicDecks(world);
      start({ publicDecks: { shared: (c) => links.shared(c), countPlay: (c) => links.countPlay(c), report: () => Promise.reject(new Error('offline')) } });
      await saveWaitingOn(d.shareCode!);
      press('Report this deck');
      if (form === 'note only, cancelled') {
        main().querySelector('textarea')!.value = 'Only a note';
        press('Cancel');
      } else {
        main().querySelector<HTMLInputElement>('input[type="radio"]')!.checked = true;
        press('Send report');
      }
      await flush();
      signIn(B);
      await flush();
      expect(location.hash, form).toBe(`#/d/${d.shareCode}`);
      expect(session.get(PENDING_KEY), form).toBe('save');
    }
  });

  it('R6.1-4 (Q8): a second press of "Report this deck" while its dialog is open opens no second dialog', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Report this deck');
    main().querySelector<HTMLButtonElement>('.report-button')!.click();
    await flush();
    expect(main().querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(main().querySelectorAll('.report-form')).toHaveLength(1);
  });

  it('R6.1-4 (Q6): leaving a shared page removes its listener for a change of person', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    const added: (() => void)[] = [];
    const removed: (() => void)[] = [];
    const view = await new InMemoryPublicDecks(world).shared(d.shareCode!);
    if (view.status !== 'ok') throw new Error('no deck');
    const s = sharedScreen(view, {
      code: d.shareCode!,
      go: () => undefined,
      copy: () => new Promise(() => undefined),
      report: () => new Promise(() => undefined),
      reported: new Set(),
      onPersonChange: (fn) => {
        added.push(fn);
        return () => void removed.push(fn);
      },
    });
    expect(added).toHaveLength(1);
    expect(removed).toHaveLength(0);
    s.dispose();
    expect(removed).toEqual(added);
  });

  it('R6.1-4 (Q9): an older copy that ends late leaves the newer copy under way, so a change of person draws its page again', async () => {
    const d = sharedDeck(ADMIN, { title: 'Weather' });
    world.addPerson(B, true);
    const answers: ((v: unknown) => void)[] = [];
    const fails: ((e: unknown) => void)[] = [];
    start({
      decksFor: (p) =>
        ({
          ...world.repository(p.id),
          adultConfirmed: async () => true,
          copyShared: () =>
            new Promise((ok, no) => {
              answers.push(ok);
              fails.push(no);
            }),
        }) as never,
    });
    signIn(B);
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    visit('#/');
    visit(`#/d/${d.shareCode}`);
    await flush();
    press('Make my own copy');
    await flush();
    expect(fails).toHaveLength(2);
    fails[0](new Error('offline'));
    await flush();
    const node = main().querySelector('.shared-page');
    expect(text()).toContain('Making your copy...');
    personCb!(null);
    await flush();
    expect(main().querySelector('.shared-page')).not.toBe(node);
    expect(text()).not.toContain('Making your copy...');
  });

  it('R6.1-4 (Q1): leaving a round mid-play takes the round’s class off the page', async () => {
    start();
    visit('#/starter/animals/phone');
    await flush();
    press('Start round');
    await flush();
    expect(document.documentElement.classList.contains('sad-round')).toBe(true);
    run(3_000);
    expect(document.documentElement.classList.contains('sad-round')).toBe(true);
    visit('#/starter/animals');
    await flush();
    expect(document.documentElement.classList.contains('sad-round')).toBe(false);
  });
});

describe('AC-74 text from other people is text, never markup', () => {
  const XSS = '<img src=x onerror="window.__pwned=1">';

  it('a deck titled as markup shows as typed on the shared page, the library and the admin page, and runs nothing', async () => {
    const d = sharedDeck(B, { title: XSS, topic: XSS, cards: [{ t: '<b>bold</b>', h: '<i>x</i>' }, ...words(5)] });
    world.people.get(B)!.email = '<script>x</script>@example.com';
    await new InMemoryPublicDecks(world).report(d.shareCode!, 'a'.repeat(32), 'other', '<svg onload=alert(1)>');
    world.addPerson(ADMIN, true);
    world.admins.add(ADMIN);
    start();
    visit(`#/d/${d.shareCode}`);
    await flush();
    expect(h1()).toBe(XSS);
    expect(main().querySelector('img, script, svg, b, i')).toBeNull();
    signIn(B);
    visit('#/mine');
    await flush();
    expect(text()).toContain(XSS);
    expect(main().querySelector('img, script, svg, b, i')).toBeNull();
    signIn(ADMIN);
    visit('#/admin');
    await flush();
    press(`Show the cards: ${XSS}`);
    await flush();
    expect(text()).toContain('<b>bold</b> (clue: <i>x</i>)');
    expect(text()).toContain('<svg onload=alert(1)>');
    expect(text()).toContain('<script>x</script>@example.com');
    expect(main().querySelector('img, script, svg, b, i')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('src/ sets no innerHTML, outerHTML or insertAdjacentHTML from anything but a constant string', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.(ts|js)$/.test(f.name)) files.push(p);
      }
    };
    walk('src');
    // The template's sign-in panel sets two static pieces of markup from constants of its own (the sign-in glyph and
    // Google's G, an unmodified asset); both are named here, so any other use fails (D-130).
    const allowed = new Set(['src/lib/auth.ts: glyph.innerHTML = icon; // static markup from this file', 'src/lib/auth.ts: logo.innerHTML = googleLogoSvg(); // a static asset bundled with the app']);
    const found: string[] = [];
    for (const f of files) {
      const lines = fs.readFileSync(f, 'utf8').split('\n');
      for (const line of lines) {
        const t = line.trim();
        if (t.startsWith('*') || t.startsWith('//')) continue;
        if (!/\b(innerHTML|outerHTML)\s*[+]?=|insertAdjacentHTML\s*\(/.test(t)) continue;
        const constant = /\b(innerHTML|outerHTML)\s*=\s*(['"`])[^'"`$]*\2\s*;/.test(t);
        if (!constant) found.push(`${f.split(path.sep).join('/')}: ${t}`);
      }
    }
    expect(found.filter((x) => !allowed.has(x))).toEqual([]);
    expect(found).toHaveLength(2);
  });
});

describe('AC-75 the events', () => {
  it('making, saving, sharing and reporting send only the listed events, with no code, title, card, topic, name, email or key', async () => {
    const reply = { content: [{ type: 'text', text: JSON.stringify({ refused: false, cards: words(30, 'Planet').map((c) => ({ t: c.t })) }) }], stop_reason: 'end_turn' };
    const maker: MakerCalls = {
      ask: async () => reply as never,
      check: async () => ({ allowed: true, scope: null, resets_at: null, calls_left: 3, limits: [] }),
    };
    world.addPerson(A, true);
    start({ maker });
    signIn(A);
    visit('#/make');
    await flush();
    const topic = main().querySelector<HTMLInputElement>('input[type="text"]')!;
    topic.value = 'Secret topic';
    topic.dispatchEvent(new Event('input', { bubbles: true }));
    press('Make a deck');
    await flush();
    expect(location.hash).toBe('#/edit/new');
    visit('#/edit/new');
    press('Save');
    await flush();
    await pressShare('Share');
    const code = decksOf(A)[0].shareCode!;
    visit(`#/d/${code}`);
    await flush();
    press('Report this deck');
    const l = [...main().querySelectorAll('label')].find((x) => x.textContent === 'Spam')!;
    (document.getElementById(l.htmlFor) as HTMLInputElement).click();
    press('Send report');
    await flush();
    expect(events).toEqual([['deck_made', { source: 'gateway' }], ['deck_saved', undefined], ['deck_shared', undefined], ['report_sent', undefined]]);
    const all = JSON.stringify(events);
    for (const secret of [code, 'Secret topic', 'Planet', A, '@example.com', decksOf(A)[0].title]) expect(all).not.toContain(secret);
  });
});
