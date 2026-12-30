// @vitest-environment jsdom
// AC-38: the page before the script runs, with JavaScript off, and an error while the screen is drawn.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOMETHING_WRONG } from '../src/core/words';
import { boot, report, showFailure } from '../src/ui/failure';
import { openPage } from './app-helpers';

// The board's drawing throws while `boom.on` is set: an error in the middle of a draw.
const boom = vi.hoisted(() => ({ on: false }));
vi.mock('../src/ui/board', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/ui/board')>();
  return {
    ...real,
    drawBoard: (...args: Parameters<typeof real.drawBoard>) => {
      if (boom.on) throw new TypeError('Cannot read properties of undefined (reading "x") at drawBoard (src/ui/board.ts:71:12)');
      return real.drawBoard(...args);
    },
  };
});

afterEach(() => {
  boom.on = false;
  vi.restoreAllMocks();
});

const STACK = /\bat\s|\.ts:\d|TypeError|Error\b|undefined/;

describe('index.html before the script runs (AC-38)', () => {
  const html = readFileSync('index.html', 'utf8');
  const doc = new DOMParser().parseFromString(html, 'text/html');

  it('shows the name, one sentence of what the game is and "Loading the course..."', () => {
    expect(doc.querySelector('header .brand')?.textContent).toBe('Sorting Network Golf');
    const intro = doc.querySelector('#app .intro')?.textContent ?? '';
    expect(intro).toMatch(/^[A-Z][^.]*\.$/);
    expect(intro).toContain('sorting machine');
    expect(doc.querySelector('#app .loading')?.textContent).toBe('Loading the course...');
  });

  it('with JavaScript off, says "This game needs JavaScript." and hides "Loading the course..."', () => {
    // A parser with scripting off reads <noscript> as markup (the browser does the same with JavaScript off).
    const bodyNoscript = [...html.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)].map((m) => m[1]);
    expect(bodyNoscript.some((x) => /<p class="noscript">This game needs JavaScript\.<\/p>/.test(x))).toBe(true);
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toMatch(/<noscript><style>\.loading \{ display: none; \}<\/style><\/noscript>/);
    // The note sits in the app's own box, after the loading line, so the reserved height still holds the footer below it.
    expect(html.indexOf('This game needs JavaScript.')).toBeGreaterThan(html.indexOf('Loading the course...'));
    expect(html.indexOf('This game needs JavaScript.')).toBeLessThan(html.indexOf('</main>'));
  });
});

describe('an error while the screen is drawn (AC-38)', () => {
  it('a draw that throws shows "Something went wrong. Reload the page." and never the error', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = await openPage('#/hole/3');
    boom.on = true;
    await p.go('#/hole/4');
    const failure = p.$('.failure');
    expect(failure.getAttribute('role')).toBe('alert');
    expect(p.root.textContent).toBe(SOMETHING_WRONG);
    expect(p.root.textContent).not.toMatch(STACK);
    expect(p.root.innerHTML).not.toMatch(/board\.ts|TypeError/);
    // The error goes to the browser's console (jsdom has no reportError), not into the page.
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0][0])).toContain('TypeError');
    // The next draw that works brings the game back.
    boom.on = false;
    await p.go('#/hole/5');
    expect(p.text('.hole-title')).toBe('Hole 5: 6 wires');
  });

  it('the first draw, on opening the page, fails the same way and throws nothing out of mountApp', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    boom.on = true;
    const p = await openPage('#/hole/3');
    expect(p.root.textContent).toBe(SOMETHING_WRONG);
  });

  it('other routes are drawn without the board, so they still open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = await openPage('#/how');
    boom.on = true;
    expect(p.$('.how h1')).toBeTruthy();
    await p.go('#/card/v1/2-12');
    expect(p.text('h1')).toBe('Their card');
  });

  it('boot: a failure before the first draw shows the sentence; the error goes to reportError where there is one', () => {
    const root = document.createElement('main');
    const reported: unknown[] = [];
    const win = { reportError: (e: unknown) => reported.push(e) } as unknown as Window;
    const error = new Error('mount failed at main.ts:3');
    boot(root, () => {
      throw error;
    }, win);
    expect(root.textContent).toBe(SOMETHING_WRONG);
    expect(reported).toEqual([error]);
    // A mount that works leaves the root to the app.
    const ok = document.createElement('main');
    ok.textContent = 'drawn';
    boot(ok, () => {});
    expect(ok.textContent).toBe('drawn');
  });

  it('showFailure puts only the sentence in the page; report falls back to the console', () => {
    const root = document.createElement('main');
    root.append('old');
    showFailure(root);
    expect(root.querySelectorAll('*')).toHaveLength(2);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    report(window, 'x');
    expect(errors).toHaveBeenCalledWith('x');
  });
});
