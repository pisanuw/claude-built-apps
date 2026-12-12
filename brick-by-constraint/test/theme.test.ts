// @vitest-environment jsdom
/**
 * AC-15: the light and dark mode switch, from platform/src/theme/README.md
 * ("The test an app copies"): both copies pinned, the head snippet first in
 * <head>, the switch at the right of the header before the sign-in controls,
 * the tokens on :root with the two dark blocks under `screen` queries and the
 * same, the switch hidden in print, and the contrast of the palette in both
 * themes, including the layer view's brick outline and dimmed layer against
 * the canvas (AC-12). The first visit, a click, the remembered choice and
 * blocked storage are Playwright steps (e2e/theme.spec.ts).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mountApp } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);
// In this repository: compare with the source, so a platform change fails here until the copy is updated.
// In a mirror without platform/, the values of platform/src/theme/README.md ("The values") on 2026-12-11.
const SOURCE = '../platform/src/theme/';
const MONOREPO = existsSync(`${SOURCE}hw-theme.js`);
const HW_THEME_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : '8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c';
const THEME_INIT_CSP = MONOREPO ? `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'` : "'sha256-GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk='";
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('AC-15: the light and dark mode switch', () => {
  it('hw-theme.js and hw-theme.d.ts are the platform copies, unchanged', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
    if (MONOREPO) expect(readFileSync('src/lib/hw-theme.d.ts', 'utf8')).toBe(readFileSync(`${SOURCE}hw-theme.d.ts`, 'utf8'));
  });

  it('the head snippet is the first element in <head>, unchanged, before any stylesheet', () => {
    const head = html.slice(html.indexOf('<head>') + 6, html.indexOf('</head>'));
    const firstTag = head.replace(/<!--[\s\S]*?-->/g, '').trim();
    expect(firstTag.startsWith('<script>')).toBe(true);
    const m = head.match(/<script>([^<]*hw-theme[^<]*)<\/script>/);
    expect(m).not.toBeNull();
    expect(`'sha256-${sha(m![1], 'base64')}'`).toBe(THEME_INIT_CSP);
    const stylesheet = head.search(/<link[^>]+stylesheet|<style/);
    expect(stylesheet === -1 || head.indexOf(m![0]) < stylesheet).toBe(true);
  });

  it('the stylesheet is imported as a file (Vite links it in the head), and the switch is defined before the page is drawn', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/^import '\.\/lib\/hw-theme\.js';\nimport '\.\/styles\.css';$/m);
    expect(main).not.toMatch(/createElement\(\s*['"]style['"]/);
  });

  it('the switch sits at the right of the header, before the sign-in controls', () => {
    document.body.innerHTML = '<div id="app"></div>';
    mountApp(document.getElementById('app')!);
    const bar = document.querySelector('header')!;
    const order = [...bar.querySelectorAll('*')].map((e) => e.tagName.toLowerCase() + (e.id ? `#${e.id}` : '')).filter((t) => ['h1', 'hw-theme-toggle', 'div#signin'].includes(t));
    expect(order).toEqual(['h1', 'hw-theme-toggle', 'div#signin']);
  });

  it('colours are custom properties on :root, and the two dark blocks, both under screen queries, are the same', () => {
    const block = (re: RegExp) => css.match(re)?.[1].replace(/\s+/g, ' ').trim();
    const attr = block(/@media screen \{\s*:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
    const media = block(/@media screen and \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/);
    expect(attr).toBeTruthy();
    expect(media).toBe(attr);
    // No other rule follows data-theme or prefers-color-scheme.
    expect(css.match(/data-theme/g)).toHaveLength(2);
    expect(css.match(/prefers-color-scheme/g)).toHaveLength(1);
  });

  it('the switch (and the sign-in controls) are hidden in print', () => {
    expect(css).toMatch(/@media print \{[^@]*hw-theme-toggle \{ display: none !important; \}/);
    expect(css).toMatch(/@media print \{[^@]*#signin \{ display: none !important; \}/);
  });

  it('no colour is written outside the token blocks (the brick fills are content colours, in palette.ts)', () => {
    const outside = css.replace(/:root[^{]*\{[^}]*\}/g, '');
    expect(outside.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi)).toBeNull();
  });

  describe('the palette', () => {
    const tokens = (re: RegExp): Record<string, string> =>
      Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
    const light = tokens(/:root\s*\{([^}]*)\}/);
    const dark = { ...light, ...tokens(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/) };
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const share = Number(readFileSync('src/lib/hw-theme.js', 'utf8').match(/currentColor (\d+)%/)![1]) / 100;

    it("meets contrast in both themes: text, field borders, the switch's outline, and the layer view's outline and dimmed layer at 3:1 on the canvas", () => {
      for (const [theme, t] of [['light', light], ['dark', dark]] as const) {
        const pairs: [string, string, number][] = [
          ['--text', '--bg', 4.5],
          ['--text', '--surface', 4.5],
          ['--muted', '--surface', 4.5],
          ['--muted', '--bg', 4.5],
          ['--on-accent', '--accent', 4.5],
          ['--error', '--surface', 4.5],
          ['--field-border', '--surface', 3],
          ['--field-border', '--bg', 3],
          ['--accent', '--surface', 3],
          ['--brick-outline', '--canvas-bg', 3],
          ['--layer-below', '--canvas-bg', 3],
          // R6.1-1: the sign-in panel (on --surface) and the focus rings of its buttons (also on the top bar's --bg).
          ['--signin-hint', '--surface', 4.5],
          ['--signin-error', '--surface', 4.5],
          ['--signin-link', '--surface', 4.5],
          ['--signin-link', '--bg', 3],
        ];
        for (const [fg, bg, min] of pairs) {
          expect(t[fg], `${theme} ${fg}`).toBeDefined();
          expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
        }
        const [text, bg] = [rgb(t['--text']), rgb(t['--bg'])];
        const outline = text.map((v, i) => share * v + (1 - share) * bg[i]);
        expect(ratio(outline, bg), `${theme}: the switch's outline`).toBeGreaterThanOrEqual(3);
      }
    });

    it("R6.1-1: the sign-in panel's hint, error line, code box when wrong, text buttons and focus rings take the --signin-* tokens; light keeps the template's values", () => {
      expect(light['--signin-hint']).toBe('#444746');
      expect(light['--signin-error']).toBe('#b3261e');
      expect(light['--signin-link']).toBe('#0b57d0');
      const rule = (sel: string) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{]*\\{([^}]*)\\}`))?.[1] ?? '';
      expect(rule('.hw-signin-hint')).toMatch(/color: var\(--signin-hint\)/);
      expect(rule('.hw-signin-error')).toMatch(/color: var\(--signin-error\)/);
      // R6.2-1: the email box's placeholder, its only visible hint, takes the hint's colour (4.5:1 on --surface in both themes).
      expect(rule('.hw-signin-panel input::placeholder')).toMatch(/color: var\(--signin-hint\); opacity: 1/);
      expect(rule(".hw-signin-panel input.hw-signin-code-input[aria-invalid='true']")).toMatch(/border-color: var\(--signin-error\)/);
      expect(rule('.hw-signin-text')).toMatch(/color: var\(--signin-link\)/);
      expect(rule('.hw-signin-text:focus-visible, .hw-signin-button:focus-visible')).toMatch(/outline-color: var\(--signin-link\)/);
    });

    it('the text fields take their border from --field-border', () => {
      expect(css).toMatch(/\.layer-text \{[^}]*border: 1px solid var\(--field-border\)/);
    });
  });
});
