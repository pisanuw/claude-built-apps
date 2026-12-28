// @vitest-environment jsdom
/**
 * AC-10: the light and dark switch, as platform/src/theme/README.md ("The test an app copies") gives it. The README's
 * field check runs on a solved case (the memory control and the share fallback) and on "Make your own" (the notebook
 * box, milestone 4); the line buttons, bordered controls, take their border from --field-border too (D-23).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { startApp } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);

// In this repository: compare with the source, so a platform change fails here until the copy is updated.
// A lone copy of this folder (its mirror, AC-45's `git archive`) has no platform beside it: it checks the pinned values.
const SOURCE = '../platform/src/theme/';
const MONOREPO = existsSync(SOURCE);
const HW_THEME_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : '8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c';
const THEME_INIT_CSP = MONOREPO ? `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'` : "'sha256-GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk='";
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the light and dark mode switch', () => {
  it('hw-theme.js is the platform copy, unchanged (pinned by sha256)', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
    // The value README.md publishes, so a change in both places at once still shows here.
    expect(HW_THEME_SHA256).toBe('8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c');
    if (MONOREPO) expect(readFileSync('src/lib/hw-theme.d.ts', 'utf8')).toBe(readFileSync(`${SOURCE}hw-theme.d.ts`, 'utf8'));
  });
  it('the head snippet runs before any stylesheet, unchanged', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const m = head.match(/<script>([^<]*hw-theme[^<]*)<\/script>/);
    expect(m).not.toBeNull();
    expect(`'sha256-${sha(m![1], 'base64')}'`).toBe(THEME_INIT_CSP);
    const stylesheet = head.search(/<link[^>]+stylesheet|<style/);
    expect(stylesheet === -1 || head.indexOf(m![0]) < stylesheet).toBe(true);
    // First thing in <head>.
    expect(head.indexOf(m![0])).toBe(head.indexOf('<head>') + '<head>'.length + '\n    '.length);
  });
  it('the stylesheet is linked in the head, not added by the script', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/^import '\.\/styles\.css';$/m);
    expect(main).toMatch(/^import '\.\/lib\/hw-theme\.js';$/m);
    expect(main.indexOf("import './lib/hw-theme.js';")).toBeLessThan(main.indexOf("import './styles.css';"));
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

    it("meets contrast in both themes: text, the lie, the crossed lines, borders, focus and the switch's outline", () => {
      for (const [theme, t] of [
        ['light', light],
        ['dark', dark],
      ] as const) {
        const pairs: [string, string, number][] = [
          ['--text', '--bg', 4.5],
          ['--text', '--surface', 4.5],
          ['--muted', '--surface', 4.5],
          ['--muted', '--bg', 4.5],
          ['--muted', '--crossed-bg', 4.5],
          ['--text', '--crossed-bg', 4.5],
          ['--lie', '--surface', 4.5],
          ['--on-accent', '--accent', 4.5],
          ['--field-border', '--surface', 3],
          ['--field-border', '--bg', 3],
          ['--field-border', '--crossed-bg', 3],
          ['--focus', '--bg', 3],
          ['--focus', '--surface', 3],
          ['--accent', '--bg', 3],
          ['--ok', '--surface', 3],
          // Milestone 3 writes text in --ok: the case list's "Solved" and "Perfect", and the home page's note (AC-21, AC-22).
          ['--ok', '--surface', 4.5],
          ['--ok', '--bg', 4.5],
        ];
        for (const [fg, bg, min] of pairs) expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
        // The top bar has --text on --bg.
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
      document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
      startApp(document.getElementById('app')!);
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
    it('the switch is at the right of the top bar, followed only by the sign-in slot (AC-32)', () => {
      const bar = document.querySelector('header.top-bar')!;
      expect(bar.lastElementChild!.id).toBe('signin');
      expect(bar.lastElementChild!.previousElementSibling!.tagName).toBe('HW-THEME-TOGGLE');
    });
    const fieldsTakeTheToken = () => {
      const borders = [...css.replace(/@[a-z-]+[^;{}]*;/g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
        [...body.matchAll(/(?:^|;)\s*border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?\s*:([^;]+)/g)].map(
          (d) => ({ selector: selector.trim(), value: d[1].trim() }),
        ),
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
      return [...fields];
    };
    it('every text field takes its border from --field-border (the memory control, milestone 2), and so do the line buttons', () => {
      // Open a solved case, so the memory control's <select> is in the page.
      (document.querySelector('button.line[data-line="2"]') as HTMLButtonElement).click();
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Retrain')!.click();
      expect(fieldsTakeTheToken().map((f) => f.tagName)).toContain('SELECT');
      const rule = css.match(/(?:^|\})\s*\.line\s*\{([^}]*)\}/)![1];
      expect(rule).toMatch(/border:\s*1px solid var\(--field-border\)/);
    });
    it('so does the notebook box of "Make your own" (milestone 4)', () => {
      window.scrollTo = (() => undefined) as typeof window.scrollTo;
      history.replaceState(null, '', '#/make');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(fieldsTakeTheToken().filter((f) => f.matches('.notebook-box'))).toHaveLength(1);
    });
  });
});
