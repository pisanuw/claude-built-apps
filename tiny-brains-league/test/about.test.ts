// @vitest-environment jsdom
// The introduction on the main page and the About page (owner, 20 December 2026).
import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import samples from '../src/data/sample-brains.json';
import { HOUSE_BOTS, brainBot } from '../src/core/bots';
import { efficiencyBoard, runLadder } from '../src/core/ladder';
import { DEFAULT_BUDGET, compileBrain, validateBrain, type BrainFile } from '../src/core/net';
import { RANDOM_TARGET, SCRIPTED_TARGET } from '../src/core/milestones';
import { introView, mountApp } from '../src/ui/app';

// The app starts Web Workers, which jsdom does not have; nothing here runs one.
vi.stubGlobal('Worker', class { postMessage(): void {} terminate(): void {} });

const aboutHtml = readFileSync('about.html', 'utf8');
const about = new DOMParser().parseFromString(aboutHtml, 'text/html');
const text = (node: ParentNode | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const body = text(about.querySelector('main'));
const brains = samples as unknown as BrainFile[];
const TAB_LABELS = ['Train', 'Brains', 'Ladder', 'Replay', 'Guide'];
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const section = (title: string): Element => [...about.querySelectorAll('h3')].find((h) => text(h) === title)!.nextElementSibling!;

describe('the About page', () => {
  it('is built as its own page next to index.html, so /about.html loads directly and on refresh', () => {
    // Read as text: importing Vite under jsdom breaks esbuild. The build gate makes dist/about.html.
    const config = readFileSync('vite.config.ts', 'utf8');
    expect(config).toMatch(/main: fileURLToPath\(new URL\('\.\/index\.html', import\.meta\.url\)\)/);
    expect(config).toMatch(/about: fileURLToPath\(new URL\('\.\/about\.html', import\.meta\.url\)\)/);
    expect(existsSync('about.html')).toBe(true);
    expect(aboutHtml).toMatch(/<script type="module" src="\.\/src\/ui\/about\.ts"><\/script>/);
    expect(readFileSync('src/ui/about.ts', 'utf8')).toMatch(/import '\.\.\/lib\/hw-theme\.js';\s*import '\.\/styles\.css';/);
  });

  it('has its own title, one h1, headings in order, and the landmarks', () => {
    expect(about.title).toBe('About Tiny Brains League');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
    const levels = [...about.querySelectorAll('h1, h2, h3, h4')].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
    expect(about.querySelector('header .title-row > h1 + hw-theme-toggle')).not.toBeNull();
    expect(about.querySelectorAll('main')).toHaveLength(1);
    expect(about.querySelector('footer')).not.toBeNull();
  });

  it('has every section the brief lists', () => {
    expect([...about.querySelectorAll('h2')].map((h) => text(h))).toEqual([
      'What it is',
      'Who it is for',
      "What's inside",
      'How to use it',
      'Sign-in and what is stored',
      'Limits',
      'Where it came from',
    ]);
    expect([...about.querySelectorAll('h3')].map((h) => text(h))).toContain('A worked example');
  });

  it("gives the counts, names and numbers as the app's code has them", () => {
    expect(body).toContain(`${DEFAULT_BUDGET.toLocaleString('en-US')} weights and biases`);
    // The efficiency board's measure (src/core/ladder.ts, efficiency): Elo above Random per 1,000 parameters.
    expect(body).toContain("by rating above Random's 1000 per 1,000 parameters");
    expect(about.querySelector('meta[name="description"]')!.getAttribute('content')).toContain('Elo above Random per 1,000 parameters');
    expect(text(about.querySelector('h3'))).toBe(`${TAB_LABELS.length} tabs`);
    expect([...section(`${TAB_LABELS.length} tabs`).querySelectorAll('li > strong:first-child')].map((s) => text(s))).toEqual(TAB_LABELS.map((l) => `${l}:`));
    expect([...section(`${HOUSE_BOTS.length} house bots`).querySelectorAll('li > strong')].map((s) => text(s))).toEqual(HOUSE_BOTS.map((b) => `${b.name}:`));
    const rows = [...section(`${brains.length} sample brains`).querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => text(td)));
    expect(rows).toEqual(
      brains.map((b) => [b.name, String(b.layers[0].bias.length), validateBrain(b).params.toLocaleString('en-US'), pct(b.meta!.vsRandom as number), pct(b.meta!.vsScripted as number)]),
    );
    expect(body).toContain(`score at least ${pct(RANDOM_TARGET)} over 32 games`);
    expect(body).toContain(`score more than ${pct(SCRIPTED_TARGET)} over the same 32 games`);
  });

  it("matches the worked example to a real run of the default ladder (8 openings, the samples and the house bots)", { timeout: 30_000 }, () => {
    const bots = [...HOUSE_BOTS, ...brains.map((f) => brainBot(`sample:${f.name}`, f.name, compileBrain(f)))];
    const result = runLadder(bots, { openings: 8 });
    const elo = (name: string): number => Math.round(result.standings.find((s) => s.name === name)!.elo);
    const example = text(section('A worked example'));
    expect(example).toContain('8 openings per pair (16 games)');
    // "about 1380" and "about 1310": within 10 of the run, and Starter-48 level with Scripted.
    expect(Math.abs(elo('Starter-48') - 1380)).toBeLessThanOrEqual(10);
    expect(Math.abs(elo('Pocket-12') - 1310)).toBeLessThanOrEqual(10);
    expect(Math.abs(elo('Starter-48') - elo('Scripted'))).toBeLessThanOrEqual(5);
    expect(elo('Random')).toBe(1000);
    expect(Math.abs(elo('Starter-48') - elo('Pocket-12') - 70)).toBeLessThanOrEqual(10);
    expect(efficiencyBoard(result.standings)[0].name).toBe('Pocket-12');
    const pair = result.pairs.find((p) => [p.a, p.b].sort().join() === 'sample:Pocket-12,sample:Starter-48')!;
    const pocketScore = pair.a === 'sample:Pocket-12' ? pair.scoreA : pair.games.length - pair.scoreA;
    expect(pocketScore).toBeGreaterThan(0);
  });

  it('says what is stored, under the keys the app uses', () => {
    const stateSrc = readFileSync('src/ui/state.ts', 'utf8');
    for (const key of ['tbl:brains:v1', 'tbl:runs:v1']) {
      expect(body).toContain(key);
      expect(stateSrc).toContain(`'${key}'`);
    }
  });

  it('links back to the app and to the source folder, with clear link text', () => {
    const links = [...about.querySelectorAll('a')];
    expect(links.filter((a) => a.getAttribute('href') === './').map((a) => text(a))).toEqual(
      expect.arrayContaining(['Open Tiny Brains League', 'Back to Tiny Brains League']),
    );
    const source = links.find((a) => a.href === 'https://github.com/pisanuw/claude-built-apps/tree/main/tiny-brains-league');
    expect(text(source)).toMatch(/tiny-brains-league folder/);
    for (const a of links) expect(text(a).length).toBeGreaterThan(3);
  });
});

describe('the introduction on the main page', () => {
  let root: HTMLElement;
  beforeEach(() => {
    localStorage.clear();
    history.replaceState(null, '', '/');
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    mountApp(root);
  });

  it('sits in the header, after the title row and before the tabs', () => {
    const intro = root.querySelector('header.site-header > section.intro')!;
    expect(intro).not.toBeNull();
    expect(intro.previousElementSibling?.classList.contains('title-row')).toBe(true);
    expect(intro.nextElementSibling?.tagName).toBe('NAV');
    expect(intro.getAttribute('aria-label')).toBe('Introduction');
  });

  it('says what it is, who it is for, what is inside, how to start, and that there is no sign-in', () => {
    const t = text(introView());
    expect(t).toContain('Tiny Brains League is a class assignment for a machine learning course');
    expect(t).toContain(`within a budget of ${DEFAULT_BUDGET.toLocaleString('en-US')} weights`);
    expect(t).toContain('It is for instructors and students');
    expect(t).toContain(`Inside: ${TAB_LABELS.length} tabs (${TAB_LABELS.join(', ')}), ${HOUSE_BOTS.length} house bots to play against and ${brains.length} sample brains.`);
    expect(t).toContain('press Run ladder on the Ladder tab');
    expect(t).toContain('No sign-in');
  });

  it('ends with a link to the About page, on every tab', () => {
    for (const label of TAB_LABELS) {
      [...root.querySelectorAll<HTMLButtonElement>('nav button')].find((b) => text(b) === label)!.click();
      const last = root.querySelector('header section.intro')!.lastElementChild as HTMLAnchorElement;
      expect(last.tagName).toBe('A');
      expect(last.getAttribute('href')).toBe('about.html');
      expect(text(last)).toBe('About Tiny Brains League');
    }
  });
});
