// @vitest-environment jsdom
// The introduction on the main page and the About page (owner, 20 December 2026).
import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runBombe } from '../src/core/bombe';
import { buildMenu, cribPlacements } from '../src/core/crib';
import { Enigma, ROTOR_NAMES, allRotorOrders, type ReflectorName, type RotorName } from '../src/core/enigma';
import { MESSAGES } from '../src/core/challenge';
import { App, introView } from '../src/ui/app';

// jsdom has no Worker; nothing here runs the Bombe through the page.
vi.mock('../src/worker/bombe.worker?worker', () => ({ default: class { postMessage(): void {} terminate(): void {} } }));

const aboutHtml = readFileSync('about.html', 'utf8');
const about = new DOMParser().parseFromString(aboutHtml, 'text/html');
const text = (node: ParentNode | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const body = text(about.querySelector('main'));
const section = (title: string): Element => [...about.querySelectorAll('h3')].find((h) => text(h) === title)!.nextElementSibling!;
const TAB_LABELS = ['Machine', 'Attack', 'Challenge'];
const orders = allRotorOrders(ROTOR_NAMES).length;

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
    expect(about.title).toBe('About Bombe Bench');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
    const levels = [...about.querySelectorAll('h1, h2, h3, h4')].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
    expect(about.querySelector('header .title-row > h1 + hw-theme-toggle')).not.toBeNull();
    expect(about.querySelectorAll('main')).toHaveLength(1);
    expect(about.querySelector('footer')).not.toBeNull();
  });

  it('has every section the brief lists, and the "how this works" text the footer used to hold', () => {
    expect([...about.querySelectorAll('h2')].map((h) => text(h))).toEqual([
      'What it is',
      'Who it is for',
      "What's inside",
      'How to use it',
      'How the attack works',
      'Sign-in and what is stored',
      'Limits',
      'Where it came from',
    ]);
    expect([...about.querySelectorAll('h3')].map((h) => text(h))).toContain('A worked example');
    expect(body).toContain('That second fact is the crack the attack starts from.');
    expect(body).toContain('which the checking machine (here: a consistency check on the implied plugs and the other parts of the menu) then thins out');
  });

  it("gives the tabs, the search's size and the message bank as the app has them", () => {
    expect([...section(`${TAB_LABELS.length} tabs`).querySelectorAll('li > strong:first-child')].map((s) => text(s))).toEqual(TAB_LABELS.map((l) => `${l}:`));
    expect(text(section('The search'))).toContain(`${ROTOR_NAMES.length} rotors give ${orders} rotor orders, each with 17,576 positions: ${(orders * 17576).toLocaleString('en-US')} positions in all`);
    const bank = text(section(`${MESSAGES.length} challenge messages`));
    for (const m of MESSAGES) expect(bank).toContain(m.title);
  });

  it('matches the worked example to a real Bombe run: 5 stops, one passing the checking machine at II IV I, KQA', { timeout: 30_000 }, () => {
    // The Attack tab's "Load example" (src/ui/app.ts, EXAMPLE).
    const config = { rotors: ['II', 'IV', 'I'] as [RotorName, RotorName, RotorName], reflector: 'B' as ReflectorName, rings: 'AAA', positions: 'KQZ', plugboard: 'AB CD EF GH IJ KL' };
    const appSrc = readFileSync('src/ui/app.ts', 'utf8');
    expect(appSrc).toContain("config: { rotors: ['II', 'IV', 'I'] as [RotorName, RotorName, RotorName], reflector: 'B' as ReflectorName, rings: 'AAA', positions: 'KQZ', plugboard: 'AB CD EF GH IJ KL' }");
    expect(appSrc).toContain("crib: 'WETTERVORHERSAGE'");
    const example = text(section('A worked example'));
    expect(example).toContain('rotors II IV I, reflector B, rings AAA, start position KQZ and the plugs AB CD EF GH IJ KL');
    const ct = new Enigma(config).encipher('WETTERVORHERSAGEBISKAYAXNORDWESTVIER').text;
    expect(cribPlacements(ct, 'WETTERVORHERSAGE')[0].clashes).toEqual([]);
    const run = runBombe({ menu: buildMenu(ct, 'WETTERVORHERSAGE', 0), reflector: 'B' });
    expect(run.total).toBe(1054560);
    expect(example).toContain(`It tests 1,054,560 positions and leaves ${run.stopCount} stops.`);
    const checked = run.stops.filter((s) => s.checked);
    expect(checked.map((s) => `${s.rotors.join(' ')} ${s.positions}`)).toEqual(['II IV I KQA']);
  });

  it('links back to the app and to the source folder, with clear link text', () => {
    const links = [...about.querySelectorAll('a')];
    expect(links.filter((a) => a.getAttribute('href') === './').map((a) => text(a))).toEqual(
      expect.arrayContaining(['Open Bombe Bench', 'Back to Bombe Bench']),
    );
    const source = links.find((a) => a.href === 'https://github.com/pisanuw/claude-built-apps/tree/main/bombe-bench');
    expect(text(source)).toMatch(/bombe-bench folder/);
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
    new App(root);
  });

  it('comes right after the header, before the tabs’ content', () => {
    const intro = root.querySelector('section.intro')!;
    expect(intro).not.toBeNull();
    expect(intro.previousElementSibling?.matches('header.top')).toBe(true);
    expect(intro.nextElementSibling?.tagName).toBe('MAIN');
    expect(intro.getAttribute('aria-label')).toBe('Introduction');
  });

  it('says what it is, who it is for, what is inside, how to start, and that there is no sign-in', () => {
    const t = text(introView());
    expect(t).toContain('Bombe Bench is a working Enigma I');
    expect(t).toContain('together with the Turing-Welchman Bombe that broke it');
    expect(t).toContain('It is for students and instructors');
    expect(t).toContain(`Inside are ${TAB_LABELS.length} tabs: Machine (`);
    expect(t).toContain(`all ${orders} rotor orders`);
    expect(t).toContain(`Challenge (${MESSAGES.length} stock messages with hidden settings)`);
    expect(t).toContain('press Load example on the Attack tab, then Run Bombe');
    expect(t).toContain('No sign-in');
    // The buttons it names are the page's.
    for (const label of ['Load example', 'Run Bombe']) expect([...root.querySelectorAll('button')].some((b) => text(b).startsWith(label)), label).toBe(true);
  });

  it('ends with a link to the About page, and the footer points there instead of holding the details', () => {
    const last = root.querySelector('section.intro')!.lastElementChild as HTMLAnchorElement;
    expect(last.tagName).toBe('A');
    expect(last.getAttribute('href')).toBe('about.html');
    expect(text(last)).toBe('About Bombe Bench');
    const foot = root.querySelector('footer.about')!;
    expect(foot.querySelector('details')).toBeNull();
    expect(text(foot.querySelector('a[href="about.html"]'))).toBe('About Bombe Bench: how it works, and what it leaves out');
  });
});
