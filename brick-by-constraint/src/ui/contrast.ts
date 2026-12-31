/**
 * Colours the views draw on a brick (AC-82, CR-3). One function,
 * `edgeColour`, gives the colour of a brick's outline, its studs and its flag
 * marks (AC-36) for the fill it is drawn on, in the theme's tokens: the
 * `--brick-outline` token where it reaches 3:1 against the fill, and
 * otherwise the dark or the light ink, whichever has more contrast with the
 * fill (one of them always reaches at least 4.3:1). The layer view's draw
 * list, the isometric view's display list (tops and its darkened sides), the
 * step drawings and, from M4, the turning view take their colours from here,
 * so no view has a colour of its own.
 *
 * Floats are fine here: this is the page, not `src/core/` (AC-4).
 */

/** The theme's colours a view reads from the CSS tokens. */
export interface ThemeColours {
  /** `--canvas-bg`. */
  readonly canvas: string;
  /** `--brick-outline`. */
  readonly outline: string;
  /** `--layer-below`. */
  readonly below: string;
}

/** The two inks the outline falls back to: near black and white. */
export const INK_DARK = '#111111';
export const INK_LIGHT = '#ffffff';
/**
 * The red of a floating brick's hatch (AC-36). It is the inner tone of a
 * two-tone line: it touches only the hatch's outer tone, which is
 * `edgeColour` of the fill, and reaches 3:1 against each colour that can be
 * (both tokens and both inks; test/m3-contrast.test.ts).
 */
export const FLAG_RED = '#e00000';

/** The least contrast an outline, a stud or a flag mark has against what it is drawn on. */
export const MIN_CONTRAST = 3;

/** Red, green and blue (0 to 255) of `#rrggbb`, `#rgb` or `rgb(r, g, b)`; black for anything else. */
export function rgbOf(colour: string): [number, number, number] {
  const c = colour.trim();
  const long = /^#([0-9a-f]{6})$/i.exec(c);
  if (long) {
    const n = parseInt(long[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (short) return [parseInt(short[1] + short[1], 16), parseInt(short[2] + short[2], 16), parseInt(short[3] + short[3], 16)];
  const fn = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(c);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  return [0, 0, 0];
}

const channel = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

/** WCAG relative luminance. */
export function luminance(colour: string): number {
  const [r, g, b] = rgbOf(colour);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The colour of a brick's outline, studs and flag marks, drawn on `fill`
 * (AC-82 (a)): the theme's outline token when it reaches 3:1 against the
 * fill, else the ink with the higher contrast.
 */
export function edgeColour(fill: string, theme: Pick<ThemeColours, 'outline'>): string {
  if (contrast(theme.outline, fill) >= MIN_CONTRAST) return theme.outline;
  return contrast(INK_DARK, fill) >= contrast(INK_LIGHT, fill) ? INK_DARK : INK_LIGHT;
}

/** A colour mixed toward black by `f` (0 to 1): the isometric view's side faces (25 % and 45 %). */
export function shade(colour: string, f: number): string {
  const [r, g, b] = rgbOf(colour);
  const ch = (v: number) => Math.round(v * (1 - f));
  return `rgb(${ch(r)}, ${ch(g)}, ${ch(b)})`;
}

/** The isometric view's side shades: the -u side ("left") and the -v side ("right"). */
export const SIDE_SHADE = { left: 0.25, right: 0.45 } as const;

/** A colour mixed toward another by `f` (0: the first, 1: the second); the step drawings' bricks placed before. */
export function mix(colour: string, toward: string, f: number): string {
  const a = rgbOf(colour);
  const b = rgbOf(toward);
  const ch = (k: number) => Math.round(a[k] + (b[k] - a[k]) * f);
  return `rgb(${ch(0)}, ${ch(1)}, ${ch(2)})`;
}
