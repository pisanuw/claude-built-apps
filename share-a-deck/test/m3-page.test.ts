// @vitest-environment jsdom
/**
 * Milestone 3 on the page under jsdom, with a fake clock and timers: the deck page's four modes, the imposter game
 * (AC-34, AC-36, AC-37, AC-38), the classroom screen (AC-40, AC-41; the layout of AC-39 is measured in Chromium) and
 * the print view (AC-43's options, AC-45); the draft's routes; S3-4's held keys on the classroom screen. e2e/m3.spec.ts
 * runs what needs a real browser.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayDeck } from '../src/core/deck';
import { seeded } from '../src/core/random';
import { SETTINGS_KEY } from '../src/core/settings';
import { STARTERS } from '../src/core/starters';
import type { AudioContextCtor } from '../src/lib/sound';
import { mountApp, type App, type AppDeps } from '../src/ui/app';
import { VIBRATE } from '../src/lib/device';
import { browserFullscreen, KEYS, STAGE_CLASS, wordSteps } from '../src/ui/classroom';
import { fitText } from '../src/ui/fit';
import { PRINT_ROUTE_CLASS } from '../src/ui/print';

const HTML = fs.readFileSync('index.html', 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script type="module"'));

let app: App | null = null;
let clock = 0;
let nextHandle = 1;
const intervals = new Map<number, () => void>();
const timeouts = new Map<number, { at: number; fn: () => void }>();
let said: string[] = [];
let lastSaid: Node | null = null;

const announcer = () => document.querySelector<HTMLElement>('main .announcer');
const listen = () => {
  const node = announcer()?.firstChild ?? null;
  if (node && node !== lastSaid) said.push(node.textContent ?? '');
  lastSaid = node;
};
const run = (ms: number) => {
  for (let t = 0; t < ms; t += 50) {
    clock += 50;
    for (const [h, x] of [...timeouts]) if (x.at <= clock) {
      timeouts.delete(h);
      x.fn();
    }
    for (const fn of [...intervals.values()]) fn();
    listen();
  }
};

class FakeAudio {
  static played: { type: string; freq: number }[] = [];
  static made = 0;
  state = 'suspended';
  currentTime = 0;
  destination = {};
  constructor() {
    FakeAudio.made++;
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  createGain() {
    return { gain: { setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined }, connect: () => undefined };
  }
  createOscillator() {
    const o = {
      type: 'sine',
      f: 0,
      frequency: { setValueAtTime: (v: number) => void (o.f = v), linearRampToValueAtTime: () => undefined },
      connect: () => undefined,
      start: () => FakeAudio.played.push({ type: o.type, freq: o.f }),
      stop: () => undefined,
    };
    return o;
  }
}
const BUZZER = { type: 'sawtooth', freq: 140 };

const DRAFT: PlayDeck = {
  title: 'Fish',
  topic: 'Under the sea',
  cards: [
    { t: 'Shark', h: 'Big teeth' },
    { t: 'Cod' },
    { t: 'Eel', h: 'Long and slippery' },
    { t: 'Ray', h: 'Flat' },
    { t: 'Tuna', h: 'In a can' },
    { t: 'Trout' },
  ],
};

function start(over: Partial<AppDeps> = {}): App {
  document.body.innerHTML = BODY;
  app = mountApp(document.getElementById('app')!, {
    mountSignIn: null,
    onPerson: (cb) => cb(null),
    storeFor: () => null,
    now: () => clock,
    rng: () => seeded(11),
    setInterval: (fn) => {
      const h = nextHandle++;
      intervals.set(h, fn);
      return h;
    },
    clearInterval: (h) => void intervals.delete(h as number),
    setTimeout: (fn, ms) => {
      const h = nextHandle++;
      timeouts.set(h, { at: clock + ms, fn });
      return h;
    },
    clearTimeout: (h) => void timeouts.delete(h as number),
    audio: () => FakeAudio as unknown as AudioContextCtor,
    nav: {},
    orientation: () => undefined,
    screenAngle: () => 0,
    draft: () => DRAFT,
    fullscreen: () => null,
    ...over,
  });
  listen();
  return app;
}

const main = () => document.querySelector('main')!;
const text = () => main().textContent ?? '';
const buttons = () => [...main().querySelectorAll('button')];
const buttonNamed = (name: string) => buttons().find((b) => (b.querySelector('.stage-label')?.textContent ?? b.textContent)?.trim() === name);
const press = (name: string) => {
  const b = buttonNamed(name);
  if (!b) throw new Error(`no button "${name}" in: ${text()}`);
  b.click();
  listen();
};
const visit = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  listen();
};
const labelled = <T extends HTMLElement>(label: string): T => {
  const l = [...main().querySelectorAll('label')].find((x) => x.textContent === label);
  if (!l) throw new Error(`no field "${label}"`);
  return document.getElementById(l.htmlFor) as T;
};
const choose = (label: string, value: string) => {
  const s = labelled<HTMLSelectElement>(label);
  s.value = value;
  s.dispatchEvent(new Event('change'));
};
const typeIn = (label: string, value: string) => {
  const i = labelled<HTMLInputElement>(label);
  i.value = value;
  i.dispatchEvent(new InputEvent('input'));
};
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
  listen();
};
/** A key pressed on the focused element (or the body), as a browser sends it. */
const key = (k: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? document.body) => {
  const down = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(down);
  const up = new KeyboardEvent('keyup', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(up);
  listen();
  return { down, up };
};

beforeEach(async () => {
  // jsdom queues its own hashchange for a write to location.hash (a mode button): let an earlier test's fire now,
  // while no page listens, rather than at this test's first await.
  await new Promise((r) => setTimeout(r, 0));
  clock = 1000;
  intervals.clear();
  timeouts.clear();
  said = [];
  lastSaid = null;
  FakeAudio.played = [];
  FakeAudio.made = 0;
  localStorage.clear();
  history.replaceState(null, '', '/');
});
afterEach(() => {
  app?.dispose();
  app = null;
  setHidden(false);
  vi.restoreAllMocks();
});

describe('the deck page and the routes of milestone 3', () => {
  it('offers the four ways to play, each opening its route', () => {
    start();
    visit('#/starter/animals');
    expect(buttons().map((b) => b.textContent)).toEqual(['Play on a phone', 'Play on the classroom screen', 'Play the imposter game', 'Print cards']);
    for (const [name, mode] of [
      ['Play on the classroom screen', 'screen'],
      ['Play the imposter game', 'imposter'],
      ['Print cards', 'print'],
      ['Play on a phone', 'phone'],
    ]) {
      visit('#/starter/animals');
      press(name);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(location.hash).toBe(`#/starter/animals/${mode}`);
      expect(app!.route()).toEqual({ name: 'mode', deck: { kind: 'starter', id: 'animals' }, mode });
    }
  });

  it('plays the draft on its routes where the build has one, with its title and topic note', () => {
    start();
    visit('#/draft');
    expect(main().querySelector('h1')!.textContent).toBe('Fish');
    expect(text()).toContain('6 cards');
    expect(text()).toContain('Under the sea');
    for (const m of ['phone', 'screen', 'imposter', 'print']) {
      visit(`#/draft/${m}`);
      expect(app!.route(), m).toEqual({ name: 'mode', deck: { kind: 'draft', id: '' }, mode: m });
      expect(main().querySelector('h1')!.textContent).toBe('Fish');
    }
  });

  it('says "not here" for the draft when there is none, and too few cards for a short one', () => {
    start({ draft: () => null });
    visit('#/draft/print');
    expect(main().querySelector('h1')!.textContent).toBe('That page is not here');
    app!.dispose();
    start({ draft: () => ({ title: 'Tiny', topic: '', cards: [{ t: 'a' }, { t: 'b' }, { t: 'c' }, { t: 'd' }] }) });
    for (const m of ['screen', 'imposter', 'print', 'phone']) {
      visit(`#/draft/${m}`);
      expect(text(), m).toContain('This deck has too few cards to play');
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('the imposter game', () => {
  /** Starts a game of `n` players; returns each player's screen text before and after "Show my word". */
  const passRound = (n: number) => {
    const before: string[] = [];
    const after: string[] = [];
    const secrets: string[] = [];
    for (let i = 0; i < n; i++) {
      before.push(text() + (announcer()?.textContent ?? ''));
      run(600);
      press('Show my word');
      after.push(text());
      secrets.push(main().querySelector('.secret-word')!.textContent!);
      press('Hide and pass on');
    }
    const word = secrets.find((w) => w !== 'You are the imposter') ?? '';
    return { before, after, secrets, word };
  };

  it('AC-34: 3 to 12 players and up to floor((n-1)/2) imposters; anything else is refused in words and does not start', () => {
    start();
    visit('#/starter/animals/imposter');
    expect(labelled<HTMLInputElement>('Players (3 to 12)').value).toBe('4');
    expect(labelled<HTMLInputElement>('Imposters').value).toBe('1');
    for (const [players, imposters, message] of [
      ['2', '1', 'Choose from 3 to 12 players.'],
      ['13', '1', 'Choose from 3 to 12 players.'],
      ['', '1', 'Choose from 3 to 12 players.'],
      ['4', '2', 'With 4 players, choose 1 imposter.'],
      ['12', '6', 'With 12 players, choose from 1 to 5 imposters.'],
      ['6', '0', 'With 6 players, choose from 1 to 2 imposters.'],
    ]) {
      typeIn('Players (3 to 12)', players);
      typeIn('Imposters', imposters);
      press('Start game');
      const alert = main().querySelector('[role="alert"]');
      expect(alert?.textContent, `${players}/${imposters}`).toBe(message);
      expect(buttonNamed('Show my word')).toBeUndefined();
      // The focus goes to the field to change, which says it is the one.
      const field = labelled<HTMLInputElement>(message.startsWith('Choose') ? 'Players (3 to 12)' : 'Imposters');
      expect(document.activeElement).toBe(field);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(field.getAttribute('aria-describedby')).toBe(alert!.id);
    }
    typeIn('Players (3 to 12)', '12');
    typeIn('Imposters', '5');
    press('Start game');
    expect(main().querySelector('h1')!.textContent).toBe('Pass to Player 1');
  });

  it('AC-34: one name box per player, "Player <n>" by default, at most 20 characters', () => {
    start();
    visit('#/starter/animals/imposter');
    expect(main().querySelectorAll('.player-names input').length).toBe(4);
    typeIn('Players (3 to 12)', '7');
    expect(main().querySelectorAll('.player-names input').length).toBe(7);
    typeIn('Players (3 to 12)', '70');
    expect(main().querySelectorAll('.player-names input').length).toBe(7);
    typeIn('Players (3 to 12)', '3');
    typeIn('Player 1 name', 'Ann');
    typeIn('Player 3 name', 'C'.repeat(30));
    expect(labelled<HTMLInputElement>('Player 3 name').value).toBe('C'.repeat(20));
    expect(labelled<HTMLInputElement>('Player 2 name').placeholder).toBe('Player 2');
    press('Start game');
    const names: string[] = [];
    for (let i = 0; i < 3; i++) {
      names.push(main().querySelector('h1')!.textContent!);
      run(600);
      press('Show my word');
      press('Hide and pass on');
    }
    expect(names).toEqual(['Pass to Ann', 'Pass to Player 2', `Pass to ${'C'.repeat(20)}`]);
    // Names are kept in the page only.
    expect(JSON.stringify({ ...localStorage })).not.toContain('Ann');
  });

  it('AC-36: each screen shows only "Pass to <name>" and "Show my word" without the word; then the word or "You are the imposter"', () => {
    start();
    visit('#/starter/animals/imposter');
    press('Start game');
    const { before, after, secrets, word } = passRound(4);
    const animals = STARTERS[0].cards.map((c) => c.t);
    const imposterScreens = after.filter((t) => t.includes('You are the imposter'));
    expect(imposterScreens.length).toBe(1);
    const wordScreens = after.filter((t) => !t.includes('You are the imposter'));
    expect(wordScreens.length).toBe(3);
    expect(animals).toContain(word);
    expect(secrets.filter((w) => w === word).length).toBe(3);
    for (const t of wordScreens) expect(t).toContain(word);
    const re = new RegExp(`\\b${word}\\b`, 'i');
    for (const t of before) expect(t).not.toMatch(re);
    for (const t of imposterScreens) expect(t).not.toMatch(re);
    expect(before[1]).toBe('Pass to Player 2Show my word');
    // The live region never held the word.
    for (const s of said) expect(s).not.toMatch(re);
  });

  it('AC-36: the pass screen holds only its heading and its button, and the word is not in any attribute either', () => {
    start();
    visit('#/starter/animals/imposter');
    press('Start game');
    run(600);
    press('Show my word');
    const word = main().querySelector('.secret-word')!.textContent!;
    press('Hide and pass on');
    const body = main().querySelector('.imposter-body')!;
    expect([...body.querySelectorAll('*')].map((e) => e.tagName)).toEqual(['H1', 'DIV', 'BUTTON']);
    expect(main().innerHTML).not.toContain(word);
    expect(document.activeElement?.textContent).toBe('Show my word');
    expect(document.activeElement?.getAttribute('aria-describedby')).toBe(body.querySelector('h1')!.id);
  });

  it('a double tap on "Hide and pass on" does not show the next player’s word (500 ms guard), and the next tap does', () => {
    start();
    visit('#/starter/animals/imposter');
    press('Start game');
    run(600);
    press('Show my word');
    press('Hide and pass on');
    press('Show my word');
    expect(main().querySelector('.secret')).toBeNull();
    run(450);
    press('Show my word');
    expect(main().querySelector('.secret')).toBeNull();
    run(50);
    press('Show my word');
    expect(main().querySelector('.secret')).not.toBeNull();
  });

  it('AC-37: the imposter sees nothing, the deck title (default) or the card’s clue, falling back to the title', () => {
    const imposterText = (clue: string | null, deck: PlayDeck) => {
      start({ draft: () => deck });
      visit('#/draft/imposter');
      if (clue) choose('The imposter sees', clue);
      typeIn('Players (3 to 12)', '3');
      press('Start game');
      let found = '';
      for (let i = 0; i < 3; i++) {
        run(600);
        press('Show my word');
        if (text().includes('You are the imposter')) found = main().querySelector('.secret')!.textContent!;
        press('Hide and pass on');
      }
      app!.dispose();
      return found;
    };
    const allHints: PlayDeck = { title: 'Fish', topic: '', cards: DRAFT.cards.map((c) => ({ t: c.t, h: `About ${c.t}` })) };
    const noHints: PlayDeck = { title: 'Fish', topic: '', cards: DRAFT.cards.map((c) => ({ t: c.t })) };
    expect(imposterText(null, allHints)).toBe('You are the imposterThe deck: Fish');
    expect(imposterText('none', allHints)).toBe('You are the imposter');
    expect(imposterText('hint', allHints)).toMatch(/^You are the imposterClue: About (Shark|Cod|Eel|Ray|Tuna|Trout)$/);
    expect(imposterText('hint', noHints)).toBe('You are the imposterThe deck: Fish');
  });

  it('AC-37: a random player starts; the 5-minute timer counts on the clock and ends with a sound and "Time to vote"', () => {
    start();
    visit('#/starter/animals/imposter');
    press('Start game');
    passRound(4);
    expect(main().querySelector('h1')!.textContent).toBe('Talk about the word');
    expect(main().querySelector('.starts')!.textContent).toMatch(/^Player [1-4] starts\.$/);
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 5:00');
    expect(document.activeElement?.textContent).toBe('Reveal');
    run(65_000);
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 3:55');
    // A late tick shows the same time: the clock is read.
    clock += 5000;
    run(50);
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 3:50');
    expect(main().querySelector<HTMLElement>('.vote')!.hidden).toBe(true);
    expect(FakeAudio.played).not.toContainEqual(BUZZER);
    run(230_000);
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 0:00');
    expect(main().querySelector<HTMLElement>('.vote')!.hidden).toBe(false);
    expect(said.filter((s) => s === 'Time to vote')).toEqual(['Time to vote']);
    expect(FakeAudio.played.filter((p) => p.type === BUZZER.type)).toEqual([BUZZER]);
  });

  it('AC-37: with sound off "Time to vote" shows and nothing plays; the timer can be off; any length 1 to 15', () => {
    start();
    visit('#/starter/animals/imposter');
    expect([...labelled<HTMLSelectElement>('Discussion timer').options].map((o) => o.textContent)).toEqual(['Off', '1 minute', ...Array.from({ length: 14 }, (_, i) => `${i + 2} minutes`)]);
    labelled<HTMLInputElement>('Sound').click();
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!).sound).toBe(false);
    choose('Discussion timer', '1');
    press('Start game');
    passRound(4);
    run(60_000);
    expect(main().querySelector<HTMLElement>('.vote')!.hidden).toBe(false);
    expect(FakeAudio.played).toEqual([]);
    app!.dispose();
    start();
    visit('#/starter/animals/imposter');
    choose('Discussion timer', '0');
    press('Start game');
    passRound(4);
    expect(main().querySelector('.talk-time')!.textContent).toBe('No timer: talk, then vote.');
    expect(intervals.size).toBe(0);
  });

  it('AC-37, AC-4: the talk timer pauses while the page is hidden and goes on at "Resume"', () => {
    start();
    visit('#/starter/animals/imposter');
    choose('Discussion timer', '2');
    press('Start game');
    passRound(4);
    run(10_000);
    setHidden(true);
    run(30_000);
    setHidden(false);
    expect(text()).toContain('Paused');
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 1:50');
    press('Resume');
    run(10_000);
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 1:40');
    expect(document.activeElement?.textContent).toBe('Reveal');
  });

  it('AC-37, AC-38: "Reveal" asks first, then shows the word and the imposters by name, said once; "Play again" deals a new word to the same players', () => {
    start();
    visit('#/starter/animals/imposter');
    typeIn('Players (3 to 12)', '5');
    typeIn('Imposters', '2');
    typeIn('Player 1 name', 'Ann');
    press('Start game');
    const { after, word } = passRound(5);
    const imposters = after.map((t, i) => (t.includes('You are the imposter') ? (i === 0 ? 'Ann' : `Player ${i + 1}`) : null)).filter((x) => x);
    expect(imposters.length).toBe(2);
    press('Reveal');
    expect(text()).toContain('Show who the imposters were?');
    expect(document.activeElement?.textContent).toBe('Yes, show them');
    expect(text()).not.toContain(`The word was`);
    press('Not yet');
    expect(document.activeElement?.textContent).toBe('Reveal');
    const before = said.length;
    press('Reveal');
    press('Yes, show them');
    expect(main().querySelector('h1')!.textContent).toBe(`The word was ${word}`);
    expect(main().querySelector('.reveal-imposters')!.textContent).toBe(`The imposters were ${imposters.join(' and ')}`);
    expect(said.slice(before)).toEqual([`The word was ${word}. The imposters were ${imposters.join(' and ')}.`]);
    expect(document.activeElement?.textContent).toBe('Play again');
    run(20_000);
    expect(said.slice(before).length).toBe(1);
    press('Play again');
    expect(main().querySelector('h1')!.textContent).toBe('Pass to Ann');
    const second = passRound(5);
    expect(second.word).not.toBe(word);
    expect(second.secrets.filter((w) => w === 'You are the imposter').length).toBe(2);
  });

  it('AC-38: a word on show hides itself after 15 seconds of no action and says so; an action gives it 15 more', () => {
    start();
    visit('#/starter/animals/imposter');
    press('Start game');
    run(600);
    press('Show my word');
    run(10_000);
    main().querySelector('.secret')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    run(14_900);
    expect(main().querySelector('.secret')).not.toBeNull();
    run(100);
    expect(main().querySelector('.secret')).toBeNull();
    expect(text()).toContain('Your word was hidden after 15 seconds with no action.');
    expect(said).toContain('Your word was hidden after 15 seconds with no action.');
    expect(document.activeElement?.textContent).toBe('Show my word');
    // Show it again, or pass on.
    run(600);
    press('Show my word');
    expect(main().querySelector('.secret')).not.toBeNull();
    press('Hide and pass on');
    expect(main().querySelector('h1')!.textContent).toBe('Pass to Player 2');
    // From the hidden screen, "Pass on" moves on without the word.
    run(600);
    press('Show my word');
    run(15_000);
    press('Pass on');
    expect(main().querySelector('h1')!.textContent).toBe('Pass to Player 3');
  });

  it('a word on show is hidden when the screen goes off', () => {
    start();
    visit('#/starter/animals/imposter');
    press('Start game');
    run(600);
    press('Show my word');
    setHidden(true);
    expect(main().querySelector('.secret')).toBeNull();
    expect(text()).toContain('Your word was hidden while the screen was off.');
  });

  it('AC-38: the focus is on the main button of every screen, and a held Enter acts once', () => {
    start();
    visit('#/starter/animals/imposter');
    expect(document.activeElement?.textContent).toBe('Start game');
    press('Start game');
    expect(document.activeElement?.textContent).toBe('Show my word');
    run(600);
    press('Show my word');
    expect(document.activeElement?.textContent).toBe('Hide and pass on');
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    // The nearest case: a first press is left to the button.
    const first = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);
  });

  it('"New game" returns to the setup with the names kept; leaving stops every timer', () => {
    start();
    visit('#/starter/animals/imposter');
    typeIn('Player 2 name', 'Bo');
    press('Start game');
    passRound(4);
    press('Reveal');
    press('Yes, show them');
    press('New game');
    expect(labelled<HTMLInputElement>('Player 2 name').value).toBe('Bo');
    press('Start game');
    run(600);
    press('Show my word');
    visit('#/');
    expect(timeouts.size + intervals.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('the classroom screen', () => {
  const stageWord = () => main().querySelector('.stage-word')!.textContent!;
  const counts = () => main().querySelector('.stage-score')!.textContent!;
  const begin = (over: Partial<AppDeps> = {}) => {
    start(over);
    visit('#/draft/screen');
    press('Start round');
  };

  it('AC-40: each key does what its button does', () => {
    begin();
    expect(document.documentElement.classList.contains(STAGE_CLASS)).toBe(true);
    const seen = [stageWord()];
    for (const k of ['ArrowRight', 'PageDown', ' ']) {
      key(k, {}, document.body);
      seen.push(stageWord());
    }
    expect(counts()).toBe('Correct: 3Passed: 0');
    expect(new Set(seen).size).toBe(4);
    key('ArrowDown', {}, document.body);
    key('p', {}, document.body);
    expect(counts()).toBe('Correct: 3Passed: 2');
    key('ArrowLeft', {}, document.body);
    key('P', {}, document.body);
    expect(counts()).toBe('Correct: 3Passed: 2');
    // Back twice brings two words back.
    key('ArrowLeft', {}, document.body);
    expect(counts()).toBe('Correct: 3Passed: 1');
    key('PageUp', {}, document.body);
    expect(counts()).toBe('Correct: 3Passed: 0');
    expect(stageWord()).not.toBe('');
    key('b', {}, document.body);
    expect(main().querySelector<HTMLElement>('.stage-word')!.hidden).toBe(true);
    expect(main().querySelector<HTMLElement>('.stage-hidden')!.hidden).toBe(false);
    key('.', {}, document.body);
    expect(main().querySelector<HTMLElement>('.stage-word')!.hidden).toBe(false);
    key('B', {}, document.body);
    key('B', {}, document.body);
    expect(main().querySelector<HTMLElement>('.stage-word')!.hidden).toBe(false);
    run(5000);
    expect(main().querySelector('.timer-num')!.textContent).toBe('55');
    key('t', {}, document.body);
    run(5000);
    expect(main().querySelector('.timer-num')!.textContent).toBe('55');
    expect(main().querySelector<HTMLElement>('.stage-paused')!.hidden).toBe(false);
    key('T', {}, document.body);
    run(1000);
    expect(main().querySelector('.timer-num')!.textContent).toBe('54');
    key('?', { shiftKey: true }, document.body);
    expect(main().querySelector<HTMLElement>('.key-list')!.hidden).toBe(false);
    expect(document.activeElement?.textContent).toBe('Close');
    key('Escape');
    expect(main().querySelector<HTMLElement>('.key-list')!.hidden).toBe(true);
    key('?', { shiftKey: true }, document.body);
    key('?', { shiftKey: true }, document.body);
    expect(main().querySelector<HTMLElement>('.key-list')!.hidden).toBe(true);
    expect(Object.keys(KEYS).sort()).toEqual([' ', '.', '?', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'B', 'F', 'P', 'PageDown', 'PageUp', 'T', 'b', 'f', 'p', 't'].sort());
  });

  it('AC-40: every key is also a visible button with its key written on it', () => {
    const toggle = vi.fn();
    begin({ fullscreen: () => ({ toggle }) });
    const labels = buttons().map((b) => [b.querySelector('.stage-label')?.textContent ?? b.textContent, b.querySelector('kbd')?.textContent ?? null]);
    expect(labels).toEqual([
      ['Correct', '→  PgDn  Space'],
      ['Pass', '↓  P'],
      ['Back', '←  PgUp'],
      ['Hide word', 'B  .'],
      ['Show clue', null],
      ['Pause timer', 'T'],
      ['Full screen', 'F'],
      ['Keys', '?'],
      ['Close', null],
    ]);
    for (const b of buttons()) if (b.querySelector('kbd')) expect(b.querySelector('kbd')!.getAttribute('aria-hidden')).toBe('true');
    expect(buttonNamed('Correct')!.getAttribute('aria-keyshortcuts')).toBe('ArrowRight PageDown Space');
    press('Correct');
    press('Pass');
    expect(counts()).toBe('Correct: 1Passed: 1');
    press('Back');
    expect(counts()).toBe('Correct: 1Passed: 0');
    press('Full screen');
    key('f', {}, document.body);
    expect(toggle).toHaveBeenCalledTimes(2);
    press('Pause timer');
    expect(buttonNamed('Start timer')).toBeTruthy();
    expect(main().querySelector('a.stage-exit')!.getAttribute('href')).toBe('#/draft');
  });

  it('AC-40: keys do nothing while a text field has the focus, nor with Ctrl, Alt or Meta held', () => {
    begin();
    const field = document.createElement('input');
    main().append(field);
    field.focus();
    key('ArrowRight', {}, field);
    key('p', {}, field);
    const area = document.createElement('textarea');
    main().append(area);
    key(' ', {}, area);
    key('ArrowRight', { ctrlKey: true }, document.body);
    key('p', { metaKey: true }, document.body);
    key('t', { altKey: true }, document.body);
    expect(counts()).toBe('Correct: 0Passed: 0');
    key('ArrowRight', {}, document.body);
    expect(counts()).toBe('Correct: 1Passed: 0');
  });

  it('S3-4: a held key repeats its keydown; it acts once', () => {
    begin();
    key('ArrowRight', {}, document.body);
    for (let i = 0; i < 5; i++) {
      const e = new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    }
    for (let i = 0; i < 5; i++) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', repeat: true, bubbles: true, cancelable: true }));
    expect(counts()).toBe('Correct: 1Passed: 0');
  });

  it('Space on a focused button means "Correct", and does not also press the button', () => {
    begin();
    const hide = buttonNamed('Hide word')!;
    hide.focus();
    const { down, up } = key(' ', {}, hide);
    expect(down.defaultPrevented).toBe(true);
    expect(up.defaultPrevented).toBe(true);
    expect(counts()).toBe('Correct: 1Passed: 0');
    // The nearest case: another key on that button leaves the next keyup alone.
    const other = key('ArrowDown', {}, hide);
    expect(other.up.defaultPrevented).toBe(false);
  });

  it('AC-41: "Show clue" shows the card’s hint under the word when it has one', () => {
    begin();
    const hint = () => main().querySelector<HTMLElement>('.stage-hint')!;
    expect(hint().hidden).toBe(true);
    press('Show clue');
    expect(buttonNamed('Hide clue')).toBeTruthy();
    const seen = new Map<string, string>();
    for (let i = 0; i < 5; i++) {
      seen.set(stageWord(), hint().hidden ? '' : hint().textContent!);
      press('Pass');
    }
    // A card with no clue says so (Manager's observation 2 on M3).
    for (const [w, h] of seen) expect(h, w).toBe(DRAFT.cards.find((c) => c.t === w)!.h ?? 'No clue for this card');
    expect(seen.size).toBe(5);
    press('Hide clue');
    expect(hint().hidden).toBe(true);
  });

  it('AC-41: "Next word every N seconds" moves on by itself and counts the word as passed; not while the timer is paused or the word hidden', () => {
    start();
    visit('#/draft/screen');
    expect([...labelled<HTMLSelectElement>('Next word every').options].map((o) => o.textContent)).toEqual(['Off', '5 seconds', '10 seconds', '15 seconds', '30 seconds']);
    choose('Next word every', '10');
    press('Start round');
    const first = stageWord();
    run(9900);
    expect(stageWord()).toBe(first);
    run(100);
    expect(stageWord()).not.toBe(first);
    expect(counts()).toBe('Correct: 0Passed: 1');
    // An answer starts the count again.
    run(5000);
    press('Correct');
    run(9900);
    expect(counts()).toBe('Correct: 1Passed: 1');
    run(100);
    expect(counts()).toBe('Correct: 1Passed: 2');
    key('t', {}, document.body);
    run(20_000);
    expect(counts()).toBe('Correct: 1Passed: 2');
    key('t', {}, document.body);
    key('b', {}, document.body);
    run(20_000);
    expect(counts()).toBe('Correct: 1Passed: 2');
    key('b', {}, document.body);
    run(10_000);
    expect(counts()).toBe('Correct: 1Passed: 3');
  });

  it('AC-39: a short word tries sizes down to 96 px and no lower; a long one down to 24 px', () => {
    const short = wordSteps(140.8, true);
    expect(short[0]).toBe(140);
    expect(short.at(-1)).toBe(96);
    expect(short.every((v, i) => i === 0 || v < short[i - 1])).toBe(true);
    expect(short.every((v) => v >= 96)).toBe(true);
    const long = wordSteps(70, false);
    expect(long[0]).toBe(70);
    expect(long.at(-1)).toBe(24);
    // Where the CSS size is already under 96 (a small window), the floor is 24 px for any word.
    expect(wordSteps(60, true).at(-1)).toBe(24);
    // R3.1-6: at or under the floor the CSS size is the one step, so the break step still runs.
    expect(wordSteps(20.6, false)).toEqual([20.6]);
    expect(wordSteps(24, false)).toEqual([24]);
    expect(wordSteps(Number.NaN, false)).toEqual([]);
    expect(wordSteps(0, false)).toEqual([]);
  });

  it('AC-41: with the setting off nothing moves by itself', () => {
    begin();
    const first = stageWord();
    run(59_000);
    expect(stageWord()).toBe(first);
  });

  it('AC-41: teams take turns; the active team is named and scores its Correct words; the timer bar and big number count down; the end shows the scoreboard', () => {
    start();
    visit('#/draft/screen');
    choose('Round time', '30');
    choose('Teams', '2');
    typeIn('Team 1 name', 'Red');
    press('Start game');
    expect(main().querySelector('.up-next')!.textContent).toBe('Red is up next');
    // Rounds each: 3 by default; play 1 to keep it short. The names stay in the page.
    press('New game');
    choose('Game ends', 'rounds:1');
    typeIn('Team 1 name', '');
    press('Start game');
    press('Start round');
    expect(main().querySelector('.stage-team')!.textContent).toBe('Team 1 is playing');
    press('Correct');
    press('Correct');
    expect(main().querySelector('.stage-teams li.active')!.textContent).toBe('Team 1 2');
    expect(main().querySelector('.stage-teams li.active')!.getAttribute('aria-current')).toBe('true');
    run(15_000);
    expect(main().querySelector('.timer-num')!.textContent).toBe('15');
    expect(main().querySelector<HTMLElement>('.timer-fill')!.style.width).toBe('50%');
    run(15_000);
    expect(document.documentElement.classList.contains(STAGE_CLASS)).toBe(false);
    expect(main().querySelector('.up-next')!.textContent).toBe('Team 2 is up next');
    expect(main().querySelector('.scoreboard tbody')!.textContent).toBe('Team 112Team 200');
    press('Start round');
    expect(main().querySelector('.stage-team')!.textContent).toBe('Team 2 is playing');
    press('Correct');
    press('Pass');
    run(30_000);
    expect(main().querySelector('.winner')!.textContent).toBe('Team 1 wins');
    expect(main().querySelector('.scoreboard tbody')!.textContent).toBe('Team 112Team 211');
    press('Play again with the same teams');
    expect(main().querySelector('.up-next')!.textContent).toBe('Team 1 is up next');
  });

  it('a tie offers one more round; the deck running out ends a round; the results without teams', () => {
    start({ draft: () => ({ ...DRAFT, cards: DRAFT.cards.slice(0, 5) }) });
    visit('#/draft/screen');
    press('Start round');
    for (let i = 0; i < 5; i++) press('Correct');
    expect(text()).toContain('You went through the whole deck');
    expect(text()).toContain('Correct: 5');
    expect(said.at(-1)).toBe('You went through the whole deck. 5 correct, 0 passed');
    press('Play again');
    run(60_000);
    expect(text()).toContain('Time is up');
    press('New game');
    choose('Teams', '2');
    choose('Game ends', 'rounds:1');
    press('Start game');
    press('Start round');
    run(60_000);
    press('Start round');
    run(60_000);
    expect(main().querySelector('.winner')!.textContent).toBe('A tie between Team 1 and Team 2');
    press('Play one more round');
    expect(main().querySelector('.up-next')!.textContent).toBe('Team 1 is up next');
  });

  it('AC-41: the full screen button is drawn only where the Fullscreen API is', () => {
    begin({ fullscreen: () => null });
    expect(buttonNamed('Full screen')).toBeUndefined();
    key('f', {}, document.body);
    expect(text()).not.toContain('Full screen');
    // The browser's API, faked.
    const req = vi.fn(() => Promise.resolve());
    const exit = vi.fn(() => Promise.resolve());
    const doc = { fullscreenEnabled: true, fullscreenElement: null as Element | null, exitFullscreen: exit, documentElement: { requestFullscreen: req } } as unknown as Document;
    const fs = browserFullscreen(doc)!;
    fs.toggle();
    expect(req).toHaveBeenCalledTimes(1);
    (doc as unknown as { fullscreenElement: Element }).fullscreenElement = document.body;
    fs.toggle();
    expect(exit).toHaveBeenCalledTimes(1);
    expect(browserFullscreen({ fullscreenEnabled: false, documentElement: { requestFullscreen: req } } as unknown as Document)).toBeNull();
    expect(browserFullscreen({ fullscreenEnabled: true, documentElement: {} } as unknown as Document)).toBeNull();
    const throwing = { fullscreenEnabled: true, fullscreenElement: null, documentElement: { requestFullscreen: () => { throw new Error('no'); } } } as unknown as Document;
    expect(() => browserFullscreen(throwing)!.toggle()).not.toThrow();
  });

  it('says the marks and the end in the live region, ticks the last seconds, and pauses when the page is hidden', () => {
    begin();
    run(31_000);
    expect(said).toContain('30 seconds left');
    setHidden(true);
    run(10_000);
    setHidden(false);
    expect(main().querySelector('.timer-num')!.textContent).toBe('29');
    expect(said.at(-1)).toBe('Paused');
    key('t', {}, document.body);
    run(29_000);
    expect(said).toContain('10 seconds left');
    expect(FakeAudio.played.filter((p) => p.type === 'square').length).toBe(5);
    expect(said.at(-1)).toBe('Time is up. 0 correct, 0 passed');
  });

  it('the setup keeps the round time in the settings, and leaving removes the stage and its listeners', () => {
    start();
    visit('#/draft/screen');
    expect(main().querySelector('a.button')!.getAttribute('href')).toBe('#/draft');
    choose('Round time', '90');
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!).time).toBe(90);
    labelled<HTMLInputElement>('Sound').click();
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!).sound).toBe(false);
    press('Start round');
    expect(main().querySelector('.timer-num')!.textContent).toBe('90');
    press('Correct');
    expect(FakeAudio.played).toEqual([]);
    visit('#/');
    expect(document.documentElement.classList.contains(STAGE_CLASS)).toBe(false);
    expect(intervals.size).toBe(0);
    const before = text();
    key('ArrowRight', {}, document.body);
    expect(text()).toBe(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('the print view', () => {
  const sheet = () => main().querySelector<HTMLElement>('.sheet')!;

  it('AC-42: twelve cards a page; the paper follows the region, and "Paper" changes it', () => {
    start({ locale: () => 'en-US' });
    visit('#/starter/animals/print');
    expect(sheet().dataset.paper).toBe('letter');
    expect(labelled<HTMLSelectElement>('Paper').value).toBe('letter');
    const pages = [...sheet().querySelectorAll('.sheet-page')];
    expect(pages.map((p) => p.querySelectorAll('.print-card').length)).toEqual([12, 12, 12, 5]);
    choose('Paper', 'a4');
    expect(sheet().dataset.paper).toBe('a4');
    app!.dispose();
    start({ locale: () => 'en-GB' });
    visit('#/starter/animals/print');
    expect(sheet().dataset.paper).toBe('a4');
    expect(document.documentElement.classList.contains(PRINT_ROUTE_CLASS)).toBe(true);
  });

  it('AC-43: cut lines (on by default), clues in smaller type, and the word list in a numbered list', () => {
    start();
    visit('#/draft/print');
    expect(sheet().dataset.cuts).toBe('on');
    labelled<HTMLInputElement>('Cut lines').click();
    expect(sheet().dataset.cuts).toBe('off');
    expect(sheet().querySelectorAll('.print-clue').length).toBe(0);
    labelled<HTMLInputElement>('Show clues').click();
    expect([...sheet().querySelectorAll('.print-card .print-clue')].map((c) => c.textContent)).toEqual(['Big teeth', 'Long and slippery', 'Flat', 'In a can']);
    choose('Format', 'list');
    expect(sheet().querySelector('.sheet-page')).toBeNull();
    const items = [...sheet().querySelectorAll('ol.print-list li')];
    expect(items.map((li) => li.textContent)).toEqual(['Shark (Big teeth)', 'Cod', 'Eel (Long and slippery)', 'Ray (Flat)', 'Tuna (In a can)', 'Trout']);
    expect(sheet().querySelector('.print-list-title')!.textContent).toBe('Fish');
    for (const w of sheet().querySelectorAll('li')) expect(w.getAttribute('dir')).toBe('auto');
  });

  it('AC-44: every word element carries dir="auto"; the words are fitted once the view is in the page', () => {
    const over = vi.fn((e: HTMLElement) => parseFloat(e.style.fontSize) > (e.textContent === 'Shark' ? 20 : 30));
    start({ overflows: over });
    visit('#/draft/print');
    const words = [...sheet().querySelectorAll<HTMLElement>('.print-word')];
    expect(words.length).toBe(6);
    for (const w of words) expect(w.getAttribute('dir')).toBe('auto');
    expect(words.map((w) => w.style.fontSize)).toEqual(['20pt', '28pt', '28pt', '28pt', '28pt', '28pt']);
    // Clues take room: the words are fitted again on every change.
    over.mockClear();
    labelled<HTMLInputElement>('Show clues').click();
    expect(over).toHaveBeenCalled();
  });

  it('AC-45: "Print" calls window.print once and sends print_opened with its format and nothing else; "Back to the deck" returns', () => {
    const print = vi.fn();
    const track = vi.fn();
    start({ print, track });
    visit('#/starter/animals/print');
    expect(document.activeElement?.textContent).toBe('Print');
    press('Print');
    expect(print).toHaveBeenCalledTimes(1);
    expect(track.mock.calls).toEqual([['print_opened', { format: 'cards' }]]);
    choose('Format', 'list');
    press('Print');
    expect(track.mock.calls[1]).toEqual(['print_opened', { format: 'list' }]);
    expect(print).toHaveBeenCalledTimes(2);
    const back = [...main().querySelectorAll('a')].find((a) => a.textContent === 'Back to the deck')!;
    expect(back.getAttribute('href')).toBe('#/starter/animals');
    visit('#/starter/animals');
    expect(document.documentElement.classList.contains(PRINT_ROUTE_CLASS)).toBe(false);
    expect(main().querySelector('h1')!.textContent).toBe('Animals');
  });

  it('AC-45 by default: the event goes to window.hintwise.track and the print to window.print', () => {
    const track = vi.fn();
    (window as unknown as { hintwise: unknown }).hintwise = { track };
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    start({ print: undefined, track: undefined, locale: undefined });
    visit('#/starter/animals/print');
    press('Print');
    expect(track).toHaveBeenCalledWith('print_opened', { format: 'cards' });
    expect(print).toHaveBeenCalledTimes(1);
    delete (window as unknown as { hintwise?: unknown }).hintwise;
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('milestone 3 round 1 fixes', () => {
  /** A fake wake lock: every request and release, in order. */
  function fakeNav() {
    const log: string[] = [];
    const sentinels: { released: boolean }[] = [];
    const nav = {
      wakeLock: {
        request: vi.fn(async () => {
          log.push('request');
          const s = {
            released: false,
            release: vi.fn(async () => {
              s.released = true;
              log.push('release');
            }),
          };
          sentinels.push(s);
          return s;
        }),
      },
    };
    return { nav, log, sentinels };
  }
  const toTalk = (players = 4, startFirst = true) => {
    if (startFirst) press('Start game');
    for (let i = 0; i < players; i++) {
      run(600);
      press('Show my word');
      press('Hide and pass on');
    }
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const pausedRow = () => main().querySelector<HTMLElement>('.paused-row')!;

  it('R3.1-1: the stylesheet hides every element with the hidden attribute, whatever its display rule', () => {
    const css = fs.readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/(^|\})\s*\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  });

  it('R3.1-1, R3.1-5: "Resume" is in a row of its own, hidden until a pause, and also there while the reveal question is on show', () => {
    start();
    visit('#/starter/animals/imposter');
    choose('Discussion timer', '2');
    toTalk();
    expect(pausedRow().hidden).toBe(true);
    expect(main().querySelector('.actions')!.textContent).toBe('Reveal');
    setHidden(true);
    setHidden(false);
    expect(pausedRow().hidden).toBe(false);
    press('Resume');
    expect(pausedRow().hidden).toBe(true);
    expect(document.activeElement?.textContent).toBe('Reveal');
    // The question on show, then a pause: "Resume" is there, and goes back to the question.
    press('Reveal');
    run(5000);
    setHidden(true);
    run(5000);
    setHidden(false);
    expect(pausedRow().hidden).toBe(false);
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 1:55');
    // A real click puts the focus on "Resume" first; it then goes back to the question's first button.
    buttonNamed('Resume')!.focus();
    press('Resume');
    expect(document.activeElement?.textContent).toBe('Yes, show them');
    run(5000);
    expect(main().querySelector('.talk-time')!.textContent).toBe('Time left: 1:50');
    // The nearest case: "Not yet" brings "Reveal" back alone.
    press('Not yet');
    expect(main().querySelector('.actions')!.textContent).toBe('Reveal');
  });

  it('R3.1-2: the talk keeps the screen on while its timer runs, and lets go at a pause, the end, the reveal and on leaving', async () => {
    const { nav, log } = fakeNav();
    start({ nav });
    visit('#/starter/animals/imposter');
    choose('Discussion timer', '1');
    toTalk();
    await flush();
    expect(log).toEqual(['request']);
    setHidden(true);
    await flush();
    expect(log).toEqual(['request', 'release']);
    setHidden(false);
    await flush();
    // Paused: nothing asked until "Resume".
    expect(log).toEqual(['request', 'release']);
    press('Resume');
    await flush();
    expect(log).toEqual(['request', 'release', 'request']);
    run(60_000);
    await flush();
    expect(log).toEqual(['request', 'release', 'request', 'release']);
    expect(main().querySelector<HTMLElement>('.vote')!.hidden).toBe(false);
    // The reveal lets go of a lock still held; leaving does too.
    press('Reveal');
    press('Yes, show them');
    press('Play again');
    toTalk(4, false);
    await flush();
    expect(log.at(-1)).toBe('request');
    press('Reveal');
    press('Yes, show them');
    await flush();
    expect(log.at(-1)).toBe('release');
    press('Play again');
    toTalk(4, false);
    await flush();
    visit('#/');
    await flush();
    expect(log.at(-1)).toBe('release');
  });

  it('R3.2-3: hidden and shown during the talk, the lock waits for "Resume"; with the timer off none is asked', async () => {
    const { nav, log } = fakeNav();
    start({ nav });
    visit('#/starter/animals/imposter');
    toTalk();
    await flush();
    expect(log).toEqual(['request']);
    // Shown while the lock is held and the talk runs: nothing more is asked.
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(log).toEqual(['request']);
    // Hidden: the talk pauses and lets go. Shown again: still paused, nothing is asked until "Resume".
    setHidden(true);
    await flush();
    expect(log).toEqual(['request', 'release']);
    setHidden(false);
    await flush();
    expect(log).toEqual(['request', 'release']);
    press('Resume');
    await flush();
    expect(log).toEqual(['request', 'release', 'request']);
    app!.dispose();
    const second = fakeNav();
    start({ nav: second.nav });
    visit('#/starter/animals/imposter');
    choose('Discussion timer', '0');
    toTalk();
    await flush();
    setHidden(true);
    setHidden(false);
    await flush();
    expect(second.log).toEqual([]);
  });

  it('Manager’s observation 1: a new deal clears the last reveal from the live region', () => {
    start();
    visit('#/starter/animals/imposter');
    toTalk();
    press('Reveal');
    press('Yes, show them');
    expect(announcer()!.textContent).toMatch(/^The word was /);
    press('Play again');
    expect(announcer()!.textContent).toBe('');
  });

  it('Manager’s observation 2: the clue option says what an imposter sees on a card with no clue', () => {
    start();
    visit('#/starter/animals/imposter');
    expect([...labelled<HTMLSelectElement>('The imposter sees').options].map((o) => o.textContent)).toEqual(['Nothing', "The deck's title", "The card's clue"]);
    expect(main().querySelector('.field-note')!.textContent).toBe("On a card with no clue, the imposter sees the deck's title.");
  });

  it('R3.1-3: a held Enter on "Print" presses nothing; a first press prints', () => {
    const print = vi.fn();
    start({ print, track: vi.fn() });
    visit('#/starter/animals/print');
    const b = buttonNamed('Print')!;
    expect(document.activeElement).toBe(b);
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    b.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    const first = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    b.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);
  });

  it('R3.1-6: a fit with nothing to try still takes the last word’s "break" away', () => {
    const e = document.createElement('div');
    e.classList.add('break', 'long');
    expect(fitText([e], [], 'px').size).toBe(0);
    expect(e.className).toBe('long');
  });

  it('R3.1-7: F5 does not reload the page while a round is on the stage; before and after, it is the browser’s', () => {
    start();
    visit('#/draft/screen');
    expect(key('F5', {}, document.body).down.defaultPrevented).toBe(false);
    press('Start round');
    expect(key('F5', {}, document.body).down.defaultPrevented).toBe(true);
    // Another key outside AC-40's list is left alone, and Ctrl+F5 too.
    expect(key('F6', {}, document.body).down.defaultPrevented).toBe(false);
    expect(key('F5', { ctrlKey: true }, document.body).down.defaultPrevented).toBe(false);
    run(60_000);
    expect(key('F5', {}, document.body).down.defaultPrevented).toBe(false);
  });

  it('R3.1-8 (3): "Back" starts the auto-advance count again', () => {
    start();
    visit('#/draft/screen');
    choose('Next word every', '10');
    press('Start round');
    press('Correct');
    run(8000);
    press('Back');
    run(9900);
    expect(main().querySelector('.stage-score')!.textContent).toBe('Correct: 0Passed: 0');
    run(100);
    expect(main().querySelector('.stage-score')!.textContent).toBe('Correct: 0Passed: 1');
  });

  it('R3.1-8 (4): off the stage the keys are the browser’s: Space presses "Start round", Down arrow scrolls', () => {
    start();
    visit('#/draft/screen');
    const startButton = buttonNamed('Start round')!;
    startButton.focus();
    const space = key(' ', {}, startButton);
    expect(space.down.defaultPrevented).toBe(false);
    expect(space.up.defaultPrevented).toBe(false);
    expect(key('ArrowDown', {}, document.body).down.defaultPrevented).toBe(false);
    expect(key('PageDown', {}, document.body).down.defaultPrevented).toBe(false);
    press('Start round');
    expect(key('ArrowDown', {}, document.body).down.defaultPrevented).toBe(true);
    run(60_000);
    expect(key('ArrowDown', {}, document.body).down.defaultPrevented).toBe(false);
  });

  it('R3.1-8 (2), replaced in milestone 4 as D-74 said: main.ts gives the tab’s storage to the draft in every build', () => {
    const main = fs.readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/^\s*draftStorage: \(\) => window\.sessionStorage,$/m);
    expect(main).not.toMatch(/readDraft|draft: live/);
  });

  it('the classroom stage has one heading, for screen readers (Manager’s observation 3 on M3)', () => {
    start();
    visit('#/draft/screen');
    press('Start round');
    const h = main().querySelectorAll('h1');
    expect(h.length).toBe(1);
    expect(h[0].textContent).toBe('Fish: classroom screen');
    expect(h[0].classList.contains('visually-hidden')).toBe(true);
    expect(VIBRATE.correct).toBe(40);
  });
});
