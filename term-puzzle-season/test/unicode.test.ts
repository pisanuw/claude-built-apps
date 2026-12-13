/**
 * Manager's acceptance of m1, AC-6 and AC-8 (D-27): the generated ranges of src/core/unicode-ranges.ts against this
 * runtime's Unicode properties, every code point from U+0080 to U+10FFFF walked; and the classes in 0001 against the
 * same ranges, so join_group, create_group and the three name checks read text exactly as the page does.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanNickname, nicknameChar } from '../src/core/nickname';
import { cleanName, inRanges, isBlank, trimWhiteSpace } from '../src/core/text';
import { DEFAULT_IGNORABLE, MARKS, NICKNAME_LETTERS, UNICODE_VERSION, WHITE_SPACE } from '../src/core/unicode-ranges';

const nick = /^[\p{L}\p{M}\p{Nd}]$/u;
const di = /^\p{Default_Ignorable_Code_Point}$/u;
const ws = /^\p{White_Space}$/u;
const mark = /^\p{M}$/u;
const unassigned = /^\p{Cn}$/u;

/** Compares two Unicode versions such as "15.1" and "17.0": negative when a is older. */
function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/**
 * Whether the generated list (`got`) agrees with the runtime's property (`want`) for one code point (review R1.F1-3).
 * On the same Unicode they must be equal. On a newer runtime, letters assigned since may be missing from the list,
 * never extra. On an older runtime, the code points it has not assigned yet (`\p{Cn}` there) are skipped, and every
 * other one must agree.
 */
function agrees(runtime: string, generated: string, got: boolean, want: boolean, c: string): boolean {
  const cmp = compareVersions(runtime, generated);
  if (cmp === 0) return got === want;
  if (cmp > 0) return !(got && !want);
  return unassigned.test(c) || got === want;
}
const RUNTIME = process.versions.unicode ?? UNICODE_VERSION;
const each = (fn: (cp: number, c: string) => void) => {
  for (let cp = 0x80; cp <= 0x10ffff; cp++) if (cp < 0xd800 || cp > 0xdfff) fn(cp, String.fromCodePoint(cp));
};

describe('the comparison tolerates another Unicode version (review R1.F1-3)', () => {
  it('orders versions and applies the rule for the same, a newer and an older runtime', () => {
    expect(compareVersions('15.1', '17.0')).toBeLessThan(0);
    expect(compareVersions('17.0', '17.0')).toBe(0);
    expect(compareVersions('17.1', '17.0')).toBeGreaterThan(0);
    expect(compareVersions('17', '17.0')).toBe(0);
    const letter = 'a';
    const unassignedHere = String.fromCodePoint(0xfffe); // a noncharacter is Cn on every version
    expect(agrees('17.0', '17.0', true, false, letter)).toBe(false);
    expect(agrees('17.0', '17.0', false, true, letter)).toBe(false);
    expect(agrees('18.0', '17.0', false, true, letter)).toBe(true); // a letter assigned since: missing, allowed
    expect(agrees('18.0', '17.0', true, false, letter)).toBe(false); // extra: never
    expect(agrees('15.1', '17.0', true, false, unassignedHere)).toBe(true); // not assigned on the older runtime: skipped
    expect(agrees('15.1', '17.0', true, false, letter)).toBe(false);
    expect(agrees('15.1', '17.0', false, true, letter)).toBe(false);
  });
});

describe('the generated ranges agree with Unicode', () => {
  it(`were generated from this runtime's Unicode (${process.versions.unicode}); a newer runtime only adds letters`, () => {
    expect(UNICODE_VERSION).toMatch(/^\d+\.\d+$/);
    expect(NICKNAME_LETTERS.length).toBe(789);
  });

  it('a nickname character beyond ASCII is exactly L, M or Nd and not Default_Ignorable, over every code point from U+0080 to U+10FFFF', () => {
    const wrong: string[] = [];
    each((cp, c) => {
      const want = nick.test(c) && !di.test(c);
      const got = nicknameChar(cp);
      // On another Unicode version, newly assigned letters may be missing from the list, never extra.
      if (!agrees(RUNTIME, UNICODE_VERSION, got, want, c)) wrong.push(cp.toString(16));
    });
    expect(wrong.slice(0, 20)).toEqual([]);
  });

  it('White_Space, Default_Ignorable and the marks, over every code point', () => {
    const wrong: string[] = [];
    each((cp, c) => {
      for (const [list, re] of [[WHITE_SPACE, ws], [DEFAULT_IGNORABLE, di], [MARKS, mark]] as const) {
        const got = inRanges(cp, list);
        if (!agrees(RUNTIME, UNICODE_VERSION, got, re.test(c), c)) wrong.push(`${cp.toString(16)} ${re.source}`);
      }
    });
    expect(wrong.slice(0, 20)).toEqual([]);
    for (let cp = 0; cp < 0x80; cp++) expect(inRanges(cp, WHITE_SPACE), cp.toString(16)).toBe(ws.test(String.fromCodePoint(cp)));
  });
});

describe('the classes in 0001 are the generated ranges', () => {
  const sql = fs.readFileSync('supabase/migrations/0001_init.sql', 'utf8');
  const cpOf = (e: string) => parseInt(e.slice(2), 16);
  const parse = (body: string) => [...body.matchAll(/(\\[uU][0-9A-F]+)(?:-(\\[uU][0-9A-F]+))?/g)].map((m) => [cpOf(m[1]), cpOf(m[2] ?? m[1])]);
  const plain = (list: readonly (readonly [number, number])[]) => list.map(([a, b]) => [a, b]);
  const WS = plain(WHITE_SPACE);

  it('every name and title check, create_group and join_group trim White_Space and find blanks by White_Space and Default_Ignorable', () => {
    // normalise_answer keeps section 4's own white space for answers (space, tab, CR, LF); the others are generated.
    const trims = [...sql.matchAll(/'\^\[([^\]]+)\]\+\|\[([^\]]+)\]\+\$'/g)].filter((m) => m[1].includes('\\u'));
    expect(trims).toHaveLength(2); // create_group's name, join_group's nickname
    for (const m of trims) expect([parse(m[1]), parse(m[2])]).toEqual([WS, WS]);
    const edges = [...sql.matchAll(/(\w+) !~ '\^\[([^\]]+)\]\|\[([^\]]+)\]\$'/g)];
    expect(edges.map((m) => m[1]).sort()).toEqual(['name', 'name', 'nickname', 'title']);
    for (const m of edges) expect([parse(m[2]), parse(m[3])]).toEqual([WS, WS]);
    const blanks = [...sql.matchAll(/(\w+) [!]?~ '\[\^([^\]]+)\]'/g)];
    expect(blanks.map((m) => m[1]).sort()).toEqual(['clean_name', 'name', 'name', 'title']);
    for (const m of blanks) expect(parse(m[2])).toEqual([...WS, ...plain(DEFAULT_IGNORABLE)]);
  });

  it("join_group's nickname class is the ASCII set and the letters; its first-character class is the marks", () => {
    const allowed = /nick !~ '\^\[A-Za-z0-9 _\.([^\]]+)-\]\+\$'/.exec(sql)![1];
    expect(parse(allowed)).toEqual(plain(NICKNAME_LETTERS));
    const first = /nick ~ '\^\[([^\]]+)\]'/.exec(sql)![1];
    expect(parse(first)).toEqual(plain(MARKS));
  });
});

describe('names and nicknames read the way the page shows them', () => {
  const cp = (...p: number[]) => String.fromCodePoint(...p);

  it('a name of White_Space and Default_Ignorable characters only is blank; the trim is of White_Space', () => {
    for (const blank of ['', ' ', cp(0x3000), cp(0x3000, 0x3000), cp(0xa0), cp(0x200b), cp(0x3164), '\t' + cp(0x2028), cp(0xfeff, 0x200d)]) {
      expect(isBlank(trimWhiteSpace(blank)), JSON.stringify(blank)).toBe(true);
      expect(cleanName(blank, 60), JSON.stringify(blank)).toBeNull();
    }
    expect(cleanName(cp(0x3000) + 'CS101' + cp(0x3000), 60)).toBe('CS101');
    expect(cleanName(cp(0xa0) + 'Two' + cp(0x3000) + 'words' + cp(0x85), 60)).toBe('Two' + cp(0x3000) + 'words');
    expect(cleanName(cp(0x200b) + 'x', 60)).toBe(cp(0x200b) + 'x');
    expect(cleanName('n'.repeat(60), 60)).toBe('n'.repeat(60));
    expect(cleanName('n'.repeat(61), 60)).toBeNull();
    expect(cleanName(` ${'n'.repeat(60)}${cp(0x3000)}`, 60)).toBe('n'.repeat(60));
  });

  it('a nickname is trimmed of White_Space, and never starts with a mark of any block', () => {
    expect(cleanNickname(cp(0x3000) + 'Pia')).toBe('Pia');
    expect(cleanNickname(cp(0x93f) + 'ab')).toBeNull();
    expect(cleanNickname('a' + cp(0x93f) + 'b')).toBe('a' + cp(0x93f) + 'b');
    expect(cleanNickname(cp(0x6de, 0x6de))).toBeNull();
  });
});

describe('the helpers take any length and the generator writes only when run (review R1.F1-5)', () => {
  it('trimWhiteSpace slices a 300,000-character string without a RangeError, and keeps astral characters whole', () => {
    const long = `\u3000 ${'x'.repeat(300_000)}\u00a0\n`;
    expect(trimWhiteSpace(long)).toBe('x'.repeat(300_000));
    expect(cleanName(long, 60)).toBeNull();
    expect(trimWhiteSpace(' 😀a😀 ')).toBe('😀a😀');
    expect(trimWhiteSpace('😀')).toBe('😀');
    expect(trimWhiteSpace('  ')).toBe('');
    expect(trimWhiteSpace('')).toBe('');
    expect(trimWhiteSpace(' a b ')).toBe('a b');
    // A lone surrogate at the end is not white space and stays.
    expect(trimWhiteSpace('a\ud83d')).toBe('a\ud83d');
  });

  it('importing scripts/unicode-ranges.mjs leaves src/core/unicode-ranges.ts as it is', async () => {
    const file = new URL('../src/core/unicode-ranges.ts', import.meta.url);
    const before = fs.statSync(file).mtimeMs;
    const text = fs.readFileSync(file, 'utf8');
    const script = new URL('../scripts/unicode-ranges.mjs', import.meta.url).href;
    const mod = (await import(/* @vite-ignore */ script)) as Record<string, unknown>;
    expect(Object.keys(mod)).toEqual([]);
    expect(fs.statSync(file).mtimeMs).toBe(before);
    expect(fs.readFileSync(file, 'utf8')).toBe(text);
  });

  it('run by node from a folder whose path has a space and a non-ASCII letter, the script still runs (R1.F1-5, reopened)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tps scripts é '));
    try {
      const copy = path.join(dir, 'unicode-ranges.mjs');
      fs.copyFileSync(new URL('../scripts/unicode-ranges.mjs', import.meta.url), copy);
      const out = execFileSync(process.execPath, [copy, '--sql'], { encoding: 'utf8' });
      expect(out).toMatch(/^WHITE_SPACE: /m);
      expect(out).toMatch(/^NICKNAME_LETTERS: /m);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
