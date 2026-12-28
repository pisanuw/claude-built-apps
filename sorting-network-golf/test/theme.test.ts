// @vitest-environment jsdom
// AC-14: the platform's light and dark mode switch (platform/src/theme/README.md, "The test an app copies").
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);

// In this repository: compare with the source, so a platform change fails here until the copy is updated.
// In the mirrored copy (no ../platform), the values from the theme README's "The values".
const SOURCE = '../platform/src/theme/';
const inRepo = existsSync(`${SOURCE}hw-theme.js`);
const HW_THEME_SHA256 = inRepo ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : '8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c';
const THEME_INIT_CSP = inRepo
  ? `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'`
  : "'sha256-GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk='";
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the light and dark mode switch (AC-14)', () => {
  it('hw-theme.js is the platform copy, unchanged', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
  });

  it('the head snippet runs before any stylesheet, unchanged', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const m = head.match(/<script>([^<]*hw-theme[^<]*)<\/script>/);
    expect(m).not.toBeNull();
    expect(`'sha256-${sha(m![1], 'base64')}'`).toBe(THEME_INIT_CSP);
    const stylesheet = head.search(/<link[^>]+stylesheet|<style/);
    expect(stylesheet === -1 || head.indexOf(m![0]) < stylesheet).toBe(true);
  });

  it('the stylesheet is linked in the head, not added by the script', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/^import '\.\/styles\.css';$/m);
    expect(main).not.toMatch(/createElement\(\s*['"]style['"]/);
    // The switch is defined before anything is drawn.
    expect(main.indexOf("import './lib/hw-theme.js';")).toBeLessThan(main.indexOf("import './styles.css';"));
  });

  it('the two dark blocks in the stylesheet are the same', () => {
    const block = (re: RegExp) => css.match(re)?.[1].replace(/\s+/g, ' ').trim();
    const attr = block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
    const media = block(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/);
    expect(attr).toBeTruthy();
    expect(media).toBe(attr);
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

    it('every token has a value in both themes', () => {
      expect(Object.keys(light).length).toBeGreaterThan(20);
      expect(Object.keys(tokens(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)).sort()).toEqual(Object.keys(light).sort());
    });

    it("meets contrast in both themes: text, controls, the board's lines and marks, and the switch's outline", () => {
      for (const [theme, t] of [
        ['light', light],
        ['dark', dark],
      ] as const) {
        const pairs: [string, string, number][] = [
          ['--text', '--bg', 4.5],
          ['--text', '--surface', 4.5],
          ['--muted', '--bg', 4.5],
          ['--muted', '--surface', 4.5],
          ['--accent', '--bg', 4.5],
          ['--on-accent', '--accent', 4.5],
          ['--control-border', '--surface', 3],
          ['--control-border', '--bg', 3],
          ['--focus', '--bg', 3],
          ['--good', '--bg', 3],
          ['--good', '--surface', 3],
          ['--bad', '--surface', 3],
          ['--solved-border', '--bg', 3],
        ];
        // The board: lines and marks 3:1, digits and labels 4.5:1, on the board and on the solved board.
        for (const bg of ['--board-bg', '--solved-bg']) {
          for (const mark of ['--wire', '--comp', '--one', '--zero', '--swap', '--misplaced', '--choose', '--preview', '--focus', '--control-border'])
            if (bg === '--board-bg') pairs.push([mark, bg, 3]);
          for (const text of ['--digit', '--label', '--text']) pairs.push([text, bg, 4.5]);
          pairs.push(['--misplaced', '--board-bg', 4.5]); // "unsorted" is drawn in it
        }
        for (const mark of ['--solved-wire', '--solved-comp', '--solved-border', '--focus', '--control-border']) pairs.push([mark, '--solved-bg', 3]);
        for (const [fg, bg, min] of pairs) {
          expect(t[fg], `${theme}: ${fg}`).toBeTruthy();
          expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
        }
        const [text, bg] = [rgb(t['--text']), rgb(t['--bg'])];
        const outline = text.map((v, i) => share * v + (1 - share) * bg[i]);
        expect(ratio(outline, bg), `${theme}: the switch's outline`).toBeGreaterThanOrEqual(3);
      }
    });

    it('writes no colour outside the token blocks', () => {
      const rest = css
        .replace(/@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[^}]*\}\s*\}/g, '')
        .replace(/@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{[^}]*\}\s*\}/g, '')
        .replace(/:root\s*\{[^}]*\}/g, '');
      const COLOUR =
        /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:white|black|red|green|blue|gray|grey|silver|yellow|orange|purple|pink|navy|teal|maroon)(?![\w-])/gi;
      const found: string[] = [];
      for (const [, selectors, body] of rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        for (const colour of body.match(COLOUR) ?? []) found.push(`${selectors.trim()}: ${colour}`);
        if (/(?:^|[;\s])(?:opacity|stroke-opacity|fill-opacity)\s*:/.test(body)) found.push(`${selectors.trim()}: opacity`);
      }
      expect(found).toEqual([]);
    });

    it('prints with the light set and without the switch: both dark blocks are for screens only', () => {
      const screenAttr = /@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{[^}]*\}\s*\}/;
      const screenDevice = /@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[^}]*\}\s*\}/;
      expect(css).toMatch(screenAttr);
      expect(css).toMatch(screenDevice);
      expect(css.replace(screenAttr, '').replace(screenDevice, '')).not.toMatch(/data-theme|prefers-color-scheme/);
      const print = [...css.matchAll(/@media\s+print\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].map((m) => m[1]).join('\n');
      expect(print).toMatch(/(?:^|[\s,}])hw-theme-toggle\s*\{\s*display:\s*none\s*!important;?\s*\}/);
    });
  });

  describe('in the page', () => {
    beforeAll(async () => {
      document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
      document.documentElement.setAttribute('data-theme', 'light');
      await import('../src/lib/hw-theme.js');
    });

    it('the header has the button at its right, and a click switches the page and is remembered', () => {
      const header = document.querySelector('header')!;
      const toggle = header.querySelector('hw-theme-toggle')!;
      expect(header.lastElementChild).toBe(toggle);
      const button = toggle.shadowRoot!.querySelector('button')!;
      const before = document.documentElement.dataset.theme;
      button.click();
      const after = document.documentElement.dataset.theme;
      expect(after).not.toBe(before);
      expect(localStorage.getItem('hw-theme')).toBe(after);
      expect(button.getAttribute('aria-label')).toBe(after === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    });
  });
});
