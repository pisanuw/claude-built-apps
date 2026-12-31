// @vitest-environment jsdom
// The introduction on the main page and the About page (owner, 20 December 2026).
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import rawSchedule from '../src/data/schedule.json';
import { validateSchedule } from '../src/core/schedule';

const data = validateSchedule(rawSchedule);
const aboutHtml = readFileSync('about.html', 'utf8');
const about = new DOMParser().parseFromString(aboutHtml, 'text/html');
const text = (node: ParentNode | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('the About page', () => {
  it('is built as its own page next to index.html, so /about.html loads directly and on refresh', () => {
    // vite.config.ts is read as text: importing Vite under jsdom breaks esbuild. The build gate makes dist/about.html.
    const config = readFileSync('vite.config.ts', 'utf8');
    expect(config).toMatch(/main: fileURLToPath\(new URL\('\.\/index\.html', import\.meta\.url\)\)/);
    expect(config).toMatch(/about: fileURLToPath\(new URL\('\.\/about\.html', import\.meta\.url\)\)/);
    expect(existsSync('about.html')).toBe(true);
  });

  it('has its own title, one h1, and headings in order', () => {
    expect(about.title).toBe('About Summit Navigator');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
    const levels = [...about.querySelectorAll('h1, h2, h3, h4')].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
  });

  it('has a header, a main and a footer, and the theme switch in the title row', () => {
    expect(about.querySelector('header h1')).not.toBeNull();
    expect(about.querySelectorAll('main')).toHaveLength(1);
    expect(about.querySelector('footer')).not.toBeNull();
    expect(about.querySelector('header .title-row > h1 + hw-theme-toggle')).not.toBeNull();
    expect(aboutHtml).toMatch(/<script type="module" src="\.\/src\/ui\/about\.ts"><\/script>/);
    expect(readFileSync('src/ui/about.ts', 'utf8')).toMatch(/import '\.\.\/lib\/hw-theme\.js';\s*import '\.\.\/style\.css';/);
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
    expect(text(about.querySelector('main h3:nth-of-type(1)'))).toBe('The program');
    expect([...about.querySelectorAll('h3')].map((h) => text(h))).toContain('A worked example');
  });

  it('says plainly, first, that the event is over', () => {
    const first = about.querySelector('main > *');
    expect(text(first)).toMatch(/^The event is over\. .*30 August to Wednesday 2 September 2026/);
  });

  it("gives the program's counts and names as the bundled schedule has them", () => {
    const body = text(about.querySelector('main'));
    expect(body).toContain(`${data.days.length} days:`);
    expect(body).toContain(`${data.sessions.length} program items:`);
    expect(body).toContain(`${data.tracks.length} tracks:`);
    for (const t of data.tracks) expect(body).toContain(t.name);
    const kinds = (k: string): number => data.sessions.filter((s) => s.kind === k).length;
    expect(body).toContain(`${kinds('keynote')} plenary talks`);
    expect(body).toContain(`${kinds('panel')} panels, ${kinds('talks')} talk sessions, ${kinds('workshop')} workshops, ${kinds('papers')} paper sessions, ${kinds('social')} social events and ${kinds('break')} breaks`);
    expect(body).toContain(`${data.sessions.filter((s) => s.invitationOnly).length} items (the Doctoral Consortium) are marked invitation only`);
  });

  it("names the worked example's sessions as the schedule has them", () => {
    const example = text(about.querySelector('h3 + p + ol'));
    for (const title of ['Keynote: Beyond Autoregression', 'Fireside Chat: AI and the Transformation of Work', 'AI for Software Development: The Agentic Turn']) {
      expect(example).toContain(title);
      expect(data.sessions.some((s) => s.day === '2026-08-31' && s.title.startsWith(title))).toBe(true);
    }
  });

  it('links back to the app and to the source folder, with clear link text', () => {
    const links = [...about.querySelectorAll('a')];
    expect(links.filter((a) => a.getAttribute('href') === './').map((a) => text(a))).toEqual(
      expect.arrayContaining(['Open the schedule', 'Back to Summit Navigator']),
    );
    const source = links.find((a) => a.href === 'https://github.com/pisanuw/claude-built-apps/tree/main/summit-navigator');
    expect(text(source!)).toMatch(/summit-navigator folder/);
    for (const a of links) expect(text(a).length).toBeGreaterThan(3);
  });

  it('says what is stored, under the key the app uses', () => {
    expect(text(about.querySelector('main'))).toContain('summit-navigator:starred:v1');
    expect(readFileSync('src/core/stars.ts', 'utf8')).toContain("'summit-navigator:starred:v1'");
  });
});

describe('the introduction on the main page', () => {
  const root = (): HTMLElement => document.getElementById('app')!;
  beforeAll(async () => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app" class="app"></div>';
    await import('../src/main');
  });

  it('comes right after the header, before the day tabs and the list', () => {
    const intro = root().querySelector('section.intro')!;
    expect(intro).not.toBeNull();
    expect(intro.previousElementSibling?.matches('header.hdr')).toBe(true);
    expect(intro.nextElementSibling?.matches('nav.sticky')).toBe(true);
    expect(intro.getAttribute('aria-label')).toBe('Introduction');
  });

  it('says what it is, that the event is over, what is inside, how to start, and that there is no sign-in', () => {
    const t = text(root().querySelector('section.intro'));
    expect(t).toContain('Summit Navigator is a phone-friendly program for the ACM AI Leadership Summit 2026');
    expect(t).toContain('The summit is over: it ran from 30 August to 2 September 2026.');
    expect(t).toContain(`${data.sessions.length} program items over ${data.days.length} days in ${data.tracks.length} tracks`);
    expect(t).toContain('star (☆) sessions');
    expect(t).toContain('No sign-in');
    const sentences = t.split(/(?<=[.:])\s+(?=[A-Z])/).length;
    expect(sentences).toBeLessThanOrEqual(9);
  });

  it('ends with a link to the About page', () => {
    const last = root().querySelector('section.intro')!.lastElementChild as HTMLAnchorElement;
    expect(last.tagName).toBe('A');
    expect(last.getAttribute('href')).toBe('about.html');
    expect(text(last)).toBe('About Summit Navigator');
  });

  it('links the About page from the footer too', () => {
    const a = root().querySelector<HTMLAnchorElement>('footer.foot a[href="about.html"]');
    expect(text(a)).toBe('About Summit Navigator');
  });
});
