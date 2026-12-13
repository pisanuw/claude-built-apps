/**
 * AC-10: `normalise` in TypeScript and `normalise_answer` in SQL agree on a table of raw answers, and `answerHash`
 * equals the SQL expression record_answer uses. Also the page's nickname and code rules (src/core/nickname.ts) against
 * join_group's, on the same lists (D-9).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { answerHash, newSalt, sha256Hex, toHex } from '../src/core/answers';
import { cleanCode, cleanNickname } from '../src/core/nickname';
import { normalise } from '../src/core/normalise';
import { LIBRARY } from '../src/engine';
import { S, startDb, uid, type Db } from './db';

const ROWS: [string, string][] = [
  ['42', '42'],
  ['  42  ', '42'],
  ['\t42\r\n', '42'],
  ['4 2', '4 2'],
  ['a   b', 'a b'],
  ['a \t\r\n b', 'a b'],
  ['ABC', 'abc'],
  ['MiXeD Case', 'mixed case'],
  ['+7', '7'],
  ['007', '7'],
  ['-0', '0'],
  ['+0', '0'],
  ['-000', '0'],
  ['000', '0'],
  ['-012', '-12'],
  ['-12', '-12'],
  ['+-7', '+-7'],
  ['--7', '--7'],
  ['7-', '7-'],
  ['1 000', '1 000'],
  ['1,000', '1,000'],
  ['1.50', '1.50'],
  ['٣', '٣'],
  ['É', 'É'],
  ['é', 'é'],
  ['İ', 'İ'],
  ['ß', 'ß'],
  [' 42 ', ' 42 '],
  ['  42', '  42'],
  ['7\r', '7'],
  ['\t', ''],
  ['', ''],
  ['x'.repeat(200), 'x'.repeat(200)],
  [`${'Ab '.repeat(66)}Ab`, `${'ab '.repeat(66)}ab`],
  ['１２', '１２'],
  ['  7', '  7'],
  ['seven', 'seven'],
  ['  Seven  Eight ', 'seven eight'],
  ['+', '+'],
  ['-', '-'],
  ['9007199254740993', '9007199254740993'],
  ['00000000000000000000000000000001', '1'],
];

let d: Db;
beforeAll(async () => {
  d = await startDb();
}, 60_000);

describe('AC-10: normalise in TypeScript and SQL', () => {
  it('has at least 36 rows and both agree with the expected value on every row', async () => {
    expect(ROWS.length).toBeGreaterThanOrEqual(36);
    const sql = await d.su<{ i: number; n: string }>(`select i, ${S}.normalise_answer(x) as n from unnest($1::text[]) with ordinality as t(x, i)`, [ROWS.map((r) => r[0])]);
    for (const [i, [raw, want]] of ROWS.entries()) {
      expect(normalise(raw), `TS ${JSON.stringify(raw)}`).toBe(want);
      expect(sql[i].n, `SQL ${JSON.stringify(raw)}`).toBe(want);
    }
  });

  it("answerHash(salt, stage, answer) equals encode(sha256(convert_to(salt || '|' || stage || '|' || normalised, 'UTF8')), 'hex')", async () => {
    const salt = '0123456789abcdef0123456789abcdef';
    for (const [raw] of ROWS) {
      for (const stage of [1, 2]) {
        const [row] = await d.su<{ h: string }>(
          `select encode(sha256(convert_to($1 || '|' || $2::int || '|' || ${S}.normalise_answer($3), 'UTF8')), 'hex') as h`,
          [salt, stage, raw],
        );
        expect(await answerHash(salt, stage, raw), JSON.stringify(raw)).toBe(row.h);
      }
    }
  });

  it("AC-28: every library puzzle's answers are already normal in both languages, and hash alike (p01 to p03)", async () => {
    const answers = LIBRARY.flatMap((p) => Array.from({ length: 100 }, (_, i) => p.generate(7 + i * 7919).answers).flat());
    const sql = await d.su<{ n: string; h: string }>(
      `select ${S}.normalise_answer(x) as n, encode(sha256(convert_to('00' || '|' || 1 || '|' || ${S}.normalise_answer(x), 'UTF8')), 'hex') as h from unnest($1::text[]) with ordinality as t(x, i) order by i`,
      [answers],
    );
    expect(answers.length).toBe(LIBRARY.length * 200);
    for (const [i, a] of answers.entries()) {
      expect(normalise(a)).toBe(a);
      expect(sql[i].n).toBe(a);
      expect(await answerHash('00', 1, a)).toBe(sql[i].h);
    }
  });

  it('a salt is 16 random bytes as 32 lower-case hex characters; sha256Hex hashes UTF-8', async () => {
    expect(newSalt()).toMatch(/^[0-9a-f]{32}$/);
    expect(newSalt((a) => a.fill(255))).toBe('f'.repeat(32));
    expect(toHex(new Uint8Array([0, 15, 16, 255]))).toBe('000f10ff');
    expect(await sha256Hex('é')).toBe((await d.su<{ h: string }>(`select encode(sha256(convert_to('é', 'UTF8')), 'hex') as h`))[0].h);
  });
});

describe('the nickname and code rules of the page and of join_group agree (AC-8, D-9, D-27)', () => {
  const cp = (...points: number[]) => String.fromCodePoint(...points);
  // R1.1-4: nicknames that draw nothing: Hangul fillers, combining marks alone or first, the grapheme joiner, the Arabic letter mark.
  const BLANK_LOOKING = [cp(0x3164, 0x3164), cp(0xffa0, 0xffa0), cp(0x115f, 0x1160), cp(0x301, 0x301, 0x301), cp(0x301) + 'ab', 'a' + cp(0x34f) + 'b', 'a' + cp(0x61c) + 'b', 'a' + cp(0x3164)];
  // Manager's acceptance of m1 (AC-8): symbols, ornaments, a space mark, an invisible separator, a mark of another
  // block first, a soft hyphen; and accepted, an ideographic space trimmed like a space.
  const NOT_LETTERS = [cp(0xa9c1, 0xf3a) + 'Pia' + cp(0xf3b, 0xa9c2), cp(0x6de, 0x6de), cp(0x1680, 0x1680), cp(0x180e, 0x180e), cp(0x93f) + 'ab', 'a' + cp(0xad) + 'b', 'Pia' + cp(0x2160), 'a' + cp(0xb2) + 'b'];
  const ACCEPTED = [cp(0x3000) + 'Pia', 'Rex' + cp(0x3000, 0xa0), cp(0x674e, 0x5c0f, 0x9f8d), 'देव', 'e' + cp(0x301) + 'va', 'Jo', 'n'.repeat(20), 'Ana_B-2.0', 'Ζωή', 'Пётр', 'محمد', 'שרה', 'राहुल', 'さくら', '김민준', 'Zoë Ö', 'İlkay', '  Spaced  ', 'a.b'];
  const REFUSED = ['J', ' J ', 'n'.repeat(21), 'Bad!', 'a@b', 'x😀y', 'tab\there', 'nbsp x', 'a€b', 'a™b', '<b>', 'a/b', '', 'Ann​ie', 'a×b', 'a　b', 'x\u{E0041}y', 'a,b', ...BLANK_LOOKING, ...NOT_LETTERS];

  it('the page accepts and refuses the same nicknames as the database', async () => {
    const owner = uid(0xabc);
    await d.addUser(owner);
    const g = await d.rpc<{ join_code: string }>(owner, 'create_group', ['Names', 'UTC', true]);
    let n = 0x5000;
    for (const nick of [...ACCEPTED, ...REFUSED]) {
      const who = uid(n++);
      await d.addUser(who);
      const r = await d.rpc<{ ok: boolean; code?: string; nickname?: string }>(who, 'join_group', [g.join_code, nick, true]);
      const page = cleanNickname(nick);
      expect(r.ok, JSON.stringify(nick)).toBe(ACCEPTED.includes(nick));
      expect(page === null, JSON.stringify(nick)).toBe(!r.ok);
      if (r.ok) expect(r.nickname).toBe(page);
      else expect(r.code).toBe('bad_nickname');
    }
  });

  it('a code is cleaned the same way: case, spaces and hyphens do not count', () => {
    expect(cleanCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(cleanCode('ab cd 23 45')).toBe('ABCD2345');
    expect(cleanCode('ABCD--2345')).toBe('ABCD2345');
  });
});
