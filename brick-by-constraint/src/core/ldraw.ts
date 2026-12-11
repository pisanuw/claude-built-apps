/**
 * The LDraw file (AC-10; SPEC section 4, "LDraw positions"). Checked on day 1
 * against the LDraw file format 1.0.2 (ldraw.org article 218) and the parts'
 * own files (build/DECISIONS.md, D-3, D-4):
 * - LDraw is right-handed with -Y up; a part's origin is the middle of its top
 *   face, Y pointing down through its 24-unit height; one stud is 20 units;
 * - the eleven parts have their long side along X and the short side along Z;
 * - lines end with CR LF.
 *
 * A brick with first cell (x, y), footprint w along x and d along y, in layer
 * z, goes at X = 20x + 10w, Y = -24(z + 1), Z = 20y + 10d. The map from a
 * cell's (x, y, z) to (X, Y, Z) has the linear part [20 0 0; 0 0 -24; 0 20 0],
 * whose determinant is 9,600 > 0, so the right-handed model stays itself, not
 * its mirror image. A brick whose long side runs along y turns a quarter about
 * the vertical axis. Integers only.
 */
import { kindOfBrick, sortBricks, type Brick } from './tiling';
import { colour } from './palette';
import { buildSteps } from './steps';

export const AUTHOR = 'Brick by Constraint';

/** The identity, for a brick whose long side runs along x (and a square one). */
export const ALONG_X = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;
/** A quarter turn about Y (determinant 1): the part's X goes to Z, its Z to -X. */
export const ALONG_Y = [0, 0, -1, 0, 1, 0, 1, 0, 0] as const;

/** The model's name with every control character (and line or paragraph separator) taken out. */
export function cleanName(name: string): string {
  let out = '';
  for (const ch of name) {
    const c = ch.charCodeAt(0);
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) continue;
    out += ch;
  }
  return out.trim();
}

/** Letters, digits and dashes, at most 40 characters, "model" if nothing is left. */
export function safeFileName(name: string): string {
  const s = name
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return s || 'model';
}

/** One type-1 line, without its line end. */
export function brickLine(b: Brick): string {
  const kind = kindOfBrick(b);
  if (!kind) throw new RangeError(`Not a brick kind: ${b.w} by ${b.d}`);
  const m = b.d > b.w ? ALONG_Y : ALONG_X;
  const X = 20 * b.x + 10 * b.w;
  const Y = -24 * (b.z + 1);
  const Z = 20 * b.y + 10 * b.d;
  return `1 ${colour(b.c).code} ${X} ${Y} ${Z} ${m.join(' ')} ${kind.part}.dat`;
}

/**
 * The words that make a type-0 line a command rather than a title: the LDraw
 * format's own meta commands (STEP, WRITE, PRINT, CLEAR, PAUSE, SAVE), the
 * multi-part file's (FILE, NOFILE), back-face culling's (BFC), the header's
 * (Name:, Author:) and the common unofficial ones (ROTSTEP, MLCAD, LPUB,
 * LDCAD, GHOST). Every `!` command is caught by its first character.
 */
export const META_WORDS = ['STEP', 'WRITE', 'PRINT', 'CLEAR', 'PAUSE', 'SAVE', 'FILE', 'NOFILE', 'BFC', 'NAME:', 'AUTHOR:', 'ROTSTEP', 'MLCAD', 'LPUB', 'LDCAD', 'GHOST'];

/**
 * The title line's text (R1.1-2, D-4): the name with control characters
 * taken out, without leading `!`, and with "Model" put before a first word
 * that LDraw reads as a command, so a name can never be a command on the
 * first line: "!COLOUR Red ..." gives "COLOUR Red ...", "STEP 1" gives
 * "Model STEP 1". "Model" when nothing is left.
 */
export function ldrawTitle(name: string): string {
  const t = cleanName(name).replace(/^[!\s]+/, '');
  if (t === '') return 'Model';
  const first = t.split(/\s/)[0].toUpperCase();
  return META_WORDS.includes(first) ? `Model ${t}` : t;
}

/** The comment line of a file whose model has a floating brick (AC-43). */
export const FALLS_COMMENT = '0 // This model has floating pieces and will fall.';

/**
 * The file: `0 <name>`, `0 Name: <file name>.ldr`, `0 Author: Brick by
 * Constraint`, then one type-1 line per brick in build order with `0 STEP`
 * after each step (AC-43). A model with a floating brick has no steps: its
 * lines are in the tiling order (layer, then y, then x), with no `0 STEP`
 * and the comment line `FALLS_COMMENT` before them.
 */
export function toLDraw(bricks: readonly Brick[], name: string): string {
  const title = ldrawTitle(name);
  const lines = [`0 ${title}`, `0 Name: ${safeFileName(name)}.ldr`, `0 Author: ${AUTHOR}`];
  const steps = buildSteps(bricks);
  if (steps.ok) {
    for (const step of steps.steps) lines.push(...step.bricks.map(brickLine), '0 STEP');
  } else lines.push(FALLS_COMMENT, ...sortBricks(bricks).map(brickLine));
  return `${lines.join('\r\n')}\r\n`;
}
