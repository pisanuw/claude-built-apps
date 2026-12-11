/**
 * The 16 colours (SPEC section 4, "Palette"), in the order the layer text
 * numbers them: `1` to `9`, then `a` to `g`. Codes and hex values are LDraw's
 * own (LDConfig.ldr, update 2026-11-09), checked by hand on day 1
 * (build/DECISIONS.md, D-3). The names are the spec's: LDraw spells the two
 * greys "Grey"; the parts list keeps the spec's "Gray".
 */

export interface PaletteEntry {
  /** 1 to 16: the cell value in a model and the colour of a brick. */
  readonly index: number;
  readonly name: string;
  /** The LDraw colour code written in a type-1 line. */
  readonly code: number;
  /** `#rrggbb`, LDraw's VALUE. A content colour: it does not change with the theme. */
  readonly hex: string;
  /** The character that stands for this colour in the layer text. */
  readonly char: string;
}

const ROWS: readonly (readonly [string, number, string])[] = [
  ['Black', 0, '#1b2a34'],
  ['White', 15, '#f4f4f4'],
  ['Light Bluish Gray', 71, '#969696'],
  ['Dark Bluish Gray', 72, '#646464'],
  ['Red', 4, '#b40000'],
  ['Dark Red', 320, '#720012'],
  ['Orange', 25, '#d67923'],
  ['Yellow', 14, '#fac80a'],
  ['Tan', 19, '#d7ba8c'],
  ['Reddish Brown', 70, '#5f3109'],
  ['Green', 2, '#00852b'],
  ['Dark Green', 288, '#00451a'],
  ['Lime', 27, '#a5ca18'],
  ['Blue', 1, '#1e5aa8'],
  ['Dark Blue', 272, '#19325a'],
  ['Magenta', 26, '#901f76'],
];

/** The characters of the layer text for colours 1 to 16, in order. */
export const COLOUR_CHARS = '123456789abcdefg';

export const PALETTE: readonly PaletteEntry[] = ROWS.map(([name, code, hex], i) => ({ index: i + 1, name, code, hex, char: COLOUR_CHARS[i] }));

/** The entry for a colour index 1 to 16; throws on anything else (a caller's bug, not input). */
export function colour(index: number): PaletteEntry {
  const e = PALETTE[index - 1];
  if (!e || index < 1) throw new RangeError(`No colour ${index}`);
  return e;
}

function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const RGB = PALETTE.map((p) => rgbOf(p.hex));

/** The palette entry nearest to (r, g, b) by squared distance in RGB; a tie goes to the lower index. */
export function nearestColour(r: number, g: number, b: number): PaletteEntry {
  let best = 0;
  let bestD = -1;
  for (let i = 0; i < RGB.length; i += 1) {
    const dr = RGB[i][0] - r;
    const dg = RGB[i][1] - g;
    const db = RGB[i][2] - b;
    const d = dr * dr + dg * dg + db * db;
    if (bestD < 0 || d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return PALETTE[best];
}
