// @vitest-environment jsdom
/**
 * AC-11: the light and dark switch, copied unchanged from platform/src/theme/ (its README's "The test an app copies",
 * adapted), with the contrast of text, card borders and field borders in both themes, and (since milestone 2, whose
 * link field is the page's first text field; D-12) the README's check that every text field takes its border from
 * --field-border. e2e/m1.spec.ts checks the switch in
 * Chromium: the whole page at once, the reload, and a first visit that follows the device.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mountApp } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);
// In claude-built-apps: compared with the platform's source, so a platform change fails here until the copy follows.
// In the app's mirror (this folder alone, no platform/): the same values, as they were on 2026-12-27 (AC-42).
const SOURCE = '../platform/src/theme/';
const MONOREPO = existsSync(`${SOURCE}hw-theme.js`);
const HW_THEME_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : '8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c';
const THEME_INIT_CSP = MONOREPO ? `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'` : "'sha256-GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk='";

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const snippet = () => html.slice(0, html.indexOf('</head>')).match(/<script>([^<]*hw-theme[^<]*)<\/script>/)!;

describe('AC-11 the light and dark mode switch', () => {
  it('hw-theme.js and its types are the platform copies, unchanged', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
    expect(HW_THEME_SHA256).toBe('8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c');
    if (MONOREPO) expect(readFileSync('src/lib/hw-theme.d.ts', 'utf8')).toBe(readFileSync(`${SOURCE}hw-theme.d.ts`, 'utf8'));
  });

  it('the head snippet runs before any stylesheet, unchanged', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const m = snippet();
    expect(`'sha256-${sha(m[1], 'base64')}'`).toBe(THEME_INIT_CSP);
    const stylesheet = head.search(/<link[^>]+stylesheet|<style/);
    expect(stylesheet === -1 || head.indexOf(m[0]) < stylesheet).toBe(true);
    expect(head.indexOf(m[0])).toBeLessThan(head.indexOf('<meta'));
  });

  it('the stylesheet is linked in the head, not added by the script; the switch is imported first', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/^import '\.\/styles\.css';$/m);
    expect(main).toMatch(/^import '\.\/lib\/hw-theme\.js';$/m);
    expect(main.indexOf("import './lib/hw-theme.js'")).toBeLessThan(main.indexOf("import './styles.css'"));
    expect(main).not.toMatch(/createElement\(\s*['"]style['"]/);
  });

  it('a first visit follows the device; a stored choice wins; a blocked store follows the device', () => {
    const run = (stored: string | null | 'throw', dark: boolean) => {
      const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        if (stored === 'throw') throw new DOMException('blocked', 'SecurityError');
        return stored;
      });
      const mm = window.matchMedia;
      window.matchMedia = vi.fn().mockReturnValue({ matches: dark }) as unknown as typeof window.matchMedia;
      try {
        new Function(snippet()[1])();
        return document.documentElement.getAttribute('data-theme');
      } finally {
        window.matchMedia = mm;
        get.mockRestore();
      }
    };
    expect(run(null, true)).toBe('dark');
    expect(run(null, false)).toBe('light');
    expect(run('light', true)).toBe('light');
    expect(run('dark', false)).toBe('dark');
    expect(run('throw', true)).toBe('dark');
    expect(run('purple', false)).toBe('light');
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

    it("meets contrast in both themes: text, card borders, field borders, the bars, the pick, the focus, the chart's series and the switch's outline", () => {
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
          ['--card-text', '--card-bg', 4.5],
          ['--card-border', '--card-bg', 3],
          ['--card-border', '--bg', 3],
          ['--bar', '--card-bg', 3],
          ['--picked', '--card-bg', 3],
          ['--picked', '--bg', 3],
          ['--field-border', '--surface', 3],
          ['--field-border', '--bg', 3],
          ['--focus', '--bg', 3],
          ['--focus', '--surface', 3],
          ['--focus', '--card-bg', 3],
          // Milestone 4: the size page's four series, graphics on the page and in the chart's surface.
          ['--series-1', '--bg', 3],
          ['--series-1', '--surface', 3],
          ['--series-2', '--bg', 3],
          ['--series-2', '--surface', 3],
          ['--series-3', '--bg', 3],
          ['--series-3', '--surface', 3],
          ['--series-4', '--bg', 3],
          ['--series-4', '--surface', 3],
          // Milestone 5: the sign-in controls (the light values are the template's own).
          ['--signin-text', '--signin-bg', 4.5],
          ['--signin-border', '--signin-bg', 3],
          ['--signin-border', '--bg', 3],
          ['--signin-panel-text', '--signin-panel-bg', 4.5],
          ['--signin-hint', '--signin-panel-bg', 4.5],
          ['--signin-error', '--signin-panel-bg', 4.5],
          ['--signin-link', '--signin-panel-bg', 4.5],
          ['--signin-link', '--bg', 3],
        ];
        for (const [fg, bg, min] of pairs) {
          expect(t[fg], `${theme}: ${fg}`).toMatch(/^#[0-9a-f]{6}$/i);
          expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
        }
        // The header has --text on --bg.
        const [text, bg] = [rgb(t['--text']), rgb(t['--bg'])];
        const outline = text.map((v, i) => share * v + (1 - share) * bg[i]);
        expect(ratio(outline, bg), `${theme}: the switch's outline`).toBeGreaterThanOrEqual(3);
      }
    });

    it('the cards and the buttons take their borders from the tokens checked above', () => {
      expect(css).toMatch(/main button\.card\s*\{[^}]*border:\s*2px solid var\(--card-border\)/);
      expect(css).toMatch(/main button\s*\{[^}]*border:\s*1px solid var\(--field-border\)/);
      expect(css).toMatch(/\.card-bar\s*\{[^}]*background:\s*var\(--bar\)/);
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

    it('reserves the button\'s space in the static page', () => {
      expect(html).toMatch(/hw-theme-toggle:not\(\[hidden\]\)\s*\{\s*display:\s*inline-flex;\s*flex:\s*none;\s*width:\s*44px;\s*height:\s*44px;\s*\}/);
    });
  });

  describe('in the page', () => {
    beforeAll(async () => {
      await import('../src/lib/hw-theme.js');
      document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
      mountApp(document.getElementById('main')!, { store: null });
    });

    it('the header has the button at its right, and a click switches the page and is remembered', () => {
      const header = document.querySelector('header')!;
      const toggle = header.querySelector('.top-actions hw-theme-toggle')!;
      expect(toggle).not.toBeNull();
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

    it('every text field takes its border from --field-border', () => {
      const borders = [...css.replace(/@[a-z-]+[^;{}]*;/g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
        [...body.matchAll(/(?:^|;)\s*border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?\s*:([^;]+)/g)].map((d) => ({
          selector: selector.trim(),
          value: d[1].trim(),
        })),
      );
      const matches = (el: Element, selector: string) => {
        try {
          return el.matches(selector);
        } catch {
          return false;
        }
      };
      const fields = document.querySelectorAll(
        'textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"])',
      );
      expect(fields.length).toBeGreaterThan(0);
      for (const field of fields) {
        const own = borders.filter((b) => matches(field, b.selector));
        expect(own.length, field.outerHTML).toBeGreaterThan(0);
        for (const b of own) expect(b.value, `${b.selector} on ${field.outerHTML}`).toContain('var(--field-border)');
      }
    });
  });
});
