// @vitest-environment jsdom
/**
 * AC-8: the light and dark switch, copied unchanged from platform/src/theme/ (its README's test, adapted). Milestone 1
 * has no text field of its own (the sign-in panel styles its email box itself), so the README's field-border check
 * joins when milestone 4 adds the editor. e2e/m1.spec.ts checks the switch in a real browser.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { mountApp } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);
const SOURCE = '../platform/src/theme/';
// R1.1-4: the app's mirror (pisan-labs/share-a-deck) has no platform/ folder; there the copies are checked against
// these pins, which the monorepo's run holds to the platform's files.
const MONOREPO = existsSync(`${SOURCE}hw-theme.js`);
const HW_THEME_PIN = '8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c';
const THEME_INIT_PIN = "'sha256-GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk='";
const HW_THEME_D_TS_PIN = 'f2ce3d055e33bb98a092eddfce3dd1ce6e89190d416e8c94889377f2a4c8ab27';
const HW_THEME_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : HW_THEME_PIN;
const THEME_INIT_CSP = MONOREPO ? `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'` : THEME_INIT_PIN;

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('AC-8 the light and dark mode switch', () => {
  it('hw-theme.js is the platform copy, unchanged', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
    expect(sha(readFileSync('src/lib/hw-theme.d.ts'), 'hex')).toBe(HW_THEME_D_TS_PIN);
    if (MONOREPO) expect(readFileSync('src/lib/hw-theme.d.ts', 'utf8')).toBe(readFileSync(`${SOURCE}hw-theme.d.ts`, 'utf8'));
  });

  it.runIf(MONOREPO)('R1.1-4: the pins are the platform’s files (so the mirror checks the same copies)', () => {
    expect(sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex')).toBe(HW_THEME_PIN);
    expect(`'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'`).toBe(THEME_INIT_PIN);
    expect(sha(readFileSync(`${SOURCE}hw-theme.d.ts`), 'hex')).toBe(HW_THEME_D_TS_PIN);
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
    expect(main).toMatch(/^import '\.\/lib\/hw-theme\.js';$/m);
    expect(main.indexOf("import './lib/hw-theme.js'")).toBeLessThan(main.indexOf("import './styles.css'"));
    expect(main).not.toMatch(/createElement\(\s*['"]style['"]/);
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

    it("meets contrast in both themes: text, buttons, the card, field borders and the switch's outline", () => {
      for (const [theme, t] of [
        ['light', light],
        ['dark', dark],
      ] as const) {
        const pairs: [string, string, number][] = [
          ['--text', '--bg', 4.5],
          ['--text', '--surface', 4.5],
          ['--muted', '--surface', 4.5],
          ['--muted', '--bg', 4.5],
          ['--accent', '--bg', 4.5],
          ['--accent', '--surface', 4.5],
          ['--on-accent', '--accent', 4.5],
          ['--on-correct', '--correct', 4.5],
          ['--on-pass', '--pass', 4.5],
          ['--on-card', '--card', 4.5],
          ['--field-border', '--surface', 3],
          ['--field-border', '--bg', 3],
          ['--focus', '--bg', 3],
          ['--focus', '--surface', 3],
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
      for (const [, selectors, body] of rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const colour of body.match(COLOUR) ?? []) found.push(`${selectors.trim()}: ${colour}`);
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
      await import('../src/lib/hw-theme.js');
      document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
      mountApp(document.getElementById('app')!, { mountSignIn: null, onPerson: (cb) => cb(null), storeFor: () => null });
    });

    it('the header has the button before the sign-in, and a click switches the page and is remembered', () => {
      const header = document.querySelector('header')!;
      const toggle = header.querySelector('hw-theme-toggle')!;
      expect(toggle.nextElementSibling?.id).toBe('signin');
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
