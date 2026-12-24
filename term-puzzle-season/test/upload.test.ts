/**
 * AC-45: `parseUpload` in src/core/upload.ts (RFC 4180, the two headers, the limits, the byte order mark, `\n` and
 * `\r\n`, repeated inputs, and 2,000 random strings that never throw or loop), and the pool rows an upload makes in the
 * page (AC-46: the salts, the stage hashes and the input's hash; the batches of AC-48's appends).
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { answerHash } from '../src/core/answers';
import limits from '../src/core/limits.json' with { type: 'json' };
import { normalise } from '../src/core/normalise';
import { hasBadCharacter, insertUpload, parseUpload, uploadBatches, uploadRows, utf8Length, type UploadResult } from '../src/core/upload';

const ok = (r: UploadResult) => {
  if (!r.ok) throw new Error(`expected pairs, got ${r.message}`);
  return r;
};
/**
 * How the time of `run` grows with the size of its input: one run at `size` against 16 runs at a 16th of it. The work is
 * the same when the time is linear, so the ratio is about 1, and about 16 when it is quadratic. Both sides take about as
 * long, so a slow runner or coverage weighs on both; they are timed in turn, five times, and the least of each is kept.
 */
const GROWTH_LIMIT = 4; // the geometric middle of 1 and 16
function growth(size: number, make: (size: number) => string, run: (text: string) => unknown): number {
  const big = make(size);
  const small = make(size / 16);
  const time = (text: string, times: number) => {
    const t0 = performance.now();
    for (let k = 0; k < times; k++) run(text);
    return performance.now() - t0;
  };
  time(small, 16); // warm up, so the first small runs are not timed cold
  let bigBest = Infinity;
  let smallBest = Infinity;
  for (let k = 0; k < 5; k++) {
    smallBest = Math.min(smallBest, time(small, 16));
    bigBest = Math.min(bigBest, time(big, 1));
  }
  return bigBest / smallBest;
}
const err = (r: UploadResult) => {
  if (r.ok) throw new Error('expected an error');
  return r;
};

describe('AC-45: parseUpload reads the two headers and RFC 4180 fields', () => {
  it('one stage: input,answer1', () => {
    const r = ok(parseUpload('input,answer1\n3 4 5,12\n1 1,2\n'));
    expect(r.stages).toBe(1);
    expect(r.pairs).toEqual([
      { line: 2, input: '3 4 5', answers: ['12'] },
      { line: 3, input: '1 1', answers: ['2'] },
    ]);
    expect(r.repeats).toBe(0);
  });

  it('two stages: input,answer1,answer2, with no line break after the last row', () => {
    const r = ok(parseUpload('input,answer1,answer2\nabc,3,cba'));
    expect(r.stages).toBe(2);
    expect(r.pairs).toEqual([{ line: 2, input: 'abc', answers: ['3', 'cba'] }]);
  });

  it('quoted fields hold commas, doubled quotes and line breaks; the line numbers count the breaks inside them', () => {
    const text = 'input,answer1,answer2\n"1,2,3\n4,5,6",21,"say ""hi"""\n"x",y,z\n';
    const r = ok(parseUpload(text));
    expect(r.pairs).toEqual([
      { line: 2, input: '1,2,3\n4,5,6', answers: ['21', 'say "hi"'] },
      { line: 4, input: 'x', answers: ['y', 'z'] },
    ]);
  });

  it('ignores a byte order mark, and reads \\r\\n as \\n, also inside a quoted field', () => {
    const unix = parseUpload('input,answer1\n"a\nb",1\nc,2\n');
    const windows = parseUpload('\uFEFFinput,answer1\r\n"a\r\nb",1\r\nc,2\r\n');
    expect(ok(windows)).toEqual(ok(unix));
    expect(ok(windows).pairs[0].input).toBe('a\nb');
    expect(ok(windows).pairs[1].line).toBe(4);
  });

  it('accepts the header in any case and with spaces around its names; skips blank lines anywhere', () => {
    const r = ok(parseUpload('\n Input , Answer1 \n\n7 8,15\n\n\n9,9\n'));
    expect(r.pairs.map((p) => [p.line, p.input])).toEqual([
      [4, '7 8'],
      [7, '9'],
    ]);
  });

  it('keeps a quote inside an unquoted field as an ordinary character, and the field as written', () => {
    expect(ok(parseUpload('input,answer1\nsay "hi" twice,  42 \n')).pairs[0]).toEqual({ line: 2, input: 'say "hi" twice', answers: ['  42 '] });
  });
});

describe('AC-45: named errors with their line numbers', () => {
  const cases: [string, string, string][] = [
    ['the answer is empty (the criterion\'s own sentence)', 'input,answer1\na,1\nb,2\nc,   \n', 'Line 4: the answer is empty.'],
    ['the stage 2 answer is empty', 'input,answer1,answer2\na,1,\n', 'Line 2: the stage 2 answer is empty.'],
    ['the input is empty', 'input,answer1\n  ,1\n', 'Line 2: the input is empty.'],
    ['a wrong header', 'question,answer\na,1\n', 'Line 1: the first line must be input,answer1 or input,answer1,answer2.'],
    ['a header of three answers', 'input,answer1,answer2,answer3\n', 'Line 1: the first line must be input,answer1 or input,answer1,answer2.'],
    ['too few fields', 'input,answer1,answer2\na,1\n', 'Line 2: expected 3 fields, found 2.'],
    ['a trailing comma is one field more', 'input,answer1\na,1,\n', 'Line 2: expected 2 fields, found 3.'],
    ['a quoted field never closed, named at its own line', 'input,answer1\nok,1\n"a\nb,2\n', 'Line 3: a quoted field is not closed.'],
    ['text after a closing quote', 'input,answer1\n"a"b,1\n', 'Line 2: after a closing quote there must be a comma or the end of the line.'],
    ['the same input with a different answer', 'input,answer1\nx y,1\nz,2\nx y,3\n', 'Line 4: this input is also on line 2, with a different answer.'],
    ['a stage 2 answer that differs makes it a different answer', 'input,answer1,answer2\nq,1,2\nq,1,3\n', 'Line 3: this input is also on line 2, with a different answer.'],
    ['an empty file', '', 'The file is empty. It needs the header input,answer1 or input,answer1,answer2 and one pair a line.'],
    ['only a byte order mark and blank lines', '\uFEFF\r\n\n', 'The file is empty. It needs the header input,answer1 or input,answer1,answer2 and one pair a line.'],
    ['a header and nothing else', 'input,answer1\r\n', 'The file has a header but no pairs.'],
    ['a NUL character', 'input,answer1\na\u0000b,1\n', 'Line 2: a field holds a character that cannot be stored.'],
    ['a lone surrogate in an answer', 'input,answer1\nab,\uD800\n', 'Line 2: a field holds a character that cannot be stored.'],
  ];
  for (const [name, text, sentence] of cases)
    it(name, () => {
      expect(err(parseUpload(text)).message).toBe(sentence);
    });

  it('carries the code, the line and the detail beside the sentence', () => {
    expect(err(parseUpload('input,answer1\nx,1\nx,2\n'))).toMatchObject({ ok: false, code: 'same_input', line: 3, detail: 2 });
    expect(err(parseUpload('input,answer1,answer2\na,1\n'))).toMatchObject({ code: 'field_count', line: 2, detail: 3, found: 2 });
    expect(err(parseUpload(''))).toMatchObject({ code: 'empty_file', line: null });
  });
});

describe('AC-45: repeated rows, and answers compared as normalise reads them', () => {
  it('a row repeated with the same answers is left out and counted; " 007 " and "7" are the same answer', () => {
    const r = ok(parseUpload('input,answer1\nx,7\ny,8\nx, 007 \nx,+7\n'));
    expect(r.pairs.map((p) => p.input)).toEqual(['x', 'y']);
    expect(r.repeats).toBe(2);
  });

  it('inputs are compared as written: a different space makes a different input (the database compares the text\'s hash)', () => {
    expect(ok(parseUpload('input,answer1\nx,1\nx ,2\n')).pairs).toHaveLength(2);
  });
});

describe('AC-45: the limits, each at its edge', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => `in${i},${i}`).join('\n');
  it('500 pairs are accepted and the 501st is refused at its line', () => {
    expect(ok(parseUpload(`input,answer1\n${rows(500)}\n`)).pairs).toHaveLength(500);
    expect(err(parseUpload(`input,answer1\n${rows(501)}\n`))).toMatchObject({ code: 'too_many_pairs', line: 502, message: 'Line 502: a puzzle can have at most 500 pairs, and this is the 501st.' });
    // Repeated rows do not count towards the 500.
    expect(ok(parseUpload(`input,answer1\n${rows(500)}\nin0,0\nin1,1\n`)).repeats).toBe(2);
  });

  it('an input of 20 KB (20,480 bytes of UTF-8) is accepted and one byte more is refused', () => {
    const at = 'é'.repeat(10_240); // two bytes each
    expect(utf8Length(at)).toBe(20_480);
    expect(ok(parseUpload(`input,answer1\n${at},1\n`)).pairs[0].input).toBe(at);
    expect(err(parseUpload(`input,answer1\n${at}a,1\n`)).message).toBe('Line 2: an input can be at most 20 KB.');
  });

  it('an answer of 200 characters is accepted and 201 refused, counted as normalise reads it', () => {
    const a200 = 'ü'.repeat(200);
    expect(ok(parseUpload(`input,answer1\nx,  ${a200}  \n`)).pairs[0].answers).toEqual([`  ${a200}  `]);
    expect(err(parseUpload(`input,answer1\nx,${a200}ü\n`)).message).toBe('Line 2: the answer is longer than 200 characters.');
    expect(err(parseUpload(`input,answer1,answer2\nx,1,${'z'.repeat(201)}\n`)).message).toBe('Line 2: the stage 2 answer is longer than 200 characters.');
  });

  it('a file of 2 MB (2,097,152 bytes) is read; one byte more is refused before any parsing', () => {
    const head = 'input,answer1\n';
    const parts: string[] = [head];
    let size = head.length;
    let i = 0;
    while (size < limits.uploadFileBytesMax) {
      const left = limits.uploadFileBytesMax - size;
      const suffix = `,${i % 10}\n`;
      // Each row's input is unique (its number first) and at most 20 KB.
      const room = Math.min(20_000, left - suffix.length);
      const tag = `${i}:`;
      const body = room > tag.length + 100 || left - suffix.length <= 20_000 ? tag + 'x'.repeat(Math.max(0, room - tag.length)) : '';
      parts.push(body + suffix);
      size += body.length + suffix.length;
      i++;
    }
    const text = parts.join('');
    expect(utf8Length(text)).toBe(limits.uploadFileBytesMax);
    const r = ok(parseUpload(text));
    expect(r.pairs.length).toBe(i);
    // One byte more: refused by size, even though the file is otherwise as good, and so is a bad file that big.
    expect(err(parseUpload(`${text}\n`)).code).toBe('file_too_big');
    expect(err(parseUpload(`nonsense${text}`)).message).toBe('A file can be at most 2 MB.');
  });

  it('parses in time linear in the size: a file at the cap of the worst kind (every character a quote) costs about as much as 16 files of a 16th of it', () => {
    // Doubled quotes are the parser's slowest path (a slice each).
    const quoted = (bytes: number) => {
      const fieldChars = Math.floor((bytes - 20) / 2) - 2;
      return `input,answer1\n"${'""'.repeat(Math.floor(fieldChars / 2))}",1\n`.slice(0, bytes);
    };
    const big = quoted(limits.uploadFileBytesMax);
    expect(utf8Length(big)).toBeLessThanOrEqual(limits.uploadFileBytesMax);
    expect(growth(limits.uploadFileBytesMax, quoted, parseUpload)).toBeLessThan(GROWTH_LIMIT);
  });
});

describe('AC-45: 2,000 random strings never throw or loop', () => {
  it('returns pairs or a named error for each, and every pair it returns obeys the limits', () => {
    let x = 20261217;
    const rnd = () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 0x100000000;
    };
    const atoms = ['input', 'answer1', 'answer2', ',', '"', '""', '\n', '\r\n', '\r', ' ', '\t', '\uFEFF', 'a', '7', ' 007 ', 'é', '😀', '\uD800', '\u0000', 'input,answer1\n', 'input,answer1,answer2\n'];
    for (let n = 0; n < 2000; n++) {
      const len = Math.floor(rnd() * 60);
      let s = '';
      for (let k = 0; k < len; k++) s += atoms[Math.floor(rnd() * atoms.length)];
      let r: UploadResult | undefined;
      expect(() => (r = parseUpload(s)), JSON.stringify(s)).not.toThrow();
      if (!r) throw new Error('no result');
      if (r.ok) {
        expect(r.pairs.length).toBeGreaterThan(0);
        expect(r.pairs.length).toBeLessThanOrEqual(500);
        for (const p of r.pairs) {
          expect(p.answers).toHaveLength(r.stages);
          expect(utf8Length(p.input)).toBeLessThanOrEqual(20_480);
        }
      } else {
        expect(typeof r.message).toBe('string');
        expect(r.message.length).toBeGreaterThan(0);
      }
    }
  });

  it('utf8Length agrees with TextEncoder', () => {
    for (const s of ['', 'a', 'é', '€', '😀', 'a😀é', 'x'.repeat(1000)]) expect(utf8Length(s)).toBe(new TextEncoder().encode(s).length);
    // A lone surrogate is written as U+FFFD (three bytes), as TextEncoder does.
    expect(utf8Length('\uD800')).toBe(3);
    expect(utf8Length('\uDC00x')).toBe(4);
  });
});

describe('AC-46: the pool rows an upload makes in the page', () => {
  it('one row a pair from firstIdx, a salt each, the stage hashes of section 4, and the sha256 of the input\'s UTF-8 bytes', async () => {
    const pairs = [
      { line: 2, input: 'naïve 😀\n1 2', answers: ['  007 ', 'Bee'] },
      { line: 3, input: 'b', answers: ['x', 'y'] },
    ];
    const rows = await uploadRows('sp-1', pairs, 2, 40);
    expect(rows.map((r) => r.idx)).toEqual([40, 41]);
    expect(new Set(rows.map((r) => r.salt)).size).toBe(2);
    for (const [i, r] of rows.entries()) {
      expect(r.season_puzzle_id).toBe('sp-1');
      expect(r.salt).toMatch(/^[0-9a-f]{32}$/);
      expect(r.input_text).toBe(pairs[i].input);
      expect(r.input_hash).toBe(createHash('sha256').update(Buffer.from(pairs[i].input, 'utf8')).digest('hex'));
      expect(r.hash1).toBe(await answerHash(r.salt, 1, pairs[i].answers[0]));
      expect(r.hash2).toBe(await answerHash(r.salt, 2, pairs[i].answers[1]));
      // No plain answer is in the row.
      expect(JSON.stringify(r)).not.toContain(pairs[i].answers[1]);
    }
    // " 007 " and "7" hash alike (AC-10's normalise).
    expect(rows[0].hash1).toBe(await answerHash(rows[0].salt, 1, '7'));
    const one = await uploadRows('sp-2', [pairs[1]], 1, 0);
    expect(one[0].hash2).toBeNull();
  });

  it('batches of at most 50 rows and 256 KB of input text, in file order', () => {
    const mk = (n: number, size: number) => Array.from({ length: n }, (_, i) => ({ input_text: 'x'.repeat(size), i }));
    expect(uploadBatches(mk(120, 10)).map((b) => b.length)).toEqual([50, 50, 20]);
    // 20 KB inputs: 12 fit in 256 KB (245,760 bytes), the 13th starts a new batch.
    const big = uploadBatches(mk(30, 20_480));
    expect(big.map((b) => b.length)).toEqual([12, 12, 6]);
    expect(big.flat().map((r) => r.i)).toEqual([...Array(30).keys()]);
    expect(uploadBatches([])).toEqual([]);
  });

  it('insertUpload stops at the first failure, so the rows stored are the first ones, and stops when the person changes', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({ input_text: `r${i}` }));
    const sent: number[] = [];
    let calls = 0;
    const failing = await insertUpload(rows, async (b) => {
      calls += 1;
      if (calls === 2) throw new Error('lost');
      sent.push(b.length);
    });
    expect(failing).toMatchObject({ ok: false, inserted: 50, reason: 'failed' });
    expect(sent).toEqual([50]);
    let current = true;
    const stopped = await insertUpload(rows, async () => {
      current = false;
    }, () => current);
    expect(stopped).toEqual({ ok: false, inserted: 50, reason: 'stopped' });
    expect(await insertUpload(rows, async () => undefined)).toEqual({ ok: true, inserted: 120 });
  });
});

/** Windows-1252 bytes of a text (its characters are all in Latin-1 here), as Excel's "CSV (Comma delimited)" writes. */
const cp1252 = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
/** UTF-8 bytes with Excel's "CSV UTF-8" byte order mark. */
const excelUtf8 = (s: string) => new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(s)]);
/** How the page reads a file: as UTF-8, with U+FFFD for bytes that are not (FileReader.readAsText does the same). */
const asPageReads = (bytes: Uint8Array) => new TextDecoder('utf-8').decode(bytes);
const NOT_UTF8 = (line: number) =>
  `Line ${line}: the file is not saved as UTF-8, so some of its characters cannot be read. Save it as UTF-8 ("CSV UTF-8" in Excel; Google Sheets' CSV download already is) and choose it again.`;
const SEMICOLONS = 'Line 1: the file has semicolons between its fields. Save it with commas between the fields (Google Sheets\' CSV download has them) and choose it again.';

describe('CR-6 (AC-45): a file that is not UTF-8, and a header with semicolons or tabs, are refused with the way to fix them', () => {
  it('a Windows-1252 file is refused at the line of its first character that is not UTF-8, before any pair is returned', () => {
    const file = 'input,answer1\r\nplain,1\r\n"Paris 21°C, café crème",café\r\n"naïve",42\r\n';
    const text = asPageReads(cp1252(file));
    expect(text).toContain('\uFFFD');
    const e = err(parseUpload(text));
    expect(e).toMatchObject({ code: 'not_utf8', line: 3 });
    expect(e.message).toBe(NOT_UTF8(3));
    // Inside a quoted field over two lines, the line is where the character stands.
    expect(err(parseUpload(asPageReads(cp1252('input,answer1\n"first line\nsecond é",1\n')))).line).toBe(3);
  });

  it('the same file saved as Excel\'s "CSV UTF-8" (a byte order mark, \\r\\n) is accepted as written', () => {
    const file = 'input,answer1\r\nplain,1\r\n"Paris 21°C, café crème",café\r\n"naïve",42\r\n';
    const r = ok(parseUpload(asPageReads(excelUtf8(file))));
    expect(r.pairs.map((p) => [p.input, p.answers[0]])).toEqual([
      ['plain', '1'],
      ['Paris 21°C, café crème', 'café'],
      ['naïve', '42'],
    ]);
    // And without the byte order mark.
    expect(ok(parseUpload(asPageReads(new TextEncoder().encode(file)))).pairs).toEqual(r.pairs);
  });

  it('a header with semicolons, as Excel writes it where the list separator is ";", is refused at line 1 with the separator named', () => {
    const excel = 'input;answer1\r\n"a;b";1\r\nc;2\r\n';
    expect(err(parseUpload(asPageReads(excelUtf8(excel))))).toMatchObject({ code: 'semicolons', line: 1, message: SEMICOLONS });
    expect(err(parseUpload('INPUT ; Answer1 ; answer2\n')).code).toBe('semicolons');
    expect(err(parseUpload('"input";"answer1"\n"x";"1"\n')).code).toBe('semicolons');
    expect(err(parseUpload('input\tanswer1\nx\t1\n')).message).toBe('Line 1: the file has tabs between its fields. Save it as CSV, with commas between the fields, and choose it again.');
  });

  it('U+FFFD is refused first, before the separator; the nearest cases are unchanged', () => {
    expect(err(parseUpload(asPageReads(cp1252('input;answer1\ncafé;1\n')))).code).toBe('not_utf8');
    // A comma header with semicolons inside the data is still a good file; a first line that is no header is bad_header.
    expect(ok(parseUpload('input,answer1\na;b,1\n')).pairs[0].input).toBe('a;b');
    expect(err(parseUpload('question;reply\n')).code).toBe('bad_header');
    expect(err(parseUpload('input;answer1;answer2;answer3\n')).code).toBe('bad_header');
  });
});

describe('review R5.1-8: no lookbehind, so the page runs in Safari before 16.4', () => {
  it('hasBadCharacter finds U+0000 and lone surrogates by a loop', () => {
    expect(hasBadCharacter('')).toBe(false);
    expect(hasBadCharacter('a😀é')).toBe(false);
    expect(hasBadCharacter('a\u0000')).toBe(true);
    expect(hasBadCharacter('\uD800')).toBe(true);
    expect(hasBadCharacter('\uD800x')).toBe(true);
    expect(hasBadCharacter('x\uDC00')).toBe(true);
    expect(hasBadCharacter('\uDC00\uD800')).toBe(true);
    expect(hasBadCharacter('\uD83D\uDE00\uD83D\uDE00')).toBe(false);
  });

  it('no file of src/ holds a regular-expression lookbehind', () => {
    const files = readdirSync('src', { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(ts|js)$/.test(f.name));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) expect(readFileSync(join(f.parentPath, f.name), 'utf8'), f.name).not.toMatch(/\(\?<[=!]/);
  });
});

describe('review R5.1-9: a long run of spaces is read in linear time', () => {
  const time = (fn: () => void) => {
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      fn();
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };
  it('normalise and parseUpload: 16 times the spaces cost about 16 times the time, not 256', () => {
    const answer = (n: number) => `a${' '.repeat(n)}b`;
    expect(normalise(answer(5))).toBe('a b');
    expect(growth(100_000, answer, normalise)).toBeLessThan(GROWTH_LIMIT);
    const file = (n: number) => `input${' '.repeat(n)},answer1\nx,a${'\t'.repeat(n)}b\n`;
    expect(ok(parseUpload(file(10))).pairs[0].answers[0]).toBe(`a${'\t'.repeat(10)}b`);
    expect(growth(100_000, file, parseUpload)).toBeLessThan(GROWTH_LIMIT);
    // At the 2 MB cap, a single run of spaces takes well under a second.
    expect(time(() => parseUpload(`input,answer1\nx,a${' '.repeat(2_000_000)}b\n`))).toBeLessThan(1000);
  });
});

describe('milestone 6: reviews R5.2-1 and R5.2-5, and Manager\'s R2-1 at m5', () => {
  const BAD_HEADER = (line: number) => `Line ${line}: the first line must be input,answer1 or input,answer1,answer2.`;
  it('R5.2-1: a first line `constructor`, `__proto__` or another name on Object.prototype is no header', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', '__defineGetter__']) {
      expect(err(parseUpload(`${name}\nabc,1\n`)), name).toMatchObject({ code: 'bad_header', line: 1, message: BAD_HEADER(1) });
      // Another form of the same input: with semicolons, as Excel in a semicolon country writes it.
      expect(err(parseUpload(`${name};x\nabc;1\n`)).code, `${name};x`).toBe('bad_header');
    }
    // The nearest cases a plain lookup got right: the two headers, in any case and with spaces.
    expect(ok(parseUpload(' Input , ANSWER1 \nx,1\n')).stages).toBe(1);
    expect(ok(parseUpload('input,answer1,answer2\nx,1,2\n')).stages).toBe(2);
  });

  it('R2-1: a header followed by empty columns (a sheet\'s used range one column wider) names the empty columns; any other wrong header is as before', () => {
    const EMPTY = 'Line 1: the first line ends with empty columns. Delete the empty columns after the last answer (in a spreadsheet, select them and delete them) and save again.';
    expect(err(parseUpload('input,answer1,\nx,1,\n'))).toMatchObject({ code: 'empty_columns', line: 1, message: EMPTY });
    expect(err(parseUpload('input,answer1,answer2,,\nx,1,2,,\n')).code).toBe('empty_columns');
    expect(err(parseUpload('input,answer1, \nx,1,\n')).code).toBe('empty_columns');
    // Another form: the same file with semicolons is told about the semicolons first.
    expect(err(parseUpload('input;answer1;\nx;1;\n')).code).toBe('semicolons');
    // The nearest cases: no header at all, a header of three answers, and an empty column before the answer.
    expect(err(parseUpload(',\nx,1\n')).message).toBe(BAD_HEADER(1));
    expect(err(parseUpload('input,answer1,answer2,answer3\n')).code).toBe('bad_header');
    expect(err(parseUpload('input,,answer1\n')).code).toBe('bad_header');
  });

  it('R5.2-5 (upload.ts, the separator check): blank lines before a semicolon header are skipped, and the line named is the header\'s', () => {
    expect(err(parseUpload('\n\ninput;answer1\nx;1\n'))).toMatchObject({ code: 'semicolons', line: 3 });
    expect(err(parseUpload('\r\ninput\tanswer1\n'))).toMatchObject({ code: 'tabs', line: 2 });
    // The nearest case: blank lines before a comma header are skipped too, and the file is read.
    expect(ok(parseUpload('\n\ninput,answer1\nx,1\n')).pairs.map((p) => p.line)).toEqual([4]);
  });
});
