// @vitest-environment jsdom
/**
 * AC-79 (the unit side): the classroom screen, the imposter game, the print sheet and the admin page load their chunk
 * the first time their route is drawn ("Opening the deck..." until then), take the focus on their heading once drawn,
 * and draw at once after that; a chunk that cannot be loaded says so with "Try again" (AC-78) and is loaded again. The
 * build side (four separate chunks, none requested by the home page) is in e2e/m6.spec.ts and test/m6-build.test.ts.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seeded } from '../src/core/random';
import { forgetModes, loadedMode, loadMode, preloadModes, type ModeImports, type ModeName, type Modes } from '../src/ui/lazy';
import { mountApp, type App, type AppDeps } from '../src/ui/app';

const HTML = fs.readFileSync('index.html', 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script type="module"'));
let app: App | null = null;

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
function start(over: Partial<AppDeps> = {}): App {
  document.body.innerHTML = BODY;
  app = mountApp(document.getElementById('app')!, {
    mountSignIn: null,
    onPerson: (cb) => cb(null),
    storeFor: () => null,
    now: () => 0,
    rng: () => seeded(3),
    setInterval: () => 0,
    clearInterval: () => undefined,
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    storage: () => null,
    audio: () => undefined,
    nav: {},
    print: () => undefined,
    locale: () => 'en-US',
    fullscreen: () => null,
    overflows: () => false,
    ...over,
  });
  return app;
}
const main = () => document.querySelector('main')!;
const visit = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

beforeEach(() => {
  forgetModes();
  history.replaceState(null, '', '/');
});
afterEach(async () => {
  app?.dispose();
  app = null;
  await preloadModes();
});

describe('AC-79 the four modes are loaded when first drawn', () => {
  it('a starter deck’s classroom screen, imposter game and print sheet: "Opening the deck..." first, then the screen with its heading focused; a second visit draws at once', async () => {
    start();
    visit('#/starter/animals');
    for (const [mode, name, heading] of [
      ['screen', 'classroom', /Animals/],
      ['imposter', 'imposter', /Animals/],
      ['print', 'print', /Animals/],
    ] as const) {
      expect(loadedMode(name)).toBeUndefined();
      visit(`#/starter/animals/${mode}`);
      expect(main().textContent).toBe('Opening the deck...');
      await flush();
      expect(loadedMode(name)).toBeDefined();
      expect(main().querySelector('h1')!.textContent).toMatch(heading);
      expect(document.activeElement).toBe(main().querySelector('[data-autofocus]') ?? main().querySelector('h1'));
      visit('#/starter/animals');
      visit(`#/starter/animals/${mode}`);
      expect(main().textContent).not.toContain('Opening the deck...');
      expect(main().querySelector('h1')!.textContent).toMatch(heading);
    }
  });

  it('the admin page says it is loading the panel until its chunk is in, then the gate sentence for a visitor, its heading focused', async () => {
    start();
    visit('#/admin');
    expect(main().textContent).toBe('Loading the admin panel...');
    await flush();
    expect(main().querySelector('h1')!.textContent).toBe('This page is for HintWise admins');
    // R6.1-4 (Q3): the admin page has no control marked to take the focus, so only the heading branch moves it.
    expect(main().querySelector('[data-autofocus]')).toBeNull();
    expect(document.activeElement).toBe(main().querySelector('h1'));
  });

  it('a first load of the page on a mode keeps the focus where the page put it (no heading focus at load)', async () => {
    history.replaceState(null, '', '#/starter/animals/print');
    start();
    await flush();
    expect(main().querySelector('h1')).not.toBeNull();
    expect(document.activeElement).not.toBe(main().querySelector('h1'));
  });

  it('loadMode keeps a module once loaded; a failed load is not kept, so the next call loads again', async () => {
    let calls = 0;
    const real = (await import('../src/ui/print')) as Modes['print'];
    const imports = {
      admin: () => Promise.reject(new Error('offline')),
      classroom: () => Promise.reject(new Error('offline')),
      imposter: () => Promise.reject(new Error('offline')),
      print: () => (++calls === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(real)),
    } as { [K in ModeName]: () => Promise<Modes[K]> };
    await expect(loadMode('print', imports)).rejects.toThrow('offline');
    expect(loadedMode('print')).toBeUndefined();
    await expect(loadMode('print', imports)).resolves.toBe(real);
    await expect(loadMode('print', imports)).resolves.toBe(real);
    expect(calls).toBe(2);
  });
});

describe('m6 acceptance, observation 2: "Try again" after a mode chunk failed', () => {
  /** The print chunk fails `fails` times, then loads; the others load. */
  async function imports(fails: number): Promise<{ imports: ModeImports; calls: () => number }> {
    const real = (await import('../src/ui/print')) as Modes['print'];
    let calls = 0;
    return {
      calls: () => calls,
      imports: {
        admin: () => import('../src/ui/admin'),
        classroom: () => import('../src/ui/classroom'),
        imposter: () => import('../src/ui/imposter'),
        print: () => (++calls <= fails ? Promise.reject(new Error('chunk')) : Promise.resolve(real)),
      },
    };
  }
  const tryAgain = () => main().querySelector<HTMLButtonElement>('.try-again')!;

  for (const c of [
    { name: 'a dropped connection: the chunk loads at the second try and the screen draws, no reload', fails: 1, online: true, reloads: 0, drawn: true },
    { name: 'a chunk gone after a deploy (it fails again, online): the page loads again', fails: 99, online: true, reloads: 1, drawn: false },
    { name: 'offline: no reload (it would show the browser’s error page); the sentence and "Try again" stay', fails: 99, online: false, reloads: 0, drawn: false },
  ]) {
    it(c.name, async () => {
      const { imports: modeImports, calls } = await imports(c.fails);
      let reloads = 0;
      start({ modeImports, reload: () => void reloads++, online: () => c.online });
      visit('#/starter/animals/print');
      await flush();
      expect(main().querySelector('h1')!.textContent).toBe('We could not open the deck');
      tryAgain().click();
      await flush();
      expect(calls()).toBeGreaterThanOrEqual(2);
      expect(reloads).toBe(c.reloads);
      if (c.drawn) expect(main().querySelector('.print-view, h1')!.textContent).toMatch(/Animals/);
      else expect(tryAgain()).not.toBeNull();
    });
  }
});


describe('R6.F1-1: a "Try again" answer that comes after the person moved on is dropped', () => {
  for (const late of ['fails', 'loads'] as const) {
    it(`the retry ${late} late, after a phone round has started: no reload, the round goes on`, async () => {
      const real = (await import('../src/ui/print')) as Modes['print'];
      let calls = 0;
      let settle: (ok: boolean) => void = () => undefined;
      const modeImports: ModeImports = {
        admin: () => import('../src/ui/admin'),
        classroom: () => import('../src/ui/classroom'),
        imposter: () => import('../src/ui/imposter'),
        print: () =>
          ++calls === 1
            ? Promise.reject(new Error('chunk'))
            : new Promise<Modes['print']>((ok, no) => {
                settle = (yes) => (yes ? ok(real) : no(new Error('chunk')));
              }),
      };
      let reloads = 0;
      start({ modeImports, reload: () => void reloads++, online: () => true });
      visit('#/starter/animals/print');
      await flush();
      main().querySelector<HTMLButtonElement>('.try-again')!.click();
      // While the retry waits, the page says so, as at the first try.
      expect(main().textContent).toBe('Opening the deck...');
      visit('#/starter/animals/phone');
      await flush();
      main().querySelector<HTMLButtonElement>('main .actions .primary')!.click();
      await flush();
      const round = main().innerHTML;
      expect(main().querySelector('.countdown')).not.toBeNull();
      settle(late === 'loads');
      await flush();
      expect(reloads).toBe(0);
      expect(location.hash).toBe('#/starter/animals/phone');
      expect(main().innerHTML).toBe(round);
    });
  }
});
