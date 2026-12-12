/**
 * Manager's acceptance of m1, AC-6 and AC-8 (D-27): the generated ranges of src/core/unicode-ranges.ts against this
 * runtime's Unicode properties, every code point from U+0080 to U+10FFFF walked; and the classes in 0001 against the
 * same ranges, so join_group, create_group and the three name checks read text exactly as the page does.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanNickname, nicknameChar } from '../src/core/nickname';
import { cleanName, inRanges, isBlank, trimWhiteSpace } from '../src/core/text';
import { DEFAULT_IGNORABLE, MARKS, NICKNAME_LETTERS, UNICODE_VERSION, WHITE_SPACE } from '../src/core/unicode-ranges';

const nick = /^[\p{L}\p{M}\p{Nd}]$/u;
const di = /^\p{Default_Ignorable_Code_Point}$/u;
const ws = /^\p{White_Space}$/u;
const mark = /^\p{M}$/u;
const SAME_VERSION = process.versions.unicode === UNICODE_VERSION;
const each = (fn: (cp: number, c: string) => void) => {
  for (let cp = 0x80; cp <= 0x10ffff; cp++) if (cp < 0xd800 || cp > 0xdfff) fn(cp, String.fromCodePoint(cp));
};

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
      if (SAME_VERSION ? got !== want : got && !want) wrong.push(cp.toString(16));
    });
    expect(wrong.slice(0, 20)).toEqual([]);
  });

  it('White_Space, Default_Ignorable and the marks, over every code point', () => {
    const wrong: string[] = [];
    each((cp, c) => {
      for (const [list, re] of [[WHITE_SPACE, ws], [DEFAULT_IGNORABLE, di], [MARKS, mark]] as const) {
        const got = inRanges(cp, list);
        if (SAME_VERSION ? got !== re.test(c) : got && !re.test(c)) wrong.push(`${cp.toString(16)} ${re.source}`);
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
