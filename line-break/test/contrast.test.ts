/**
 * R1a.2-3 (AC-5, AC-30): the words past the edge of an overfull line keep at least 4.5:1 (WCAG 1.4.3) against both
 * stripes of their own hatching, in the light and the dark theme. axe does not measure text over a gradient, so the
 * colours are read from src/styles.css and the contrast is computed here, `color-mix(in srgb, …)` as the browser
 * mixes: channel by channel in sRGB.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const CSS = fs.readFileSync('src/styles.css', 'utf8');

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (rgb: number[]) => {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const mix = (a: number[], share: number, b: number[]) => a.map((c, i) => Math.round(c * share + b[i] * (1 - share)));

/** The value of a custom property in the block that starts at `selector`. */
function prop(selector: string, name: string): number[] {
  const start = CSS.indexOf(selector);
  expect(start).toBeGreaterThanOrEqual(0);
  const block = CSS.slice(start, CSS.indexOf('}', start));
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(block);
  if (!m) throw new Error(`${name} not in ${selector}`);
  return hex(m[1]);
}

describe('R1a.2-3: the hatched words past the edge', () => {
  const rule = /\.w\.past \{[^}]*\}/.exec(CSS)?.[0] ?? '';
  const share = Number(/color-mix\(in srgb, var\(--over-ink\) (\d+)%, var\(--over-bg\)\)/.exec(rule)?.[1]) / 100;

  it.each([
    ['light', ':root {'],
    ['dark', ":root[data-theme='dark'] {"],
    ['dark by the device', ":root:not([data-theme='light']) {"],
  ])('keep 4.5:1 on both stripes in the %s theme', (_name, selector) => {
    const ink = prop(selector, '--over-ink');
    const bg = prop(selector, '--over-bg');
    expect(rule).toContain('color: var(--over-ink)');
    expect(share).toBeGreaterThan(0);
    expect(contrast(ink, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink, mix(ink, share, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('draws the row hatching past the edge under the words, not over them', () => {
    expect(CSS).toMatch(/\.row-over \.txt \{ isolation: isolate; \}/);
    expect(/\.row-over \.txt::before \{[^}]*\}/.exec(CSS)?.[0]).toContain('z-index: -1');
  });

  it('computes contrast as WCAG does (black on white is 21:1; the review measured 4.16:1 at 30 %)', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast(hex('#8f2410'), mix(hex('#8f2410'), 0.3, hex('#fbe1d9')))).toBeCloseTo(4.16, 1);
  });
});
