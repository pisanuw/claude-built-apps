// @vitest-environment jsdom
// The introduction on the main page and the About page (owner, 20 December 2026).
import { beforeAll, describe, expect, it } from 'vitest';
import aboutHtml from '../about.html?raw';
import viteConfigText from '../vite.config.ts?raw';
import aboutEntry from '../src/ui/about.ts?raw';
import { bundledSets } from '../src/data/sets';
import { STORAGE_KEY } from '../src/core/store';
import { App, renderIntro } from '../src/ui/app';

const about = new DOMParser().parseFromString(aboutHtml, 'text/html');
const text = (node: ParentNode | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const total = bundledSets.reduce((n, s) => n + s.shortcuts.length, 0);

describe('the About page', () => {
  it('is built as its own page next to index.html, so /about.html loads directly and on refresh', () => {
    // Read as text: importing Vite under jsdom breaks esbuild. The build gate makes dist/about.html.
    expect(viteConfigText).toMatch(/input: \{\s*main: 'index\.html',\s*about: 'about\.html',\s*\}/);
    expect(aboutHtml).toMatch(/<script type="module" src="\.\/src\/ui\/about\.ts"><\/script>/);
    expect(aboutEntry).toMatch(/^import '\.\/styles\.css';$/m);
  });

  it('has its own title, one h1, and headings in order', () => {
    expect(about.title).toBe('About Shortcut Sprint');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
    const levels = [...about.querySelectorAll('h1, h2, h3, h4')].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
  });

  it('has a header, a main and a footer', () => {
    expect(about.querySelector('header h1')).not.toBeNull();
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

  it('lists every bundled set with its count, as the app has them', () => {
    expect(text(about.querySelector('h3'))).toBe(`${bundledSets.length} ready-made sets, ${total} shortcuts`);
    const rows = [...about.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => text(td)));
    expect(rows).toEqual(bundledSets.map((s) => [s.name, String(s.shortcuts.length)]));
  });

  it("uses the worked example's tasks and combos as the VS Code set has them", () => {
    const [first, second] = bundledSets[0].shortcuts;
    expect(bundledSets[0].name).toBe('VS Code essentials');
    expect([first.task, first.combo]).toEqual(['Open the Command Palette', 'Ctrl+Shift+P']);
    expect([second.task, second.combo]).toEqual(['Quick Open a file by name', 'Ctrl+P']);
    const example = text([...about.querySelectorAll('h3')].find((h) => text(h) === 'A worked example')!.nextElementSibling);
    expect(example).toContain(`"${first.task}"`);
    expect(example).toContain(`"${second.task}"`);
    expect(example).toContain(`Press ${first.combo} `);
    expect(example).toContain(`the answer, ${second.combo}, is shown`);
  });

  it('says what is stored, under the key the app uses', () => {
    expect(text(about.querySelector('main'))).toContain(STORAGE_KEY);
  });

  it('links back to the app and to the source folder, with clear link text', () => {
    const links = [...about.querySelectorAll('a')];
    expect(links.filter((a) => a.getAttribute('href') === './').map((a) => text(a))).toEqual(
      expect.arrayContaining(['Start practising', 'Back to Shortcut Sprint']),
    );
    const source = links.find((a) => a.href === 'https://github.com/pisanuw/claude-built-apps/tree/main/shortcut-sprint');
    expect(text(source!)).toMatch(/shortcut-sprint folder/);
    for (const a of links) expect(text(a).length).toBeGreaterThan(3);
  });
});

describe('the introduction on the main page', () => {
  let root: HTMLElement;
  beforeAll(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    new App(root);
  });

  it('comes right after the header, before the tabs and the practice card', () => {
    const intro = root.querySelector('section.intro')!;
    expect(intro).not.toBeNull();
    expect(intro.previousElementSibling?.matches('header.top')).toBe(true);
    expect(intro.nextElementSibling?.matches('nav.tabs')).toBe(true);
    expect(root.querySelector('section.intro ~ .panel .prompt-card')).not.toBeNull();
  });

  it('says what it is, who it is for, what is inside, how to start, and that there is no sign-in', () => {
    const t = text(renderIntro());
    expect(t).toContain('Shortcut Sprint teaches keyboard shortcuts by spaced repetition.');
    expect(t).toContain('For anyone who wants to work faster in their tools');
    expect(t).toContain(`${bundledSets.length} ready-made sets with ${total} shortcuts in all`);
    expect(t).toContain('Pick a set under Sets, then press Start session.');
    expect(t).toContain('No sign-in');
    for (const tool of ['VS Code', 'Chrome DevTools', 'Figma', 'Vim', 'Emacs', 'Excel', 'Visio', 'Word', 'Acrobat Reader']) {
      expect(bundledSets.some((s) => s.name.startsWith(tool))).toBe(true);
      expect(t).toContain(tool);
    }
  });

  it('ends with a link to the About page', () => {
    const last = root.querySelector('section.intro')!.lastElementChild as HTMLAnchorElement;
    expect(last.tagName).toBe('A');
    expect(last.getAttribute('href')).toBe('about.html');
    expect(text(last)).toBe('About Shortcut Sprint');
  });

  it('shows on the Practice tab only, while the footer links the About page on every tab', () => {
    for (const label of ['Stats', 'Sets', 'Practice']) {
      const tab = [...root.querySelectorAll<HTMLButtonElement>('nav.tabs button')].find((b) => text(b) === label)!;
      tab.click();
      expect(root.querySelectorAll('section.intro')).toHaveLength(label === 'Practice' ? 1 : 0);
      expect(text(root.querySelector('footer.foot a[href="about.html"]'))).toBe('About Shortcut Sprint');
    }
  });
});
