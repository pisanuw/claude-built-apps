/**
 * AC-45: `parseUpload` in src/core/upload.ts (RFC 4180, the two headers, the limits, the byte order mark, `\n` and
 * `\r\n`, repeated inputs, and 2,000 random strings that never throw or loop), and the pool rows an upload makes in the
 * page (AC-46: the salts, the stage hashes and the input's hash; the batches of AC-48's appends).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { answerHash } from '../src/core/answers';
import limits from '../src/core/limits.json' with { type: 'json' };
import { insertUpload, parseUpload, uploadBatches, uploadRows, utf8Length, type UploadResult } from '../src/core/upload';

const ok = (r: UploadResult) => {
  if (!r.ok) throw new Error(`expected pairs, got ${r.message}`);
  return r;
};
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

  it('parses in time linear in the size: a file at the cap of the worst kind (every character a quote) costs about four times a quarter of it', () => {
    // Doubled quotes are the parser's slowest path (a slice each). Each size is timed three times and the least kept.
    const quoted = (bytes: number) => {
      const fieldChars = Math.floor((bytes - 20) / 2) - 2;
      return `input,answer1\n"${'""'.repeat(Math.floor(fieldChars / 2))}",1\n`.slice(0, bytes);
    };
    const time = (text: string) => {
      let best = Infinity;
      for (let k = 0; k < 3; k++) {
        const t0 = performance.now();
        parseUpload(text);
        best = Math.min(best, performance.now() - t0);
      }
      return best;
    };
    const big = quoted(limits.uploadFileBytesMax);
    const small = quoted(limits.uploadFileBytesMax / 4);
    expect(utf8Length(big)).toBeLessThanOrEqual(limits.uploadFileBytesMax);
    const ratio = time(big) / Math.max(time(small), 0.05);
    // Linear gives about 4; a quadratic parser would give about 16.
    expect(ratio).toBeLessThan(10);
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
