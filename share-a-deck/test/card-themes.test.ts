/**
 * AC-31: the four card themes, computed from the stylesheet's tokens in the light and the dark page theme. The word
 * on the card meets 4.5:1 in every pair; the feedback colours carry their own text colour, and the stylesheet ties each
 * theme's card and text to the same tokens. e2e/m2.spec.ts reads the computed colours and `animation-name` in Chromium.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHOICES } from '../src/core/settings';

const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = (re: RegExp): Record<string, string> =>
  Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const light = tokens(/:root\s*\{([^}]*)\}/);
const dark = { ...light, ...tokens(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/) };
const darkDevice = { ...light, ...tokens(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/) };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The tokens a theme's card and word use: Sunrise is the base pair, the others their own. */
const pair = (theme: string): [string, string] => (theme === 'sunrise' ? ['--on-card', '--card'] : [`--on-card-${theme}`, `--card-${theme}`]);

describe('AC-31 the card themes', () => {
  it('are the four the criterion names', () => {
    expect(CHOICES.theme).toEqual(['sunrise', 'ocean', 'meadow', 'midnight']);
  });

  it('the word meets 4.5:1 on the card in every theme, in the light and the dark page theme', () => {
    const seen: string[] = [];
    for (const [page, t] of [
      ['light', light],
      ['dark', dark],
      ['dark (device)', darkDevice],
    ] as const) {
      for (const theme of CHOICES.theme) {
        const [fg, bg] = pair(theme);
        expect(t[fg], `${page} ${fg}`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(t[bg], `${page} ${bg}`).toMatch(/^#[0-9a-f]{6}$/i);
        const r = contrast(t[fg], t[bg]);
        expect(r, `${page} ${theme}: ${t[fg]} on ${t[bg]}`).toBeGreaterThanOrEqual(4.5);
        seen.push(`${page} ${theme} ${r.toFixed(1)}`);
      }
      // The feedback's own pairs, shown on the card.
      expect(contrast(t['--on-correct'], t['--correct'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--on-pass'], t['--pass'])).toBeGreaterThanOrEqual(4.5);
    }
    expect(seen).toHaveLength(12);
    // Each theme differs from the others in both page themes.
    for (const t of [light, dark]) expect(new Set(CHOICES.theme.map((th) => t[pair(th)[1]])).size).toBe(4);
  });

  it('the stylesheet puts each theme’s pair on the card, and the word takes the card’s text colour', () => {
    for (const theme of ['ocean', 'meadow', 'midnight']) {
      const rule = css.match(new RegExp(`\\.word-card\\[data-card="${theme}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? '';
      expect(rule, theme).toMatch(new RegExp(`--card:\\s*var\\(--card-${theme}\\)`));
      expect(rule, theme).toMatch(new RegExp(`--on-card:\\s*var\\(--on-card-${theme}\\)`));
    }
    const card = css.match(/\.word-card\s*\{([^}]*)\}/)![1];
    expect(card).toMatch(/background:\s*var\(--card\)/);
    expect(card).toMatch(/color:\s*var\(--on-card\)/);
    expect(css).toMatch(/\.feedback-correct\s*\{\s*background:\s*var\(--correct\);\s*color:\s*var\(--on-correct\);/);
    expect(css).toMatch(/\.feedback-pass\s*\{\s*background:\s*var\(--pass\);\s*color:\s*var\(--on-pass\);/);
  });
});
