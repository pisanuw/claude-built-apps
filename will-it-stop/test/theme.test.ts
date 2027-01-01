// @vitest-environment jsdom
/**
 * AC-21: the light and dark switch, copied unchanged from platform/src/theme/ (its README's test, adapted), the
 * palette's contrast in both themes, and no colour outside the token blocks. e2e/m1a.spec.ts checks the switch, the
 * device setting and the reload in a real browser.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DAY_ONE } from '../src/core/day';
import { mountApp } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);
const SOURCE = '../platform/src/theme/';
// In this repository: compared with the platform's files, so a platform change fails here until the copy follows. In
// the pisan-labs mirror (this folder alone), the platform's values on 2026-12-28 (R6.1-2).
const MONOREPO = existsSync(`${SOURCE}hw-theme.js`);
const HW_THEME_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : '8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c';
const HW_THEME_DTS_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}hw-theme.d.ts`), 'hex') : 'f2ce3d055e33bb98a092eddfce3dd1ce6e89190d416e8c94889377f2a4c8ab27';
const THEME_INIT_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}theme-init.js`), 'base64') : 'GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk=';
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('AC-21 the light and dark mode switch', () => {
  it('hw-theme.js and its types are the platform copies, unchanged (sha256)', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
    expect(sha(readFileSync('src/lib/hw-theme.d.ts'), 'hex')).toBe(HW_THEME_DTS_SHA256);
  });

  it('the head snippet is first in the head, before any stylesheet, unchanged', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const m = head.match(/<script>([^<]*hw-theme[^<]*)<\/script>/);
    expect(m).not.toBeNull();
    expect(sha(m![1], 'base64')).toBe(THEME_INIT_SHA256);
    expect(head.indexOf(m![0])).toBeLessThan(head.indexOf('<meta'));
    expect(head.indexOf(m![0])).toBeLessThan(head.indexOf('<style'));
  });

  it('the stylesheet is imported as a file after the switch, not added by the script', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main.indexOf("import './lib/hw-theme.js';")).toBeGreaterThanOrEqual(0);
    expect(main.indexOf("import './lib/hw-theme.js'")).toBeLessThan(main.indexOf("import './styles.css'"));
    expect(main).not.toMatch(/createElement\(\s*['"]style['"]/);
  });

  describe('the palette', () => {
    const block = (re: RegExp) => css.match(re)?.[1] ?? '';
    const tokens = (text: string): Record<string, string> => Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
    const light = tokens(block(/:root\s*\{([^}]*)\}/));
    const darkAttr = block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
    const darkMedia = block(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/);
    const dark = tokens(darkAttr);
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };

    it('the two dark blocks are the same, and every token has a light and a dark value', () => {
      expect(darkMedia.replace(/\s+/g, ' ').trim()).toBe(darkAttr.replace(/\s+/g, ' ').trim());
      expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    });

    it('meets contrast in both themes', () => {
      const pairs: [string, string, number][] = [
        ['--text', '--bg', 4.5],
        ['--text', '--surface', 4.5],
        ['--muted', '--bg', 4.5],
        ['--muted', '--surface', 4.5],
        ['--accent', '--bg', 4.5],
        ['--accent', '--surface', 4.5],
        ['--on-accent', '--accent', 4.5],
        ['--right', '--surface', 4.5],
        ['--wrong', '--surface', 4.5],
        ['--wrong', '--bg', 4.5],
        ['--field-border', '--bg', 3],
        ['--focus', '--bg', 3],
        ['--focus', '--surface', 3],
        ['--jar-red', '--surface', 3],
        ['--jar-blue', '--surface', 3],
        ['--jar-gold', '--surface', 3],
        ['--jar-red', '--bg', 3],
        ['--jar-blue', '--bg', 3],
        ['--jar-gold', '--bg', 3],
        // The program's words in their jar's colour, and the table: its text, controls, chips and counters.
        ['--jar-red', '--surface', 4.5],
        ['--jar-blue', '--surface', 4.5],
        ['--jar-gold', '--surface', 4.5],
        ['--text', '--accent-soft', 4.5],
        ['--field-border', '--surface', 3],
        ['--table-ink', '--table', 4.5],
        ['--table-ink', '--glass', 4.5],
        ['--table-ink', '--surface', 4.5],
        ['--table-muted', '--table', 4.5],
        ['--table-line', '--table', 3],
        ['--table-line', '--glass', 3],
        ['--table-line', '--surface', 3],
        ['--accent', '--table', 4.5],
        ['--focus', '--table', 3],
        ['--counter-red', '--glass', 3],
        ['--counter-blue', '--glass', 3],
        ['--counter-gold', '--glass', 3],
        ['--counter-red', '--table', 3],
        ['--counter-blue', '--table', 3],
        ['--counter-gold', '--table', 3],
        // Small print and marks on the soft green of a notice and of the check's marked turn, and on the page.
        ['--muted', '--accent-soft', 4.5],
        ['--accent', '--accent-soft', 4.5],
        ['--right', '--bg', 4.5],
      ];
      for (const [theme, t] of [['light', light], ['dark', { ...light, ...dark }]] as const)
        for (const [fg, bg, min] of pairs) expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
    });

    it('writes no colour outside the token blocks', () => {
      const rest = css
        .replace(/@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[^}]*\}\s*\}/g, '')
        .replace(/@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{[^}]*\}\s*\}/g, '')
        .replace(/:root\s*\{[^}]*\}/g, '');
      expect(rest).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
      expect(rest).not.toMatch(/data-theme|prefers-color-scheme/);
    });

    it('prints with the light set and without the switch', () => {
      expect(css).toMatch(/@media print\s*\{\s*hw-theme-toggle\s*\{\s*display:\s*none\s*!important;\s*\}\s*\}/);
    });
  });

  describe('in the page', () => {
    beforeAll(async () => {
      await import('../src/lib/hw-theme.js');
      document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
      mountApp(document.getElementById('app')!, { now: () => DAY_ONE, store: { get: () => null, set: () => undefined } });
    });

    it('the header has the name, the menu, then the button and the sign-in controls; a click switches the page and is remembered', () => {
      const header = document.querySelector('header')!;
      const toggle = header.querySelector('hw-theme-toggle')!;
      expect(header.firstElementChild?.tagName).toBe('H1');
      expect(toggle.previousElementSibling?.tagName).toBe('NAV');
      // Since milestone 5 the sign-in controls follow the switch, at the right of the bar (AC-39).
      expect(toggle.nextElementSibling?.id).toBe('signin');
      expect(header.lastElementChild?.id).toBe('signin');
      const button = toggle.shadowRoot!.querySelector('button')!;
      const before = document.documentElement.dataset.theme;
      button.click();
      const after = document.documentElement.dataset.theme;
      expect(after).not.toBe(before);
      expect(localStorage.getItem('hw-theme')).toBe(after);
      expect(button.getAttribute('aria-label')).toBe(after === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      button.click();
      expect(document.documentElement.dataset.theme).toBe(before);
    });
  });
});
