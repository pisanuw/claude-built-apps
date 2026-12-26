// @vitest-environment jsdom
/**
 * Milestone 2 on the page under jsdom, with fakes for the clock, the timers, `DeviceOrientationEvent`, `AudioContext`,
 * `navigator.vibrate` and the wake lock: AC-23 (the permission flow), AC-25 (the listener only while tilt is on),
 * AC-26 and AC-27 (the setup's options in a round), AC-28 (sound), AC-29 (vibration and the wake lock), AC-30 (the live
 * region), AC-31 (the feedback's icon and words, reduced motion), AC-33 (teams on the page), S3-4 (held keys) and
 * TR-sad-5 (a failed sign-in's address). e2e/m2.spec.ts runs the browser-only parts.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../src/core/random';
import { SETTINGS_KEY } from '../src/core/settings';
import { STARTERS } from '../src/core/starters';
import { VIBRATE, type NavigatorLike } from '../src/lib/device';
import type { AudioContextCtor } from '../src/lib/sound';
import { TILT_WORDS, type OrientationCtor } from '../src/lib/tilt-source';
import { mountApp, screenAngleOf, type App, type AppDeps } from '../src/ui/app';

const HTML = fs.readFileSync('index.html', 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script type="module"'));

let app: App | null = null;
let clock = 0;
let nextHandle = 1;
const intervals = new Map<number, () => void>();
const timeouts = new Map<number, { at: number; fn: () => void }>();
/** True while a click handler of the test runs: the only time a gesture-only call may happen. */
let inGesture = false;
/** Every change of the live region, in order. */
let said: string[] = [];
let lastSaid: Node | null = null;

const announcer = () => document.querySelector<HTMLElement>('.announcer');
const listen = () => {
  const node = announcer()?.firstChild ?? null;
  if (node && node !== lastSaid) said.push(node.textContent ?? '');
  lastSaid = node;
};
/** Runs the page's ticks for `ms`, 100 ms at a time, moving the fake clock and firing due timeouts. */
const run = (ms: number) => {
  for (let t = 0; t < ms; t += 100) {
    clock += 100;
    for (const [h, x] of [...timeouts]) if (x.at <= clock) {
      timeouts.delete(h);
      x.fn();
    }
    for (const fn of [...intervals.values()]) fn();
    listen();
  }
};

/** A fake AudioContext: records what is made and when. */
class FakeAudio {
  static made: { inGesture: boolean }[] = [];
  static resumes: boolean[] = [];
  static played: { type: string; freq: number; to?: number; at: number }[] = [];
  static all: FakeAudio[] = [];
  state: 'suspended' | 'running' | 'interrupted' | 'closed' = 'suspended';
  currentTime = 0;
  destination = {};
  constructor() {
    FakeAudio.made.push({ inGesture });
    FakeAudio.all.push(this);
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  resume() {
    FakeAudio.resumes.push(inGesture);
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
      to: undefined as number | undefined,
      frequency: {
        setValueAtTime: (v: number) => void (o.f = v),
        linearRampToValueAtTime: (v: number) => void (o.to = v),
      },
      connect: () => undefined,
      start: () => FakeAudio.played.push({ type: o.type, freq: o.f, to: o.to, at: clock }),
      stop: () => undefined,
    };
    return o;
  }
  static reset() {
    FakeAudio.made = [];
    FakeAudio.all = [];
    FakeAudio.resumes = [];
    FakeAudio.played = [];
  }
}

function fakeNav() {
  const sentinels: { released: boolean; release: () => Promise<void> }[] = [];
  const nav = {
    vibrate: vi.fn(() => true),
    wakeLock: {
      request: vi.fn(async () => {
        const s = {
          released: false,
          release: vi.fn(async () => {
            s.released = true;
          }),
        };
        sentinels.push(s);
        return s;
      }),
    },
  };
  return { nav, sentinels };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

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
    setTimeout: (fn, ms) => {
      const h = nextHandle++;
      timeouts.set(h, { at: clock + ms, fn });
      return h;
    },
    clearTimeout: (h) => void timeouts.delete(h as number),
    audio: () => undefined,
    nav: {},
    orientation: () => undefined,
    screenAngle: () => 0,
    ...over,
  });
  listen();
  return app;
}

const main = () => document.querySelector('main')!;
const buttonNamed = (name: string) => [...main().querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
const press = (name: string) => {
  const b = buttonNamed(name);
  if (!b) throw new Error(`no button "${name}" in: ${main().textContent}`);
  inGesture = true;
  try {
    b.click();
  } finally {
    inGesture = false;
  }
  listen();
};
/** Changes the route at once: setting location.hash would also queue jsdom's own hashchange, which lands on a later await. */
const visit = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  listen();
};
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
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
const tick = (label: string, on: boolean) => {
  const c = labelled<HTMLInputElement>(label);
  c.checked = on;
  c.dispatchEvent(new Event('change'));
};
/** A deviceorientation reading, as the browser sends it. */
const orient = (beta: number | null, gamma: number | null) => {
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta, gamma, alpha: 0 }));
  listen();
};
const word = () => main().querySelector('.word')!.textContent!;
const ANIMALS = STARTERS[0].cards.map((c) => c.t);

beforeEach(() => {
  clock = 0;
  intervals.clear();
  timeouts.clear();
  said = [];
  lastSaid = null;
  FakeAudio.reset();
  localStorage.clear();
  history.replaceState(null, '', '/');
});
afterEach(() => {
  app?.dispose();
  app = null;
  setHidden(false);
  vi.restoreAllMocks();
});

/** Spies on the window's deviceorientation listeners: how many are live now, and how many were ever added. */
function orientationSpy() {
  const live = new Set<unknown>();
  let added = 0;
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: unknown, opts?: unknown) => {
    if (type === 'deviceorientation') {
      added++;
      live.add(fn);
    }
    add(type, fn as EventListener, opts as AddEventListenerOptions);
  });
  vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: unknown, opts?: unknown) => {
    if (type === 'deviceorientation') live.delete(fn);
    remove(type, fn as EventListener, opts as EventListenerOptions);
  });
  return { live: () => live.size, added: () => added };
}

describe('AC-23 tilt permission, as iOS Safari asks for it', () => {
  function withPermission(answer: () => Promise<string>) {
    const calls: boolean[] = [];
    const ctor: OrientationCtor = {
      requestPermission: () => {
        calls.push(inGesture);
        return answer();
      },
    };
    return { ctor, calls };
  }

  it('is not asked when the setup loads or the round starts; once, inside the click on "Turn on tilt"; granted turns tilt on', async () => {
    const { ctor, calls } = withPermission(async () => 'granted');
    const spy = orientationSpy();
    start({ orientation: () => ctor });
    visit('#/starter/animals/phone');
    press('Start round');
    run(4000);
    expect(calls).toEqual([]);
    expect(spy.added()).toBe(0);
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    expect(calls).toEqual([true]);
    await flush();
    listen();
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    expect(main().querySelector('.tilt-words')?.textContent).toBe('Tilt is on. Hold the phone to your forehead.');
    expect(said).toContain('Tilt is on. Hold the phone to your forehead.');
    expect(main().querySelector('.tilt-mode')?.textContent).toBe('Tilt and buttons');
    expect(spy.live()).toBe(1);
    orient(90, 0);
    run(3000);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    expect(calls).toHaveLength(1);
  });

  for (const [what, answer] of [
    ['denied', async () => 'denied'],
    ['rejects', async () => Promise.reject(new Error('NotAllowedError'))],
  ] as const) {
    it(`when it answers ${what}: "Tilt is off. Use the buttons." and the buttons work`, async () => {
      const { ctor, calls } = withPermission(answer);
      const spy = orientationSpy();
      start({ orientation: () => ctor });
      visit('#/starter/animals/phone');
      press('Turn on tilt');
      await flush();
      listen();
      expect(calls).toEqual([true]);
      expect(main().querySelector('.tilt-words')?.textContent).toBe('Tilt is off. Use the buttons.');
      expect(main().querySelector('.tilt-mode')?.textContent).toBe('Buttons only');
      expect(spy.added()).toBe(0);
      press('Start round');
      run(3000);
      const w = word();
      press('Correct');
      expect(word()).not.toBe(w);
      expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
    });
  }

  it('when it throws at once: the same sentence', () => {
    const ctor: OrientationCtor = {
      requestPermission: () => {
        throw new Error('not in a gesture');
      },
    };
    start({ orientation: () => ctor });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.refused);
  });

  it('where it is absent (Android, desktop) nothing is asked, and tilt goes on at the press', () => {
    const spy = orientationSpy();
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    expect(spy.added()).toBe(0);
    press('Turn on tilt');
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    expect(spy.live()).toBe(1);
  });

  it('with no deviceorientation reading within 2 seconds: "This device did not send tilt readings. Use the buttons." and tilt is off', () => {
    const spy = orientationSpy();
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    run(1900);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    // A reading with no angles (a desktop with no sensor sends one) is not a reading.
    orient(null, null);
    run(200);
    expect(main().querySelector('.tilt-words')?.textContent).toBe('This device did not send tilt readings. Use the buttons.');
    expect(said).toContain(TILT_WORDS.silent);
    expect(main().querySelector('.tilt-mode')?.textContent).toBe('Buttons only');
    expect(spy.live()).toBe(0);
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!).playBy).toBe('buttons');
  });

  it('tilt chosen last time: on iOS only the press may ask; elsewhere it goes on again at load', async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ v: 1, playBy: 'tilt' }));
    const { ctor, calls } = withPermission(async () => 'granted');
    start({ orientation: () => ctor });
    visit('#/starter/animals/phone');
    expect(calls).toEqual([]);
    expect(main().querySelector('.tilt-words')?.textContent).toBe('Tilt was on last time. Press "Turn on tilt" to use it again.');
    app!.dispose();
    const spy = orientationSpy();
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    expect(spy.live()).toBe(1);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
  });
});

describe('AC-25 the listener only while tilt is on', () => {
  it('Buttons only by default: no listener and no permission during a round', () => {
    const spy = orientationSpy();
    const ask = vi.fn(async () => 'granted');
    start({ orientation: () => ({ requestPermission: ask }) });
    visit('#/starter/animals/phone');
    expect(main().querySelector('.tilt-mode')?.textContent).toBe('Buttons only');
    press('Start round');
    run(3000);
    press('Correct');
    press('Pass');
    run(60_000);
    expect(spy.added()).toBe(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it('turned on in the setup, the listener is added once and lasts into the round; turned off during it, removed at once', () => {
    const spy = orientationSpy();
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    expect(spy.added()).toBe(1);
    orient(90, 0);
    press('Start round');
    run(3000);
    orient(90, 0);
    expect(spy.added()).toBe(1);
    expect(spy.live()).toBe(1);
    const off = buttonNamed('Turn off tilt')!;
    off.focus();
    press('Turn off tilt');
    expect(spy.live()).toBe(0);
    expect(buttonNamed('Turn off tilt')).toBeUndefined();
    // The focus goes to Correct, not to the page.
    expect(document.activeElement).toBe(buttonNamed('Correct'));
    // The buttons still answer.
    press('Correct');
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
    // Leaving the route removes it too.
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    expect(spy.live()).toBe(1);
    visit('#/');
    expect(spy.live()).toBe(0);
  });

  it('a tilt answers on the page: down is Correct, up is Pass, each once, with the feedback for 700 ms', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    orient(90, 0);
    press('Start round');
    run(3000);
    orient(90, 0);
    const first = word();
    orient(140, 0);
    orient(150, 0);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
    const card = main().querySelector('.word-card')!;
    expect(card.classList.contains('fb-full')).toBe(true);
    expect(card.querySelector('.feedback')?.textContent).toBe('Correct');
    expect(card.querySelector('.feedback svg')).not.toBeNull();
    // A button during the tilt's feedback answers nothing: the next word is not on show.
    press('Correct');
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
    run(600);
    expect(card.classList.contains('fb-full')).toBe(true);
    run(100);
    expect(card.classList.contains('fb-full')).toBe(false);
    expect(card.querySelector('.feedback')?.hasAttribute('hidden')).toBe(true);
    orient(90, 0);
    orient(40, 0);
    expect(card.querySelector('.feedback')?.textContent).toBe('Pass');
    run(700);
    press('Correct');
    expect(main().querySelector('.score')?.textContent).toBe('Score: 2');
    run(60_000);
    expect([...main().querySelectorAll('.count-line')].map((p) => p.textContent)).toEqual(['Correct: 2', 'Passed: 1']);
    expect(main().querySelector('ul[aria-label="Correct words"] li')?.textContent).toBe(first);
  });

  it('the word turns upright from the readings in Auto, and holds the chosen turn otherwise', () => {
    let angle = 0;
    start({ orientation: () => ({}), screenAngle: () => angle });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    orient(90, 0);
    press('Start round');
    run(3000);
    // Landscape, top edge to the left, held upright: beta 0, gamma -90.
    orient(0, -89.9);
    expect(main().querySelector<HTMLElement>('.word')!.dataset.turn).toBe('270');
    angle = 90;
    orient(0, -89.9);
    expect(main().querySelector<HTMLElement>('.word')!.dataset.turn).toBe('0');
    press('Correct');
    expect(main().querySelector<HTMLElement>('.word')!.dataset.turn).toBe('0');
    visit('#/starter/animals/phone');
    for (const [v, turn] of [
      ['upright', '0'],
      ['left', '90'],
      ['right', '270'],
    ]) {
      choose('Word direction', v);
      press('Start round');
      run(3000);
      orient(0, -89.9);
      expect(main().querySelector<HTMLElement>('.word')!.dataset.turn, v).toBe(turn);
      visit('#/starter/animals/phone');
    }
  });

  it('screenAngleOf reads screen.orientation.angle, then window.orientation, then 0', () => {
    expect(screenAngleOf({ screen: { orientation: { angle: 90 } } } as unknown as Window)).toBe(90);
    expect(screenAngleOf({ screen: {}, orientation: -90 } as unknown as Window)).toBe(270);
    expect(screenAngleOf({ screen: {} } as unknown as Window)).toBe(0);
  });
});

describe('AC-26 and AC-27 the setup’s options hold in a round', () => {
  it('each choice is kept, read back on the next visit, and has the defaults at first', () => {
    start();
    visit('#/starter/animals/phone');
    expect(labelled<HTMLSelectElement>('Round time').value).toBe('60');
    expect(labelled<HTMLSelectElement>('Countdown').value).toBe('3');
    expect(labelled<HTMLSelectElement>('Passes').value).toBe('unlimited');
    expect(labelled<HTMLSelectElement>('Pass cost').value).toBe('0');
    expect(labelled<HTMLSelectElement>('Tilt sensitivity').value).toBe('normal');
    expect(labelled<HTMLSelectElement>('Word direction').value).toBe('auto');
    expect(labelled<HTMLSelectElement>('Text size').value).toBe('large');
    expect(labelled<HTMLSelectElement>('Card theme').value).toBe('sunrise');
    expect(labelled<HTMLInputElement>('Sound').checked).toBe(true);
    expect(labelled<HTMLInputElement>('Vibration').checked).toBe(true);
    expect(labelled<HTMLInputElement>('Reduce motion').checked).toBe(false);
    expect([...labelled<HTMLSelectElement>('Round time').options].map((o) => o.value)).toEqual(['30', '45', '60', '90', '120']);
    expect([...labelled<HTMLSelectElement>('Countdown').options].map((o) => o.value)).toEqual(['0', '3', '5']);
    expect([...labelled<HTMLSelectElement>('Passes').options].map((o) => o.textContent)).toEqual(['Unlimited', '3 a round', '5 a round', '10 a round']);
    choose('Round time', '90');
    choose('Text size', 'huge');
    choose('Card theme', 'ocean');
    tick('Sound', false);
    app!.dispose();
    start();
    visit('#/starter/animals/phone');
    expect(labelled<HTMLSelectElement>('Round time').value).toBe('90');
    expect(labelled<HTMLSelectElement>('Text size').value).toBe('huge');
    expect(labelled<HTMLSelectElement>('Card theme').value).toBe('ocean');
    expect(labelled<HTMLInputElement>('Sound').checked).toBe(false);
  });

  it('with localStorage throwing the setup draws its defaults and a round plays', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    start();
    visit('#/starter/animals/phone');
    choose('Round time', '30');
    press('Start round');
    run(3000);
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 30');
    expect(get).toHaveBeenCalled();
  });

  for (const t of [30, 45, 60, 90, 120]) {
    it(`a ${t}-second round ends at ${t} seconds`, () => {
      start();
      visit('#/starter/animals/phone');
      choose('Round time', String(t));
      press('Start round');
      run(3000);
      expect(main().querySelector('.time')?.textContent).toBe(`Time left: ${t}`);
      run(t * 1000 - 100);
      expect(main().textContent).not.toContain('Time is up');
      run(100);
      expect(main().textContent).toContain('Time is up');
    });
  }

  it('a countdown of 0 goes straight to the word; of 5 counts 5 to 1', () => {
    start();
    visit('#/starter/animals/phone');
    choose('Countdown', '0');
    press('Start round');
    expect(ANIMALS).toContain(word());
    expect(document.activeElement).toBe(buttonNamed('Correct'));
    visit('#/starter/animals/phone');
    choose('Countdown', '5');
    press('Start round');
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      seen.push(main().querySelector('.countdown')!.textContent!);
      run(1000);
    }
    expect(seen).toEqual(['5', '4', '3', '2', '1']);
    expect(ANIMALS).toContain(word());
  });

  it('a pass limit of 3: "No passes left", and Pass is aria-disabled, still focusable, and passes nothing', () => {
    start();
    visit('#/starter/animals/phone');
    choose('Passes', '3');
    press('Start round');
    run(3000);
    expect(main().querySelector('.passes')?.textContent).toBe('Passes left: 3');
    for (let i = 0; i < 3; i++) press('Pass');
    expect(main().querySelector('.passes')?.textContent).toBe('No passes left');
    const pass = buttonNamed('Pass')!;
    expect(pass.getAttribute('aria-disabled')).toBe('true');
    expect(pass.disabled).toBe(false);
    pass.focus();
    expect(document.activeElement).toBe(pass);
    const w = word();
    press('Pass');
    expect(word()).toBe(w);
    expect(said[said.length - 1]).toBe('No passes left');
    press('Correct');
    run(60_000);
    expect([...main().querySelectorAll('.count-line')].map((p) => p.textContent)).toEqual(['Correct: 1', 'Passed: 3']);
    // The limit is per round: the next round has 3 again.
    press('Play again');
    run(3000);
    expect(main().querySelector('.passes')?.textContent).toBe('Passes left: 3');
    expect(buttonNamed('Pass')!.hasAttribute('aria-disabled')).toBe(false);
    for (const n of ['5', '10']) {
      visit('#/starter/animals/phone');
      choose('Passes', n);
      press('Start round');
      run(3000);
      for (let i = 0; i < Number(n); i++) press('Pass');
      expect(main().querySelector('.passes')?.textContent).toBe('No passes left');
    }
  });

  it('unlimited passes show no count and never stop Pass', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    expect(main().querySelector('.passes')).toBeNull();
    for (let i = 0; i < 20; i++) press('Pass');
    expect(buttonNamed('Pass')!.hasAttribute('aria-disabled')).toBe(false);
  });

  it('a pass cost of 1: the score counts it, and the results say "Passes cost 1 point each"', () => {
    start();
    visit('#/starter/animals/phone');
    choose('Pass cost', '1');
    press('Start round');
    run(3000);
    press('Correct');
    press('Correct');
    press('Pass');
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
    run(60_000);
    expect(main().querySelector('.pass-cost')?.textContent).toBe('Passes cost 1 point each');
    expect(main().querySelector('.score-line')?.textContent).toBe('Score: 1');
    visit('#/starter/animals/phone');
    choose('Pass cost', '0');
    press('Start round');
    run(63_000);
    expect(main().querySelector('.pass-cost')).toBeNull();
  });

  it('the text size and theme reach the card; every word element has dir="auto"', () => {
    start();
    visit('#/starter/animals/phone');
    for (const size of ['normal', 'large', 'huge']) {
      choose('Text size', size);
      choose('Card theme', 'meadow');
      press('Start round');
      run(3000);
      const w = main().querySelector('.word')!;
      expect(w.classList.contains(`size-${size}`)).toBe(true);
      expect(w.getAttribute('dir')).toBe('auto');
      expect(main().querySelector('.word-card')?.getAttribute('data-card')).toBe('meadow');
      press('Correct');
      run(60_000);
      for (const li of main().querySelectorAll('li')) expect(li.getAttribute('dir')).toBe('auto');
      visit('#/starter/animals/phone');
    }
  });

  it('a card longer than 12 characters is drawn smaller; one of 12 or fewer is not', () => {
    start();
    visit('#/starter/animals/phone');
    choose('Countdown', '0');
    press('Start round');
    for (let i = 0; i < ANIMALS.length - 1; i++) {
      const w = word();
      expect(main().querySelector('.word')!.classList.contains('long'), w).toBe(Array.from(w).length > 12);
      press('Correct');
    }
  });
});

describe('AC-28 sound, from the oscillator', () => {
  const audio = () => FakeAudio as unknown as AudioContextCtor;

  it('the context is made only inside a click; ticks for the last 5 seconds, a rising chime, a low tone, a buzzer', () => {
    start({ audio });
    visit('#/starter/animals/phone');
    expect(FakeAudio.made).toEqual([]);
    press('Start round');
    expect(FakeAudio.made).toEqual([{ inGesture: true }]);
    expect(FakeAudio.resumes).toEqual([true]);
    run(3000);
    FakeAudio.played = [];
    press('Correct');
    expect(FakeAudio.played.map((p) => p.type)).toEqual(['sine', 'sine']);
    expect(FakeAudio.played[1].freq).toBeGreaterThan(FakeAudio.played[0].freq);
    FakeAudio.played = [];
    press('Pass');
    expect(FakeAudio.played).toHaveLength(1);
    expect(FakeAudio.played[0].freq).toBeLessThan(300);
    expect(FakeAudio.played[0].to).toBeLessThan(FakeAudio.played[0].freq);
    FakeAudio.played = [];
    run(54_000);
    expect(FakeAudio.played).toEqual([]);
    run(6_000);
    const ticks = FakeAudio.played.filter((p) => p.type === 'square');
    // The round started at 3 s on the clock: 5 seconds are left at 58 s, the end is at 63 s.
    expect(ticks.map((p) => p.at)).toEqual([58_000, 59_000, 60_000, 61_000, 62_000]);
    const buzz = FakeAudio.played.filter((p) => p.type === 'sawtooth');
    expect(buzz).toHaveLength(1);
    // No second context; Play again resumes in its click.
    press('Play again');
    expect(FakeAudio.made).toHaveLength(1);
    expect(FakeAudio.made.every((m) => m.inGesture)).toBe(true);
  });

  it('with sound off nothing is made or played', () => {
    start({ audio });
    visit('#/starter/animals/phone');
    tick('Sound', false);
    press('Start round');
    run(3000);
    press('Correct');
    run(60_000);
    expect(FakeAudio.made).toEqual([]);
    expect(FakeAudio.played).toEqual([]);
  });

  it('a device with no AudioContext plays the round silently, with no error shown', () => {
    start({ audio: () => undefined });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    press('Correct');
    run(60_000);
    expect(main().textContent).toContain('Time is up');
    expect(main().textContent).not.toMatch(/error|sound/i);
  });

  it('a constructor that throws, or a context that refuses, is silent too', () => {
    const Throws = function () {
      throw new Error('NotSupportedError');
    } as unknown as AudioContextCtor;
    start({ audio: () => Throws });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    press('Correct');
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
    class Refuses extends FakeAudio {
      override createOscillator(): never {
        throw new Error('closed');
      }
    }
    app!.dispose();
    start({ audio: () => Refuses as unknown as AudioContextCtor });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    press('Correct');
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
  });

  it('no audio file and no request: the sound module makes notes only', () => {
    const src = fs.readFileSync('src/lib/sound.ts', 'utf8');
    expect(src).not.toMatch(/fetch|new Audio\(|\.mp3|\.wav|\.ogg|decodeAudioData|XMLHttpRequest/);
  });
});

describe('AC-29 vibration and the wake lock', () => {
  it('Correct 40 ms, Pass 2 x 25 ms, the end 300 ms; none with vibration off', () => {
    const { nav } = fakeNav();
    start({ nav: nav as unknown as NavigatorLike });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    press('Correct');
    press('Pass');
    run(60_000);
    expect(nav.vibrate.mock.calls).toEqual([[40], [[25, 60, 25]], [300]]);
    expect(VIBRATE.pass.filter((_, i) => i % 2 === 0)).toEqual([25, 25]);
    nav.vibrate.mockClear();
    visit('#/starter/animals/phone');
    tick('Vibration', false);
    press('Start round');
    run(3000);
    press('Correct');
    press('Pass');
    run(60_000);
    expect(nav.vibrate).not.toHaveBeenCalled();
  });

  it('the lock is asked for at the start, let go at the end and at a pause, and asked again when the page is shown', async () => {
    const { nav, sentinels } = fakeNav();
    start({ nav: nav as unknown as NavigatorLike });
    visit('#/starter/animals/phone');
    expect(nav.wakeLock.request).not.toHaveBeenCalled();
    press('Start round');
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(1);
    expect(nav.wakeLock.request).toHaveBeenCalledWith('screen');
    await flush();
    run(3000);
    setHidden(true);
    expect(sentinels[0].released).toBe(true);
    setHidden(false);
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(2);
    await flush();
    press('Resume');
    // Held already: not asked a third time.
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(2);
    run(60_000);
    expect(sentinels.every((s) => s.released)).toBe(true);
    // Shown again after the round: not asked.
    setHidden(true);
    setHidden(false);
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(2);
  });

  it('a lock that arrives after the round ended is let go at once; a refusal is ignored', async () => {
    const { nav, sentinels } = fakeNav();
    start({ nav: nav as unknown as NavigatorLike, setInterval: () => 0, clearInterval: () => undefined });
    visit('#/starter/animals/phone');
    choose('Countdown', '0');
    press('Start round');
    visit('#/');
    await flush();
    expect(sentinels[0].released).toBe(true);
    nav.wakeLock.request.mockRejectedValueOnce(new Error('NotAllowedError'));
    visit('#/starter/animals/phone');
    press('Start round');
    await flush();
    expect(main().textContent).not.toMatch(/NotAllowed|error/i);
  });

  it('a device with neither, or with a throwing one, runs the round with no error shown', () => {
    start({ nav: {} });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    press('Correct');
    run(60_000);
    expect(main().textContent).toContain('Time is up');
    app!.dispose();
    const broken = {
      vibrate: () => {
        throw new Error('blocked');
      },
      wakeLock: {
        request: () => {
          throw new Error('blocked');
        },
      },
    } as unknown as NavigatorLike;
    start({ nav: broken });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    press('Correct');
    run(60_000);
    expect(main().textContent).toContain('Time is up');
  });
});

describe('AC-30 the live region', () => {
  it('says the countdown once each, Correct with the score, Pass, 30 and 10 seconds left, and the end; nothing else', () => {
    start();
    visit('#/starter/animals/phone');
    const region = announcer()!;
    expect(region.getAttribute('role')).toBe('status');
    press('Start round');
    // The focus is on the heading during the countdown, not on the page (Manager's note on M1).
    expect(document.activeElement?.tagName).toBe('H1');
    run(3000);
    for (let i = 0; i < 3; i++) press('Correct');
    press('Pass');
    press('Pass');
    run(60_000);
    expect(said).toEqual(['3', '2', '1', 'Go', 'Correct, 1 point', 'Correct, 2 points', 'Correct, 3 points', 'Pass', 'Pass', '30 seconds left', '10 seconds left', 'Time is up. 3 correct, 2 passed']);
    // The word is in its labelled region, never in the live region.
    expect(said.some((s) => ANIMALS.includes(s))).toBe(false);
    expect(region.closest('[role="region"]')).toBeNull();
  });

  it('says "Paused", and the end of the deck in its own words', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    setHidden(true);
    expect(said[said.length - 1]).toBe('Paused');
    setHidden(false);
    press('Resume');
    for (let i = 0; i < ANIMALS.length; i++) press(i % 4 ? 'Correct' : 'Pass');
    const passed = Math.ceil(ANIMALS.length / 4);
    expect(said[said.length - 1]).toBe(`You went through the whole deck. ${ANIMALS.length - passed} correct, ${passed} passed`);
  });

  it('the word is in a region labelled "Word"', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    const region = main().querySelector('[role="region"][aria-label="Word"]')!;
    expect(region.textContent).toBe(word());
  });
});

describe('AC-31 the feedback and reduced motion', () => {
  it('a button’s feedback shows its icon and its words beside the word, not instead of it', () => {
    start();
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    for (const b of ['Correct', 'Pass']) expect(buttonNamed(b)!.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    press('Pass');
    const card = main().querySelector('.word-card')!;
    expect(card.classList.contains('fb-band')).toBe(true);
    expect(card.querySelector('.feedback-pass')?.textContent).toBe('Pass');
    expect(card.querySelector('.feedback-pass svg')).not.toBeNull();
    expect(ANIMALS).toContain(word());
    run(700);
    expect(card.classList.contains('fb-band')).toBe(false);
  });

  it('"Reduce motion" marks the round, and the device setting is read by the stylesheet', () => {
    start();
    visit('#/starter/animals/phone');
    expect(main().querySelector('.round')!.classList.contains('reduce-motion')).toBe(false);
    tick('Reduce motion', true);
    expect(main().querySelector('.round')!.classList.contains('reduce-motion')).toBe(true);
    const css = fs.readFileSync('src/styles.css', 'utf8');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.round \*[^{]*\{\s*animation: none !important/);
    expect(css).toMatch(/\.round\.reduce-motion \*[^{]*\{\s*animation: none !important/);
  });
});

function setTeams(names: string[], end: string) {
  choose('Teams', String(names.length));
  names.forEach((n, i) => {
    const input = labelled<HTMLInputElement>(`Team ${i + 1} name`);
    input.value = n;
    input.dispatchEvent(new Event('input'));
  });
  choose('Game ends', end);
}
/** Plays the team round that is up next: `n` Correct, then the time runs out. */
function playRound(n: number) {
  press('Start round');
  run(3000);
  for (let i = 0; i < n; i++) press('Correct');
  run(60_000);
}

describe('AC-33 teams on the page', () => {
  const scoreRows = () => [...main().querySelectorAll('.scoreboard tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));

  it('3 teams, 2 rounds each: up next with the scoreboard, each score to its team, the winner, then play again and new game', () => {
    const requests = vi.spyOn(globalThis, 'fetch');
    start();
    visit('#/starter/animals/phone');
    choose('Teams', '3');
    expect(buttonNamed('Start game')).toBeTruthy();
    for (let i = 0; i < 3; i++) {
      const input = labelled<HTMLInputElement>(`Team ${i + 1} name`);
      expect(input.maxLength).toBe(40);
      expect(input.placeholder).toBe(`Team ${i + 1}`);
    }
    setTeams(['Red', 'Blue', ''], 'rounds:2');
    press('Start game');
    expect(document.activeElement).toBe(main().querySelector('.up-next'));
    const order = ['Red', 'Blue', 'Team 3'];
    const scores = [2, 1, 0, 1, 3, 0];
    const totals = [0, 0, 0];
    for (let r = 0; r < 6; r++) {
      expect(main().querySelector('.up-next')?.textContent).toBe(`${order[r % 3]} is up next`);
      expect(scoreRows()).toEqual(order.map((n, i) => [n, String(Math.floor((r + 2 - i) / 3)), String(totals[i])]));
      press('Start round');
      run(3000);
      expect(main().querySelector('.team-turn')?.textContent).toBe(`${order[r % 3]} is playing`);
      for (let i = 0; i < scores[r]; i++) press('Correct');
      run(60_000);
      totals[r % 3] += scores[r];
      if (r < 5) {
        // The round's own result comes first, and takes the focus (a held key starts nothing).
        expect(main().querySelector('.result-reason')?.textContent).toBe('Time is up');
        expect(document.activeElement).toBe(main().querySelector('.result-reason'));
      }
    }
    expect(totals).toEqual([3, 4, 0]);
    expect(main().querySelector('.winner')?.textContent).toBe('Blue wins');
    expect(document.activeElement).toBe(main().querySelector('.winner'));
    expect(scoreRows()).toEqual([
      ['Red', '2', '3'],
      ['Blue', '2', '4'],
      ['Team 3', '2', '0'],
    ]);
    expect(buttonNamed('Play one more round')).toBeUndefined();
    press('Play again with the same teams');
    expect(main().querySelector('.up-next')?.textContent).toBe('Red is up next');
    expect(scoreRows()).toEqual(order.map((n) => [n, '0', '0']));
    press('New game');
    expect(buttonNamed('Start game')).toBeTruthy();
    expect(labelled<HTMLInputElement>('Team 1 name').value).toBe('Red');
    // The names are kept in the page only: not in localStorage, and no request was made.
    for (let i = 0; i < localStorage.length; i++) expect(localStorage.getItem(localStorage.key(i)!)).not.toMatch(/Red|Blue/);
    expect(requests).not.toHaveBeenCalled();
  });

  it('a tie names every tied team and offers one more round for them', () => {
    start();
    visit('#/starter/animals/phone');
    setTeams(['Red', 'Blue', 'Gold'], 'rounds:1');
    press('Start game');
    playRound(2);
    playRound(2);
    playRound(1);
    expect(main().querySelector('.winner')?.textContent).toBe('A tie between Red and Blue');
    press('Play one more round');
    expect(main().querySelector('.up-next')?.textContent).toBe('Red is up next');
    playRound(1);
    expect(main().querySelector('.up-next')?.textContent).toBe('Blue is up next');
    playRound(0);
    expect(main().querySelector('.winner')?.textContent).toBe('Red wins the play-off');
    expect([...main().querySelectorAll('.scoreboard thead th')].map((th) => th.textContent)).toEqual(['Team', 'Rounds', 'Points', 'Play-off']);
    expect(scoreRows()).toEqual([
      ['Red', '1', '2', '1'],
      ['Blue', '1', '2', '0'],
      ['Gold', '1', '1', '-'],
    ]);
    // Play again: the play-off column goes with the scores.
    press('Play again with the same teams');
    expect(main().querySelectorAll('.scoreboard thead th')).toHaveLength(3);
  });

  it('first to a score ends at the end of the cycle; a name is shown as text, never as markup', () => {
    start();
    visit('#/starter/animals/phone');
    setTeams(['<b>Bold</b>', '<img src=x onerror=alert(1)>'], 'score:5');
    press('Start game');
    expect(main().querySelector('.up-next')?.textContent).toBe('<b>Bold</b> is up next');
    expect(main().querySelector('.round b, .round img')).toBeNull();
    playRound(5);
    // Cut to 20 characters, as text.
    expect(main().querySelector('.up-next')?.textContent).toBe('<img src=x onerror=a is up next');
    playRound(1);
    expect(main().querySelector('.winner')?.textContent).toBe('<b>Bold</b> wins');
    expect(main().querySelector('.round b, .round img')).toBeNull();
  });

  it('teams whose names are left empty are still all in the game, as "Team <n>"', () => {
    start();
    visit('#/starter/animals/phone');
    choose('Teams', '3');
    // Only the second name typed: the first and third are left as they are.
    const input = labelled<HTMLInputElement>('Team 2 name');
    input.value = 'Blue';
    input.dispatchEvent(new Event('input'));
    press('Start game');
    expect(scoreRows().map((r) => r[0])).toEqual(['Team 1', 'Blue', 'Team 3']);
    // Fewer teams after more were named: only the first ones play.
    press('New game');
    choose('Teams', '2');
    press('Start game');
    expect(scoreRows().map((r) => r[0])).toEqual(['Team 1', 'Blue']);
  });

  it('one team plays its rounds alone and keeps its score', () => {
    start();
    visit('#/starter/animals/phone');
    setTeams([''], 'rounds:2');
    press('Start game');
    expect(main().querySelector('.up-next')?.textContent).toBe('Team 1 is up next');
    playRound(2);
    playRound(3);
    expect(main().querySelector('.winner')?.textContent).toBe('Team 1 wins');
    expect(scoreRows()).toEqual([['Team 1', '2', '5']]);
  });
});

describe('S3-4 and R1.1-3 held keys on the new buttons', () => {
  it('a held key is cancelled on the setup, between rounds and on the final screen; the focus is never on a button there', () => {
    start();
    visit('#/starter/animals/phone');
    setTeams(['A', 'B'], 'rounds:1');
    press('Start game');
    expect(document.activeElement?.tagName).not.toBe('BUTTON');
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true, bubbles: true });
    buttonNamed('Start round')!.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    playRound(1);
    expect(document.activeElement?.tagName).not.toBe('BUTTON');
    playRound(0);
    expect(document.activeElement?.classList.contains('winner')).toBe(true);
    const again = new KeyboardEvent('keydown', { key: ' ', repeat: true, cancelable: true, bubbles: true });
    buttonNamed('Play again with the same teams')!.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(true);
  });
});

describe('TR-sad-5 a failed sign-in comes back to home, and the address is cleaned', () => {
  it('#error=... opens home with a sentence, and the address loses the error', () => {
    history.replaceState(null, '', '/?error=access_denied&error_code=403&keep=1#error=access_denied&error_code=403&error_description=Denied');
    start();
    expect(main().querySelector('h1')?.textContent).toBe('Share-a-Deck');
    expect(main().querySelector('.notice')?.textContent).toBe('The sign-in did not finish. Try again.');
    expect(window.location.hash).toBe('#/');
    expect(window.location.search).toBe('?keep=1');
    expect(app!.route()).toEqual({ name: 'home' });
  });

  it('the error after other fields is found too', () => {
    history.replaceState(null, '', '/#state=x&error=server_error');
    start();
    expect(main().querySelector('.notice')?.textContent).toBe('The sign-in did not finish. Try again.');
    expect(window.location.hash).toBe('#/');
  });

  it('another key=value fragment opens home without the sentence, left for the sign-in library; "#starter" is still not here', () => {
    history.replaceState(null, '', '/#access_token=abc&type=x');
    start();
    expect(main().querySelector('h1')?.textContent).toBe('Share-a-Deck');
    expect(main().querySelector('.notice')).toBeNull();
    expect(window.location.hash).toBe('#access_token=abc&type=x');
    expect(app!.route()).toEqual({ name: 'home' });
    visit('#starter');
    expect(main().querySelector('h1')?.textContent).toBe('That page is not here');
  });
});

describe('R2.1-1 Resume with tilt on, and every new round, start disarmed', () => {
  it('the first reading after Resume answers nothing until the phone has been held upright again', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    press('Start round');
    orient(90, 0); // at the forehead
    run(3000);
    orient(90, 0);
    run(2000);
    const w = word();
    setHidden(true);
    setHidden(false);
    press('Resume');
    orient(45, 0); // in the hand, screen up, as it is held to press "Resume"
    expect(word()).toBe(w);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 0');
    orient(180, 0); // picked up face down
    expect(main().querySelector('.score')?.textContent).toBe('Score: 0');
    orient(90, 0); // back at the forehead
    run(600);
    orient(45, 0); // a real up tilt
    expect(word()).not.toBe(w);
    // The nearest case the old code got right: without a pause, the armed machine answers at once.
    run(700);
    orient(90, 0);
    run(600);
    const before = word();
    orient(140, 0);
    expect(word()).not.toBe(before);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
  });

  it('"Play again" and a team’s next round start disarmed too', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    orient(90, 0);
    press('Start round');
    run(3000);
    orient(90, 0);
    run(60_000);
    press('Play again');
    run(3000);
    // No reading since the last round: the first tilt answers nothing.
    orient(140, 0);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 0');
    visit('#/starter/animals/phone');
    // Tilt was on: it is on again at load (no permission to ask), and a reading keeps it on.
    orient(90, 0);
    setTeams(['A', 'B'], 'rounds:1');
    press('Start game');
    press('Start round');
    run(3000);
    orient(90, 0);
    run(60_000);
    press('Start round');
    run(3000);
    orient(140, 0);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 0');
    orient(90, 0);
    orient(140, 0);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 1');
  });
});

describe('R2.1-4 the gaps the mutations found', () => {
  it('"Tilt sensitivity" reaches the round: Firm ignores a 40-degree tilt that Sensitive takes', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    orient(90, 0);
    for (const [sens, expected] of [
      ['firm', 'Score: 0'],
      ['sensitive', 'Score: 1'],
      ['normal', 'Score: 1'],
    ]) {
      choose('Tilt sensitivity', sens);
      press('Start round');
      run(3000);
      orient(90, 0);
      orient(130, 0); // elevation -40
      expect(main().querySelector('.score')?.textContent, sens).toBe(expected);
      run(60_000);
      // Tilt was on: it is on again at load.
      visit('#/starter/animals/phone');
      orient(90, 0);
    }
  });

  it('a tilt during the countdown answers nothing', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    orient(90, 0);
    press('Start round');
    run(1000);
    orient(140, 0);
    run(2000);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 0');
    // The tilt during the countdown disarmed the machine: it must come back upright before a tilt counts.
    orient(140, 0);
    expect(main().querySelector('.score')?.textContent).toBe('Score: 0');
  });

  it('"Resume" resumes a suspended context, inside its click', () => {
    start({ audio: () => FakeAudio as unknown as AudioContextCtor });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    FakeAudio.all[0].state = 'suspended';
    setHidden(true);
    setHidden(false);
    FakeAudio.resumes = [];
    press('Resume');
    expect(FakeAudio.resumes).toEqual([true]);
  });

  for (const answer of ['prompt', 'default']) {
    it(`a permission that answers "${answer}" is a refusal`, async () => {
      const spy = orientationSpy();
      start({ orientation: () => ({ requestPermission: async () => answer }) });
      visit('#/starter/animals/phone');
      press('Turn on tilt');
      await flush();
      expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.refused);
      expect(spy.added()).toBe(0);
    });
  }

  it('a permission granted after the route was left adds no listener', async () => {
    const spy = orientationSpy();
    let grant: (v: string) => void = () => undefined;
    start({ orientation: () => ({ requestPermission: () => new Promise<string>((r) => (grant = r)) }) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    visit('#/');
    grant('granted');
    await flush();
    expect(spy.added()).toBe(0);
    expect(spy.live()).toBe(0);
  });

  it('a second request for the wake lock while the first is pending asks once, and both are let go', async () => {
    const { nav, sentinels } = fakeNav();
    start({ nav: nav as unknown as NavigatorLike });
    visit('#/starter/animals/phone');
    press('Start round');
    // Shown again before the lock arrives.
    setHidden(false);
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(1);
    await flush();
    run(63_000);
    expect(sentinels).toHaveLength(1);
    expect(sentinels[0].released).toBe(true);
  });
});

describe('R2.1-3 the sound context is closed with the screen, and any stopped state is resumed', () => {
  it('leaving the route closes the context; an interrupted context is resumed at the next click', () => {
    start({ audio: () => FakeAudio as unknown as AudioContextCtor });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    const first = FakeAudio.all[0];
    first.state = 'interrupted';
    setHidden(true);
    setHidden(false);
    FakeAudio.resumes = [];
    press('Resume');
    expect(FakeAudio.resumes).toEqual([true]);
    expect(first.state).toBe('running');
    // A running context is not resumed again.
    press('Correct');
    run(60_000);
    FakeAudio.resumes = [];
    press('Play again');
    expect(FakeAudio.resumes).toEqual([]);
    visit('#/');
    expect(first.state).toBe('closed');
    // A new screen makes a new context, and closes it in turn.
    visit('#/starter/space/phone');
    press('Start round');
    expect(FakeAudio.all).toHaveLength(2);
    visit('#/');
    expect(FakeAudio.all[1].state).toBe('closed');
  });

  it('a screen that never made a sound closes nothing, and a close that throws is ignored', () => {
    start({ audio: () => FakeAudio as unknown as AudioContextCtor });
    visit('#/starter/animals/phone');
    visit('#/');
    expect(FakeAudio.all).toHaveLength(0);
    class Throws extends FakeAudio {
      override close(): Promise<void> {
        throw new Error('gone');
      }
    }
    app!.dispose();
    start({ audio: () => Throws as unknown as AudioContextCtor });
    visit('#/starter/animals/phone');
    press('Start round');
    expect(() => visit('#/')).not.toThrow();
  });
});

describe('R2.1-5 the 2-second check counts only while the page is shown', () => {
  it('hidden when the 2 seconds end: tilt stays on; shown, 2 more seconds, then the sentence', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    run(5000);
    expect(main().querySelector('.tilt-mode')?.textContent).toBe('Tilt and buttons');
    setHidden(false);
    run(1900);
    expect(main().querySelector('.tilt-mode')?.textContent).toBe('Tilt and buttons');
    run(100);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.silent);
  });

  it('a reading once shown keeps tilt on; turning off while waiting removes the wait', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    run(3000);
    setHidden(false);
    orient(90, 0);
    run(5000);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    visit('#/starter/animals/phone');
    expect(main().querySelector('.tilt-mode')?.textContent).toBe('Tilt and buttons');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    run(3000);
    press('Turn off tilt');
    setHidden(false);
    run(3000);
    expect(main().querySelector('.tilt-words')?.textContent).toBe('');
  });
});

describe('R2.2-2 time spent hidden does not count toward the 2 seconds', () => {
  it('shown 100 ms, hidden 1,800 ms, shown: no sentence at 1.9 s after showing, the sentence at 2 s', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    run(100);
    setHidden(true);
    // The page's timers move in steps of 100 ms: shown again at 1.9 s, 100 ms before the first 2 seconds would end.
    run(1800);
    setHidden(false);
    run(1900);
    expect(main().querySelector('.tilt-mode')?.textContent).toBe('Tilt and buttons');
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    run(100);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.silent);
  });

  it('the nearest case: a page that stays shown gets the sentence at 2 s, not at 1.9 s; a reading after showing keeps tilt on', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    run(1900);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    run(100);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.silent);
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    setHidden(true);
    run(10_000);
    setHidden(false);
    run(1000);
    orient(90, 0);
    run(5000);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
  });

  it('another form: hidden and shown twice inside the check; each showing starts a fresh 2 seconds', () => {
    start({ orientation: () => ({}) });
    visit('#/starter/animals/phone');
    press('Turn on tilt');
    for (let i = 0; i < 2; i++) {
      run(1500);
      setHidden(true);
      run(4000);
      setHidden(false);
    }
    run(1900);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.on);
    run(100);
    expect(main().querySelector('.tilt-words')?.textContent).toBe(TILT_WORDS.silent);
  });

  it('turning tilt off, a reading, and leaving each remove the visibility listener of the check', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    // Listeners on the document for visibilitychange, added and not removed since.
    const count = () => added.mock.calls.filter((c) => c[0] === 'visibilitychange').length - removed.mock.calls.filter((c) => c[0] === 'visibilitychange').length;
    try {
      start({ orientation: () => ({}) });
      visit('#/starter/animals/phone');
      const base = count();
      press('Turn on tilt');
      expect(count()).toBe(base + 1);
      press('Turn off tilt');
      expect(count()).toBe(base);
      press('Turn on tilt');
      orient(90, 0);
      expect(count()).toBe(base);
      press('Turn off tilt');
      press('Turn on tilt');
      expect(count()).toBe(base + 1);
      visit('#/');
      expect(count()).toBeLessThanOrEqual(base);
    } finally {
      added.mockRestore();
      removed.mockRestore();
    }
  });
});

describe('R2.1-6 a late tick still says the marks and ticks', () => {
  it('a tick 2 seconds late past 30 and past 10 says them; a jump past 5 ticks once', () => {
    start({ audio: () => FakeAudio as unknown as AudioContextCtor });
    visit('#/starter/animals/phone');
    press('Start round');
    run(3000);
    // Time left 31: the next tick comes 1.2 s late.
    run(29_000);
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 31');
    clock += 2100;
    for (const fn of [...intervals.values()]) fn();
    listen();
    // 30 was never on show: the mark is crossed, and said.
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 29');
    expect(said[said.length - 1]).toBe('30 seconds left');
    run(18_000);
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 11');
    clock += 2000;
    for (const fn of [...intervals.values()]) fn();
    listen();
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 9');
    expect(said[said.length - 1]).toBe('10 seconds left');
    run(2_900);
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 6');
    FakeAudio.played = [];
    // From 6 straight to 3: one tick.
    clock += 3000;
    for (const fn of [...intervals.values()]) fn();
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 3');
    expect(FakeAudio.played.filter((p) => p.type === 'square')).toHaveLength(1);
    expect(said.filter((x) => x === '30 seconds left')).toHaveLength(1);
    expect(said.filter((x) => x === '10 seconds left')).toHaveLength(1);
  });
});

describe('R2.1-9 two tabs keep each other’s settings', () => {
  it('a change in one tab writes only that field over what the other tab stored', () => {
    start();
    visit('#/starter/animals/phone');
    // Another tab stores its choices after this setup was drawn.
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ v: 1, theme: 'ocean', textSize: 'huge' }));
    choose('Round time', '90');
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toMatchObject({ time: 90, theme: 'ocean', textSize: 'huge' });
    // This tab's own earlier choice stays in this tab's round.
    choose('Countdown', '0');
    press('Start round');
    expect(main().querySelector('.time')?.textContent).toBe('Time left: 90');
  });
});

describe('R2.1-10 the name box and a held Space', () => {
  it('a name is cut to 20 characters by code points, so 20 emoji fit; ASCII stops at 20 too', () => {
    start();
    visit('#/starter/animals/phone');
    choose('Teams', '1');
    const input = labelled<HTMLInputElement>('Team 1 name');
    input.value = '🦊'.repeat(25);
    input.dispatchEvent(new Event('input'));
    expect(Array.from(input.value)).toHaveLength(20);
    input.value = 'x'.repeat(30);
    input.dispatchEvent(new Event('input'));
    expect(input.value).toBe('x'.repeat(20));
    input.value = 'Red';
    input.dispatchEvent(new Event('input'));
    expect(input.value).toBe('Red');
  });

  it('a held Space in a name box is not cancelled; on a button it is', () => {
    start();
    visit('#/starter/animals/phone');
    choose('Teams', '1');
    const input = labelled<HTMLInputElement>('Team 1 name');
    const held = new KeyboardEvent('keydown', { key: ' ', repeat: true, cancelable: true, bubbles: true });
    input.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(false);
    const onButton = new KeyboardEvent('keydown', { key: ' ', repeat: true, cancelable: true, bubbles: true });
    buttonNamed('Start game')!.dispatchEvent(onButton);
    expect(onButton.defaultPrevented).toBe(true);
  });
});
