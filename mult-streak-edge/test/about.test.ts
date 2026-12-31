// @vitest-environment jsdom
// The introduction on the game page (src/public/index.html) and the About page (src/public/about.html).
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { applyAnswer, LOCKOUT_MS, primeFactors, WIN_STREAK, type GameState } from '../src/game.js';
import { MemoryActivityStore } from '../src/store.js';
import { NoopEmailer } from '../src/email.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'public');
const read = (f: string) => readFileSync(path.join(publicDir, f), 'utf8');
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const index = parse(read('index.html'));
const aboutHtml = read('about.html');
const about = parse(aboutHtml);
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');

describe('the introduction on the game page', () => {
  const intro = index.querySelector('main #intro');

  it('sits in the card, under the line that names the goal', () => {
    expect(intro).not.toBeNull();
    expect(intro!.previousElementSibling?.id).toBe('sub');
  });

  it('says what it is, who it is for, what is inside, how to start and that no sign-in is needed', () => {
    const t = text(intro);
    expect(t).toContain('for anyone who wants to practise');
    expect(t).toContain('× Multiplication (two numbers from 10 to 999)');
    expect(t).toContain('÷ Factoring (break a number from 1,000 to 1,000,000 into its primes)');
    expect(t).toContain(`Ten right in a row wins a crown, and the game then rests for ${LOCKOUT_MS / 3_600_000} hours`);
    expect(WIN_STREAK).toBe(10);
    expect(t).toContain('No sign-in');
  });

  it('ends with a link to the About page', () => {
    const last = intro!.querySelector('a:last-child')!;
    expect(last.textContent).toBe('About Mult Streak');
    expect(last.getAttribute('href')).toBe('about.html');
  });
});

describe('the About page', () => {
  it('is served next to the game page, with relative links', async () => {
    const app = createApp({ store: new MemoryActivityStore(), emailer: new NoopEmailer(), cookieSecret: 's', publicDir });
    const res = await request(app).get('/about.html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>About Mult Streak</title>');
    // Every link on both pages is relative, so it stays inside the mount.
    for (const doc of [index, about]) {
      for (const a of doc.querySelectorAll('a')) expect(a.getAttribute('href')).not.toMatch(/^\//);
    }
  });

  it('has its own title and one h1', () => {
    expect(about.title).toBe('About Mult Streak');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
  });

  it('has the sections a new visitor needs, in heading order', () => {
    const h2 = [...about.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2).toEqual(['What it is', 'Who it is for', "What's inside", 'How to use it', 'Sign-in and what is stored', 'Limits', 'Where it came from']);
    const levels = [...about.querySelectorAll('h1, h2, h3')].map((h) => Number(h.tagName[1]));
    levels.forEach((l, i) => i > 0 && expect(l - levels[i - 1]).toBeLessThanOrEqual(1));
  });

  it('works the example the way the game does', () => {
    const t = text(about.querySelector('#how')!.parentElement);
    expect(primeFactors(2431)).toEqual([11, 13, 17]);
    expect(t).toContain('2431 = 11 × 13 × 17');
    const state: GameState = { v: 2, id: 'x', streak: 3, lockoutUntil: 0, mode: 'factor', problem: { type: 'factor', n: 2431 } };
    // The next problem is drawn from this rng, and it makes 11 × 13 × 17 again (a constant rng could draw forever).
    const cycle = [0.25, 0.16, 0.2, 0.24];
    let i = -1;
    const rng = () => cycle[(i = (i + 1) % cycle.length)];
    for (const answer of ['11 × 13 × 17', '11*13*17', '11 x 13 x 17', '17 11 13']) {
      i = -1;
      expect(applyAnswer(state, answer, 0, rng).outcome).toBe('correct');
    }
    i = -1;
    const wrong = applyAnswer(state, '11 × 221', 0, rng);
    expect(wrong.outcome).toBe('wrong');
    expect(wrong.state.streak).toBe(0);
  });

  it('has landmarks and links back to the game and to the source folder', () => {
    expect(about.querySelector('header')).not.toBeNull();
    expect(about.querySelector('main')).not.toBeNull();
    expect(about.querySelector('footer a')?.getAttribute('href')).toBe('./');
    const hrefs = [...about.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://github.com/pisanuw/claude-built-apps/tree/main/mult-streak-edge');
    // The hub copy shares its Render service with other apps (backend-hub/deploy/target.yml).
    expect(text(about.querySelector('#origin')!.parentElement)).toContain("on HintWise's shared server on Render");
  });
});

describe('the About page in both themes', () => {
  it('uses the game page colours, light and dark', () => {
    const indexHtml = read('index.html');
    const tokens = (html: string, re: RegExp) =>
      Object.fromEntries([...(html.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
    for (const re of [/:root\s*\{([^}]*)\}/, /:root\[data-theme="dark"\]\s*\{([^}]*)\}/, /:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/]) {
      const mine = tokens(aboutHtml, re);
      const main = tokens(indexHtml, re);
      expect(Object.keys(mine).length).toBeGreaterThan(5);
      for (const [k, v] of Object.entries(mine)) expect(main[k]).toBe(v);
    }
    expect(about.querySelector('header hw-theme-toggle')).not.toBeNull();
  });
});
