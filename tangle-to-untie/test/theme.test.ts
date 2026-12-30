// @vitest-environment jsdom
/**
 * AC-22 and S3-3: the light and dark mode switch (platform/src/theme/README.md, "The test an app copies"), and the
 * drawing's colours named for both themes, with the strand, the outline and the highlight at least 3:1 against the
 * board and against the tint in each.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { mount } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);
const SOURCE = '../platform/src/theme/';
/**
 * The platform's values (platform/src/theme/README.md), pinned here so the test also runs in a lone copy of this folder
 * (the pisan-labs mirror); in the monorepo they are checked against the source itself.
 */
const HW_THEME_SHA256 = '8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c';
const THEME_INIT_CSP = "'sha256-GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk='";
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the light and dark mode switch', () => {
  it.runIf(existsSync(SOURCE))('the pinned values are the platform source\'s, where it is beside the app', () => {
    expect(sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex')).toBe(HW_THEME_SHA256);
    expect(`'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'`).toBe(THEME_INIT_CSP);
  });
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
    expect(main.indexOf("import './lib/hw-theme.js';")).toBeLessThan(main.indexOf('mount('));
  });
  it('the two dark blocks in the stylesheet are the same', () => {
    const block = (re: RegExp) => css.match(re)?.[1].replace(/\s+/g, ' ').trim();
    const attr = block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
    expect(attr).toBeTruthy();
    expect(block(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/)).toBe(attr);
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

    it('names every drawing colour in both themes (S3-3)', () => {
      for (const t of [light, dark]) {
        for (const name of ['--board-bg', '--strand', '--tint', '--outline', '--highlight', '--disc-bg', '--disc-text']) expect(t[name], name).toMatch(/^#[0-9a-f]{6}$/i);
      }
      // the dark set really differs
      expect(dark['--strand']).not.toBe(light['--strand']);
      expect(dark['--board-bg']).not.toBe(light['--board-bg']);
    });

    it('the strand, the outline and the highlight are at least 3:1 against the board and the tint, in both themes (S3-3)', () => {
      for (const [theme, t] of [['light', light], ['dark', dark]] as const) {
        for (const fg of ['--strand', '--outline', '--highlight']) {
          for (const bg of ['--board-bg', '--tint']) expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
        }
        expect(ratio(rgb(t['--disc-text']), rgb(t['--disc-bg'])), `${theme}: disc`).toBeGreaterThanOrEqual(4.5);
        // the lit tint is a visible step from the board (acceptance m1, note 3: it was 1.31 and 1.48)
        expect(ratio(rgb(t['--tint']), rgb(t['--board-bg'])), `${theme}: tint on the board`).toBeGreaterThanOrEqual(1.5);
        // the twist pictures draw the strand on the picker's surface
        expect(ratio(rgb(t['--strand']), rgb(t['--surface'])), `${theme}: pictures`).toBeGreaterThanOrEqual(3);
      }
    });

    it('meets contrast in both themes: text, field borders and the switch\'s outline', () => {
      for (const [theme, t] of [['light', light], ['dark', dark]] as const) {
        const pairs: [string, string, number][] = [
          ['--text', '--bg', 4.5],
          ['--text', '--surface', 4.5],
          ['--muted', '--surface', 4.5],
          ['--muted', '--bg', 4.5],
          ['--on-accent', '--accent', 4.5],
          ['--field-border', '--surface', 3],
          ['--field-border', '--bg', 3],
          ['--outline', '--bg', 3],
          ['--outline', '--surface', 3],
        ];
        for (const [fg, bg, min] of pairs) expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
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
      }
      expect(found).toEqual([]);
      // the drawing's markup carries no colour of its own either: it is all classes
      document.body.innerHTML = '<div id="x"></div>';
      mount(document.getElementById('x') as HTMLElement);
      expect(document.querySelector('[data-board]')?.innerHTML).not.toMatch(/fill="#|stroke="#/);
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
      await import('../src/lib/hw-theme.js');
      document.body.innerHTML = '<div id="app"></div>';
      mount(document.getElementById('app') as HTMLElement);
    });
    it('the header has the button, and a click switches the page and is remembered', () => {
      const toggle = document.querySelector('header hw-theme-toggle')!;
      const button = toggle.shadowRoot!.querySelector('button')!;
      const before = document.documentElement.dataset.theme;
      button.click();
      const after = document.documentElement.dataset.theme;
      expect(after).not.toBe(before);
      expect(localStorage.getItem('hw-theme')).toBe(after);
      expect(button.getAttribute('aria-label')).toBe(after === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    });
    it('the text field takes its border from --field-border', () => {
      expect(css).toMatch(/\.copy-field\s*\{[^}]*border:\s*1px solid var\(--field-border\)/);
      expect(document.querySelectorAll('input.copy-field')).toHaveLength(1);
    });
  });
});
