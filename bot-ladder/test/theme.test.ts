// @vitest-environment jsdom
/**
 * AC-29 (the switch, from platform/src/theme/README.md's test) and AC-17's
 * token part: the viewer's unit, wall and fog colours reach 3:1 against the
 * grid in both themes.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { mountApp } from '../src/ui/app.ts';
import { TOKENS } from '../src/ui/draw.ts';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64') => createHash('sha256').update(s).digest(enc);

// In this repository: compare with the source, so a platform change fails here until the copy is updated.
const SOURCE = '../platform/src/theme/'; // from the app's package folder; '../../platform/...' one level deeper
// In the pisan-labs mirror (this folder alone) the platform is not there, and the two comparisons with it are skipped.
const PLATFORM = existsSync(`${SOURCE}hw-theme.js`);
const HW_THEME_SHA256 = PLATFORM ? sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex') : '';
const THEME_INIT_CSP = PLATFORM ? `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'` : '';
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Tokens written as #rrggbb: light on :root, dark on :root[data-theme="dark"].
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

describe('the light and dark mode switch', () => {
  it.skipIf(!PLATFORM)('hw-theme.js is the platform copy, unchanged', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
  });
  it('the head snippet runs before any stylesheet, unchanged', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const m = head.match(/<script>([^<]*hw-theme[^<]*)<\/script>/);
    expect(m).not.toBeNull();
    if (PLATFORM) expect(`'sha256-${sha(m![1], 'base64')}'`).toBe(THEME_INIT_CSP);
    const stylesheet = head.search(/<link[^>]+stylesheet|<style/);
    expect(stylesheet === -1 || head.indexOf(m![0]) < stylesheet).toBe(true);
  });
  it('the stylesheet is linked in the head, not added by the script', () => {
    // The check above passes when the head has no stylesheet; Vite links one that main.ts imports as a file.
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/^import '\.\/styles\.css';$/m);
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
    // hw-theme.js draws its outline as a share of the text colour over what is behind it.
    const share = Number(readFileSync('src/lib/hw-theme.js', 'utf8').match(/currentColor (\d+)%/)![1]) / 100;

    it('meets contrast in both themes: text, field borders and the switch\'s outline', () => {
      for (const [theme, t] of [['light', light], ['dark', dark]] as const) {
        const pairs: [string, string, number][] = [
          ['--text', '--bg', 4.5],
          ['--text', '--surface', 4.5],
          ['--muted', '--surface', 4.5],
          ['--on-accent', '--accent', 4.5],
          ['--field-border', '--surface', 3],
          ['--field-border', '--bg', 3],
        ];
        // AC-17: what the viewer draws on its grid (draw.ts, TOKENS).
        for (const fg of ['--bl-a', '--bl-b', '--bl-wall', '--bl-fog', '--bl-node', '--bl-hp', '--bl-hp-low']) pairs.push([fg, '--bl-grid', 3]);
        pairs.push(['--error', '--surface', 4.5], ['--error', '--bg', 4.5], ['--accent', '--bg', 4.5]);
        for (const [fg, bg, min] of pairs) expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
        // The header here has --text on --bg.
        const [text, bg] = [rgb(t['--text']), rgb(t['--bg'])];
        const outline = text.map((v, i) => share * v + (1 - share) * bg[i]);
        expect(ratio(outline, bg), `${theme}: the switch's outline`).toBeGreaterThanOrEqual(3);
      }
    });

    it('writes no colour outside the token blocks, except the content colours listed', () => {
      // Exact selector and colour pairs that stay the same in both themes (a printed report, a sample).
      const ALLOWED: [string, string][] = [];
      const rest = css
        .replace(/@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[^}]*\}\s*\}/g, '')
        .replace(/@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{[^}]*\}\s*\}/g, '')
        .replace(/:root\s*\{[^}]*\}/g, '');
      const COLOUR =
        /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:white|black|red|green|blue|gray|grey|silver|yellow|orange|purple|pink|navy|teal|maroon)(?![\w-])/gi;
      const found: string[] = [];
      for (const [, selectors, body] of rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        for (const colour of body.match(COLOUR) ?? []) {
          for (const selector of selectors.split(',').map((x) => x.trim())) {
            if (!ALLOWED.some(([s, c]) => s === selector && c === colour.toLowerCase())) found.push(`${selector}: ${colour}`);
          }
        }
      }
      expect(found).toEqual([]);
    });

    it('prints with the light set and without the switch: both dark blocks are for screens only', () => {
      // Paper is white (browsers leave backgrounds out), so the dark set's pale text would not read there.
      const screenAttr = /@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{[^}]*\}\s*\}/;
      const screenDevice = /@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[^}]*\}\s*\}/;
      expect(css).toMatch(screenAttr);
      expect(css).toMatch(screenDevice);
      // No other rule follows the theme or the device setting, which print would then follow too.
      expect(css.replace(screenAttr, '').replace(screenDevice, '')).not.toMatch(/data-theme|prefers-color-scheme/);
      const print = [...css.matchAll(/@media\s+print\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].map((m) => m[1]).join('\n');
      expect(print).toMatch(/(?:^|[\s,}])hw-theme-toggle\s*\{\s*display:\s*none\s*!important;?\s*\}/);
    });
  });

  describe('in the page', () => {
    beforeAll(async () => {
      await import('../src/lib/hw-theme.js');
      const root = document.createElement('div');
      document.body.append(root);
      mountApp(root, { runMatch: () => ({ done: new Promise(() => {}), cancel: () => {} }), readToken: () => '', raf: () => 0, cancelRaf: () => {} });
    });
    it('the button is at the right of the header, before the sign-in controls', () => {
      const header = document.querySelector('header.top-bar')!;
      expect([...header.children].map((c) => c.tagName.toLowerCase() + (c.id ? `#${c.id}` : ''))).toEqual(['h1', 'nav', 'hw-theme-toggle', 'div#signin']);
      expect(css).toMatch(/\.top-bar h1 \{[^}]*margin-right: auto/);
    });
    it('every token the viewer reads is defined in both themes', () => {
      for (const token of Object.values(TOKENS)) {
        expect(light[token], token).toMatch(/^#/);
        expect(dark[token], token).toMatch(/^#/);
      }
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
    it('every text field takes its border from --field-border', () => {
      // The stylesheet's rules that give an element a border colour.
      const borders = [...css.replace(/@[a-z-]+[^;{}]*;/g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
        [...body.matchAll(/(?:^|;)\s*border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?\s*:([^;]+)/g)].map(
          (d) => ({ selector: selector.trim(), value: d[1].trim() }),
        ),
      );
      const matches = (el: Element, selector: string) => {
        try {
          return el.matches(selector);
        } catch {
          return false; // ::placeholder and other selectors jsdom does not take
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
