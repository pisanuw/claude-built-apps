// @vitest-environment jsdom
/**
 * AC-40: the light and dark switch, copied unchanged from platform/src/theme/ (its README's test, adapted), the
 * palette's contrast in both themes (text, buttons, the field border, the chart's lines, the dial), and the chart and
 * dial drawn only with tokens, so they follow the theme. e2e/m1.spec.ts checks the switch, the reload and the chart's
 * colours in a real browser.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { MONOREPO } from './monorepo';
import { mountApp } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);
const SOURCE = '../platform/src/theme/';
// The platform's files exist only in the monorepo; a lone copy of the folder skips the comparison (R6.1-3).
const HW_THEME_SHA256 = MONOREPO ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : '';
const THEME_INIT_CSP = MONOREPO ? `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'` : '';

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('AC-40 the light and dark mode switch', () => {
  it.skipIf(!MONOREPO)('hw-theme.js and its types are the platform copies, unchanged (sha256)', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
    expect(sha(readFileSync('src/lib/hw-theme.d.ts'), 'hex')).toBe(sha(readFileSync(`${SOURCE}hw-theme.d.ts`), 'hex'));
  });

  it('the head snippet is first in the head, before any stylesheet, unchanged', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const m = head.match(/<script>([^<]*hw-theme[^<]*)<\/script>/);
    expect(m).not.toBeNull();
    if (MONOREPO) expect(`'sha256-${sha(m![1], 'base64')}'`).toBe(THEME_INIT_CSP);
    const stylesheet = head.search(/<link[^>]+stylesheet|<style/);
    expect(stylesheet === -1 || head.indexOf(m![0]) < stylesheet).toBe(true);
    expect(head.indexOf(m![0])).toBeLessThan(head.indexOf('<meta'));
  });

  it('the stylesheet is imported as a file after the switch, not added by the script', () => {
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

    it('every dark token has a light one and the reverse', () => {
      const lightKeys = Object.keys(light).sort();
      expect(Object.keys(tokens(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)).sort()).toEqual(lightKeys);
    });

    it("meets contrast in both themes: text, buttons, verdicts, the field border, the chart's lines, the dial and the switch's outline", () => {
      for (const [theme, t] of [
        ['light', light],
        ['dark', dark],
      ] as const) {
        const pairs: [string, string, number][] = [
          ['--text', '--bg', 4.5],
          ['--text', '--surface', 4.5],
          ['--text', '--accent-soft', 4.5],
          ['--muted', '--surface', 4.5],
          ['--muted', '--bg', 4.5],
          ['--accent', '--bg', 4.5],
          ['--accent', '--surface', 4.5],
          ['--on-accent', '--accent', 4.5],
          ['--climb', '--bg', 4.5],
          ['--sink', '--bg', 4.5],
          ['--field-border', '--surface', 3],
          ['--field-border', '--bg', 3],
          ['--focus', '--bg', 3],
          ['--focus', '--surface', 3],
          ['--line-a', '--surface', 3],
          ['--line-b', '--surface', 3],
          ['--line-current', '--surface', 3],
          ['--line-previous', '--surface', 3],
          ['--line-seeing', '--surface', 3],
          ['--line-single', '--surface', 3],
          ['--muted', '--surface', 4.5],
          ['--on-dial', '--dial-bad', 4.5],
          ['--on-dial', '--dial-good', 4.5],
          // Google's sign-in button in each theme (AC-25): its text on its fill, its border against the page.
          ['--g-text', '--g-fill', 4.5],
          ['--g-text', '--g-hover', 4.5],
          ['--g-stroke', '--bg', 3],
        ];
        for (const [fg, bg, min] of pairs) expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
        const [text, bg] = [rgb(t['--text']), rgb(t['--bg'])];
        const outline = text.map((v, i) => share * v + (1 - share) * bg[i]);
        expect(ratio(outline, bg), `${theme}: the switch's outline`).toBeGreaterThanOrEqual(3);
      }
    });

    it('writes no colour outside the token blocks, so the chart and the dial follow the theme', () => {
      const rest = css
        .replace(/@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[^}]*\}\s*\}/g, '')
        .replace(/@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{[^}]*\}\s*\}/g, '')
        .replace(/:root\s*\{[^}]*\}/g, '');
      const COLOUR =
        /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:white|black|red|green|blue|gray|grey|silver|yellow|orange|purple|pink|navy|teal|maroon)(?![\w-])/gi;
      const found: string[] = [];
      for (const [, selectors, body] of rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const colour of body.match(COLOUR) ?? []) found.push(`${selectors.trim()}: ${colour}`);
      expect(found).toEqual([]);
      // The chart and dial modules set no colour of their own.
      for (const f of ['src/ui/chart.ts', 'src/ui/reveal.ts']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/#[0-9a-f]{3,8}\b|(?:fill|stroke|color):\s*['"]?(?!none)[a-z]/i);
    });

    it('no rule hides an empty status region (R3.1-2), and a pressed switch is filled with --accent and --on-accent (R3.1-3)', () => {
      const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.trim(), body }));
      const statusClasses = ['result', 'goal-status', 'list-status', 'step-status', 'seeing-status', 'account-note', 'data-status', 'data-summary', 'admin-line'];
      // (An alert, such as the bad-link message, is announced when it appears with its words, so it may hide while empty.)
      const hiding = rules.filter((r) => /display:\s*none/.test(r.body) && statusClasses.some((c) => new RegExp(`\\.${c}(?![\\w-])(?!\\[hidden\\])`).test(r.sel)));
      expect(hiding.map((r) => r.sel)).toEqual([]);
      const pressed = rules.find((r) => r.sel === 'main button[aria-pressed="true"]');
      expect(pressed?.body).toMatch(/background:\s*var\(--accent\)/);
      expect(pressed?.body).toMatch(/(?<![-\w])color:\s*var\(--on-accent\)/);
      // The check mark has empty alternative text, so the button's name stays as AC-18 gives it.
      expect(rules.find((r) => r.sel === 'main button[aria-pressed="true"]::before')?.body).toMatch(/content:\s*"[^"]*"\s*\/\s*""/);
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
      mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve() });
    });

    it('the header has the name and then the button, and a click switches the page and is remembered', () => {
      const header = document.querySelector('header')!;
      const toggle = header.querySelector('hw-theme-toggle')!;
      expect(toggle.previousElementSibling?.tagName).toBe('H1');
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

    it('the pattern box takes its border from --field-border', () => {
      const rule = css.match(/\.pattern-row input\s*\{([^}]*)\}/)![1];
      expect(rule).toMatch(/border:\s*2px solid var\(--field-border\)/);
      expect(document.querySelector('.pattern-row input')).not.toBeNull();
    });
  });
});
