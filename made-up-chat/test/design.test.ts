// The page around the picture against claude-built-apps docs/design-guide.md (milestone 4, D-53): one accent for the
// main action only, each colour pair the page draws measured in both themes, spacing in steps of 4 px, sentence case,
// the app's mark in the header as in the favicon and the link picture, and print and forced colours. The pairs of the
// platform's own test are in test/theme.test.ts; these are the ones the design guide adds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const html = readFileSync('index.html', 'utf8');

const tokens = (re: RegExp): Record<string, string> =>
  Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));
const light = tokens(/:root\s*\{([^}]*)\}/);
const dark = { ...light, ...tokens(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/) };
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Every rule outside @media blocks' own braces, as [selectors, body]. */
const rules = (text: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, s, b]) => [s.trim().replace(/^@media[^{]*\{\s*/, ''), b] as const);

describe('the design guide (D-53)', () => {
  it('section 3: every pair the page draws meets 4.5:1 for text and 3:1 for borders and rings, in both themes', () => {
    for (const [theme, t] of [['light', light], ['dark', dark]] as const) {
      const pairs: [string, string, number, string][] = [
        ['--error', '--surface', 4.5, 'the photo error inside the settings'],
        ['--muted', '--bg', 4.5, 'the tagline, the notes and About'],
        ['--accent', '--bg', 3, "the main button's edge against the page"],
        ['--accent', '--surface', 3, "the main button's edge beside the other buttons"],
        ['--text', '--bg', 3, 'the focus ring and the chosen look'],
        ['--text', '--surface', 3, 'the chosen look inside its button'],
        ['--field-border', '--bg', 3, "a button's border"],
      ];
      for (const [fg, bg, min, what] of pairs) expect(ratio(t[fg], t[bg]), `${theme}: ${fg} on ${bg} (${what})`).toBeGreaterThanOrEqual(min);
    }
  });

  it('section 3: the accent is the main button\'s only, and the chosen look, the checkboxes and the focus ring use the text colour', () => {
    const uses = rules(css).filter(([s, b]) => !/^:root/.test(s) && /var\(--accent\)/.test(b));
    expect(uses.map(([s]) => s)).toEqual(['.pri']);
    const pressed = rules(css).find(([s]) => s == 'button[aria-pressed="true"]')![1];
    expect(pressed).toMatch(/border-color:\s*var\(--text\)/);
    expect(pressed).toMatch(/font-weight:\s*600/);
    expect(rules(css).find(([s]) => s == ':focus-visible')![1]).toMatch(/outline:\s*3px solid var\(--text\)/);
    expect(rules(css).find(([s]) => s.startsWith('input[type="checkbox"]'))![1]).toMatch(/accent-color:\s*var\(--text\)/);
  });

  it('section 3: the main button in each theme is the navy or the amber of the mark', () => {
    expect(light['--accent']).toBe('#243b53');
    expect(dark['--accent']).toBe('#f5b83d');
    const icon = decodeURIComponent(/<link rel="icon" href="data:image\/svg\+xml,([^"]*)"/.exec(html)![1]).toLowerCase();
    const og = readFileSync('scripts/og-image.mjs', 'utf8').toLowerCase();
    for (const c of ['#243b53', '#f5b83d']) {
      expect(icon, c).toContain(c);
      expect(og, c).toContain(c);
    }
  });

  it('the signature: the header shows the mark of the favicon and the link picture, hidden from screen readers', () => {
    const mark = /<svg class="mark"[^>]*>([\s\S]*?)<\/svg>/.exec(html)!;
    expect(mark[0]).toContain('aria-hidden="true"');
    const icon = decodeURIComponent(/<link rel="icon" href="data:image\/svg\+xml,([^"]*)"/.exec(html)![1]);
    const paths = (s: string) => [...s.matchAll(/<path d=['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(paths(mark[1])).toEqual(paths(icon));
    expect(paths(mark[1])).toHaveLength(2);
  });

  it('section 7: the heading says what the person gets', () => {
    expect(html).toMatch(/<h1>Made-Up Chat<\/h1>\s*<p class="tagline">Write both sides of a chat and save it as a picture of a phone screen\.<\/p>/);
  });

  it('section 5: margins, paddings and gaps are in steps of 4 px', () => {
    const off: string[] = [];
    for (const [s, b] of rules(css)) {
      for (const [, prop, value] of b.matchAll(/(?:^|;)\s*((?:margin|padding|gap|row-gap|column-gap)(?:-[a-z]+)?)\s*:([^;]+)/g)) {
        for (const px of value.matchAll(/(-?\d+(?:\.\d+)?)px/g)) if (Number(px[1]) % 4 !== 0) off.push(`${s} ${prop}: ${value.trim()}`);
      }
    }
    expect(off).toEqual([]);
  });

  it('section 4 and 8: no uppercase labels, no gradient, no glow', () => {
    expect(css).not.toMatch(/text-transform:\s*uppercase/);
    expect(css).not.toMatch(/gradient\(/);
    expect(css).not.toMatch(/box-shadow:[^;]*\d+px\s+\d+px\s+[1-9]/);
  });

  it('section 9: forced colours keep the chosen look apart, and print keeps the picture without the controls', () => {
    const forced = /@media\s*\(forced-colors:\s*active\)\s*\{([^@]*?)\}\s*\}/.exec(css)![1];
    expect(forced).toMatch(/button\[aria-pressed="true"\]\s*\{\s*border-color:\s*Highlight/);
    const print = [...css.matchAll(/@media\s+print\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].map((m) => m[1]).join('\n');
    expect(print).toMatch(/\.ed, \.pv > \.row, \.status, \.hold, \.pv > \.note \{ display: none !important; \}/);
    expect(print).toMatch(/\.frame canvas, \.frame:not\(\.whole\) canvas \{[^}]*max-height: none/);
  });
});
