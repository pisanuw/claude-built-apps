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
import { forgetModes, loadedMode, loadMode, preloadModes, type ModeName, type Modes } from '../src/ui/lazy';
import { mountApp, type App } from '../src/ui/app';

const HTML = fs.readFileSync('index.html', 'utf8');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script type="module"'));
let app: App | null = null;

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
function start(): App {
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
