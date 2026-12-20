// @vitest-environment jsdom
// The introduction on the main page and the About page (owner, 20 December 2026).
import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { STAR_THRESHOLDS, grade, hints } from '../src/core/grade';
import { LEVELS } from '../src/core/levels';
import { introView, mountApp } from '../src/ui/app';

const aboutHtml = readFileSync('about.html', 'utf8');
const about = new DOMParser().parseFromString(aboutHtml, 'text/html');
const text = (node: ParentNode | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const body = text(about.querySelector('main'));
const section = (title: string): Element => [...about.querySelectorAll('h3')].find((h) => text(h) === title)!.nextElementSibling!;
const TAB_LABELS = ['Puzzles', 'The machine', 'Grading'];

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
    expect(about.title).toBe('About GPU Parallel Puzzler');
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

  it('lists every level by name, in order, as the app has them', () => {
    expect(text(about.querySelector('h3'))).toBe(`${LEVELS.length} levels`);
    const rows = [...section(`${LEVELS.length} levels`).querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => text(td)));
    expect(rows.map((r) => [r[0], r[1]])).toEqual(LEVELS.map((l, i) => [String(i + 1), l.title]));
  });

  it('gives the star rules and the tabs as the app has them', () => {
    expect(text(section('Stars'))).toContain(`up to 3 stars, ${LEVELS.length * 3} in all`);
    expect(text(section('Stars'))).toContain(`within ${STAR_THRESHOLDS.two} times par, 3 for a time within ${STAR_THRESHOLDS.three} times par`);
    expect([...section(`${TAB_LABELS.length} tabs`).querySelectorAll('li > strong')].map((s) => text(s))).toEqual(TAB_LABELS.map((l) => `${l}:`));
  });

  it("matches the worked example to the simulator: level 1's starter earns nothing, the fix earns 3 stars", () => {
    const level = LEVELS[0];
    const example = text(section('A worked example'));
    expect(example).toContain(`"${level.title}"`);
    expect(about.querySelector('pre[aria-label="The starter kernel of level 1"]')!.textContent).toBe(level.starter.trimEnd());
    expect(level.starterLaunch).toEqual({ grid: 1, block: 256 });
    const starter = grade(level, level.starter, level.starterLaunch);
    expect(starter.stars).toBe(0);
    expect(hints(level, starter, level.starterLaunch)[0].title).toMatch(/never written/);
    const fixed = 'let i = blockIdx.x * blockDim.x + threadIdx.x;\nout[i] = 2 * a[i];\n';
    expect(text(about.querySelector('main'))).toContain('let i = blockIdx.x * blockDim.x + threadIdx.x;');
    const g = grade(level, fixed, { grid: 4, block: 256 });
    expect(g.correct).toBe(true);
    expect(g.stars).toBe(3);
  });

  it('says what is stored, under the keys the app uses', () => {
    const src = readFileSync('src/ui/store.ts', 'utf8') + readFileSync('src/ui/puzzleView.ts', 'utf8');
    for (const key of ['gpu-parallel-puzzler:v1', 'gpu-parallel-puzzler:name', 'gpu-parallel-puzzler:current']) {
      expect(body).toContain(key);
      expect(src).toContain(`'${key}'`);
    }
    // The Grading tab's button that erases progress, under its "Start over" heading.
    const grading = readFileSync('src/ui/instructorView.ts', 'utf8');
    expect(grading).toMatch(/h\('h3', \{\}, 'Start over'\),\s*h\('button'[^\n]*'Erase my progress'\)/);
    expect(body).toContain('Erase my progress (under Start over on the Grading tab) clears your progress');
  });

  it('links back to the app and to the source folder, with clear link text', () => {
    const links = [...about.querySelectorAll('a')];
    expect(links.filter((a) => a.getAttribute('href') === './').map((a) => text(a))).toEqual(
      expect.arrayContaining(['Open the puzzles', 'Back to GPU Parallel Puzzler']),
    );
    const source = links.find((a) => a.href === 'https://github.com/pisanuw/claude-built-apps/tree/main/gpu-parallel-puzzler');
    expect(text(source)).toMatch(/gpu-parallel-puzzler folder/);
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
    expect(t).toContain(`GPU Parallel Puzzler teaches how a GPU runs code in parallel, in ${LEVELS.length} puzzle levels on a simulated GPU.`);
    expect(t).toContain('CUDA-style kernel, written in a simple C-like language');
    expect(t).toContain(`up to 3 stars a level (${LEVELS.length * 3} in all)`);
    expect(t).toContain('It is for students learning parallel programming or GPU architecture, and their instructors');
    expect(t).toContain('Start with level 1 on the Puzzles tab.');
    expect(t).toContain('No sign-in');
  });

  it('ends with a link to the About page, on every tab', () => {
    for (const label of TAB_LABELS) {
      [...root.querySelectorAll<HTMLButtonElement>('header nav button')].find((b) => text(b) === label)!.click();
      const last = root.querySelector('header section.intro')!.lastElementChild as HTMLAnchorElement;
      expect(last.tagName).toBe('A');
      expect(last.getAttribute('href')).toBe('about.html');
      expect(text(last)).toBe('About GPU Parallel Puzzler');
    }
  });
});
