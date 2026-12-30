/**
 * The link of a made notebook: AC-27 (its form, its size at the worst notebook AC-24 allows, letters outside ASCII
 * coming back), AC-29 (what a link must be to play), AC-30 (markup refused, and no markup written anywhere in src/).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeNotebook, encodeNotebook, linkFor, MAX_CODE } from '../src/core/link';
import { checkNotebook } from '../src/core/notebook';
import { PENGUINS } from './fixtures';

const b64url = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
const codeOf = (data: unknown) => b64url(JSON.stringify(data));
const good = { v: 1, s: 'Penguins are', l: PENGUINS.lines };

describe('AC-27 the link', () => {
  it('is <address>/#/p/ and the base64url of the UTF-8 JSON {"v":1,"s":...,"l":[...]}', () => {
    const link = linkFor('Penguins are', PENGUINS.lines);
    expect(link.startsWith('https://nobody-said-that.hintwise.org/#/p/')).toBe(true);
    const code = link.slice('https://nobody-said-that.hintwise.org/#/p/'.length);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(code, 'base64url').toString('utf8')).toBe('{"v":1,"s":"Penguins are","l":["Penguins are birds that swim.","Owls are birds that fly at night.","Swifts are birds that fly for months.","Penguins lay eggs."]}');
    expect(code).toBe(codeOf(good));
  });

  it('decodes to the same lines, letters outside ASCII included (accented and Turkish)', () => {
    const lines = ['İstanbul ığdır çok güzel.', 'Çay içerim ve şeker yerim.', 'Ağaçlar ışık sever.', 'Café crème est très bon.', 'Ağaçlar ıslak.'];
    const made = decodeNotebook(encodeNotebook('Ağaçlar ışık', lines));
    // Its sentence must be a lie to play; these lines say nothing new from "Ağaçlar ışık", so check the round trip of
    // the bytes, then a playable notebook in the same letters.
    expect(made).toBeNull();
    expect(Buffer.from(encodeNotebook('Ağaçlar ışık', lines), 'base64url').toString('utf8')).toBe(JSON.stringify({ v: 1, s: 'Ağaçlar ışık', l: lines }));
    const lie = ['Kediler hayvanlardır ve miyavlar.', 'Köpekler hayvanlardır ve havlar.', 'Inekler hayvanlardır ve havlar.', 'Kediler çok uyur.'];
    expect(decodeNotebook(encodeNotebook('Kediler hayvanlardır', lie))).toEqual({ start: 'Kediler hayvanlardır', lines: lie, best: 1 });
    const french = ['Élise mange une pomme verte.', 'Hélène mange une poire mûre.', 'René mange une poire mûre.', 'Élise aime le thé.'];
    expect(decodeNotebook(encodeNotebook('Élise mange', french))).toEqual({ start: 'Élise mange', lines: french, best: 1 });
  });

  it('fits in 8,000 characters for every notebook AC-24 accepts: 16 lines of 80 four-byte letters', () => {
    const line = `${'\u{10400}'.repeat(39)} ${'\u{10400}'.repeat(40)}`;
    const lines = Array.from({ length: 16 }, () => line);
    expect(checkNotebook(lines.join('\n')).ok).toBe(true);
    const code = encodeNotebook(line.split(' ').slice(0, 2).join(' '), lines);
    expect(code.length).toBeLessThanOrEqual(MAX_CODE);
    expect(code.length).toBeGreaterThan(7000);
  });
});

describe('AC-29 a link plays only when everything checks', () => {
  it('the Penguins link plays, with its fewest lines computed here', () => {
    expect(decodeNotebook(codeOf(good))).toEqual({ start: 'Penguins are', lines: PENGUINS.lines, best: 1 });
  });

  it('lines are normalised as AC-24 does before they are checked and played', () => {
    const l = ['Penguins are  birds that swim.', ' Owls are birds that fly at night. ', 'Swifts are birds that fly for months.', 'Penguins lay eggs.'];
    expect(decodeNotebook(codeOf({ v: 1, s: 'Penguins  are', l }))).toEqual({ start: 'Penguins are', lines: PENGUINS.lines, best: 1 });
    expect(decodeNotebook(codeOf({ v: 1, s: 'penguins ARE', l: PENGUINS.lines }))?.start).toBe('penguins ARE');
  });

  it.each([
    ['a cut-off link', codeOf(good).slice(0, -7)],
    ['an empty code', ''],
    ['one character too many', 'A'.repeat(MAX_CODE + 1)],
    ['characters outside base64url', codeOf(good).replace(/.$/, '+')],
    ['padding', `${codeOf(good)}=`],
    ['bytes that are not UTF-8', Buffer.from([0x7b, 0xff, 0xfe, 0x7d]).toString('base64url')],
    ['not JSON', b64url('hello')],
    ['an array', codeOf([1, 'Penguins are', PENGUINS.lines])],
    ['null', codeOf(null)],
    ['an extra key', codeOf({ ...good, x: 1 })],
    ['a missing key', codeOf({ v: 1, s: 'Penguins are' })],
    ['version 2', codeOf({ ...good, v: 2 })],
    ['version "1"', codeOf({ ...good, v: '1' })],
    ['lines not an array', codeOf({ ...good, l: 'Penguins are birds that swim.' })],
    ['a line that is not a string', codeOf({ ...good, l: [...PENGUINS.lines, 7] })],
    ['two lines', codeOf({ ...good, l: PENGUINS.lines.slice(0, 2) })],
    ['seventeen lines', codeOf({ ...good, l: Array.from({ length: 17 }, (_, i) => `Line number ${i}.`) })],
    ['an empty line', codeOf({ ...good, l: [...PENGUINS.lines, '  '] })],
    ['a line of one word', codeOf({ ...good, l: [...PENGUINS.lines, 'Owls.'] })],
    ['a line over 80 characters', codeOf({ ...good, l: [...PENGUINS.lines, `${'a'.repeat(50)} ${'b'.repeat(40)}`] })],
    ['an s of one word', codeOf({ ...good, s: 'Penguins' })],
    ['an s of three words', codeOf({ ...good, s: 'Penguins are birds' })],
    ['an s of two words that begin no line', codeOf({ ...good, s: 'Owls hunt' })],
    ['an s of two words inside a line that begin none', codeOf({ ...good, s: 'birds that' })],
    ['an s with a period', codeOf({ ...good, s: 'Penguins are.' })],
    ['an s that is not a string', codeOf({ ...good, s: ['Penguins', 'are'] })],
    ['a sentence that is a line', codeOf({ ...good, s: 'Owls are' })],
    ['a sentence that ends in "…"', codeOf({ v: 1, s: 'one two', l: ['one two three one two three', 'four five six.', 'seven eight nine.'] })],
    ['a sentence that takes more than 4', codeOf({ v: 1, s: 'Penguins are', l: ['Penguins are birds that swim.', ...['Owls', 'Swifts', 'Geese', 'Crows', 'Eagles', 'Robins'].map((w) => `${w} are birds that fly.`)] })],
  ])('refuses %s', (_, code) => {
    expect(decodeNotebook(code)).toBeNull();
  });

  // R4.1-1: inputs that only one guard refuses, each beside a near twin that plays, so the test fails without the guard.
  it('refuses a code over 8,000 characters even when its JSON is good (the cap comes before decoding)', () => {
    const padded = (n: number) => b64url(`{"v":1,"s":"Penguins are","l":${JSON.stringify(PENGUINS.lines)}${' '.repeat(n)}}`);
    expect(padded(5000).length).toBeLessThan(MAX_CODE);
    expect(decodeNotebook(padded(5000))).not.toBeNull();
    expect(padded(6100).length).toBe(8348);
    expect(decodeNotebook(padded(6100))).toBeNull();
  });

  it('refuses a code cut at every remainder, the one that leaves 1 over 4 included (no exception escapes)', () => {
    const code = codeOf(good);
    for (const cut of [1, 2, 3, 4]) {
      const short = code.slice(0, -cut);
      expect(() => decodeNotebook(short)).not.toThrow();
      expect(decodeNotebook(short), `cut by ${cut}, length ${short.length % 4} over 4`).toBeNull();
    }
    expect([1, 2, 3, 4].map((cut) => (code.length - cut) % 4).sort()).toEqual([0, 1, 2, 3]);
  });

  it('refuses fewer than 3 and more than 16 lines when the notebook would otherwise play', () => {
    const two = ['x b c e.', 'a b c d.'];
    const filler = (n: number) => Array.from({ length: n }, (_, i) => `Spare words ${i + 1} here.`);
    expect(decodeNotebook(codeOf({ v: 1, s: 'a b', l: two }))).toBeNull();
    expect(decodeNotebook(codeOf({ v: 1, s: 'a b', l: [...two, ...filler(1)] }))).toEqual({ start: 'a b', lines: [...two, ...filler(1)], best: 1 });
    expect(decodeNotebook(codeOf({ v: 1, s: 'a b', l: [...two, ...filler(14)] }))?.best).toBe(1);
    expect(decodeNotebook(codeOf({ v: 1, s: 'a b', l: [...two, ...filler(15)] }))).toBeNull();
  });

  it('refuses a sentence cut at 20 words ("…") even when one crossing-out would solve it', () => {
    const l = ['aa bb bb bb cc.', 'aa bb.', 'aa cc.', 'bb bb bb aa aa.'];
    expect(decodeNotebook(codeOf({ v: 1, s: 'aa bb', l }))).toBeNull();
  });

  it('refuses a code with stray bits in its last character (only the canonical spelling of the bytes is a link)', () => {
    const code = codeOf(good);
    const last = code.at(-1)!;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const other = alphabet[alphabet.indexOf(last) ^ 1];
    expect(Buffer.from(code.slice(0, -1) + other, 'base64url')).toEqual(Buffer.from(code, 'base64url'));
    expect(decodeNotebook(code.slice(0, -1) + other)).toBeNull();
  });
});

describe('AC-30 markup', () => {
  it('a hand-made link whose lines hold markup is refused', () => {
    const l = ['<img src=x onerror=alert(1)> are birds.', 'Penguins are birds that swim.', 'Owls are birds that fly at night.', 'Swifts are birds that fly at night.'];
    expect(decodeNotebook(codeOf({ v: 1, s: 'Penguins are', l }))).toBeNull();
    expect(decodeNotebook(codeOf({ v: 1, s: '<b>Penguins</b> are', l: PENGUINS.lines }))).toBeNull();
  });

  it('nothing in src/ writes innerHTML, outerHTML or insertAdjacentHTML but a constant string, except auth.ts\'s two lines', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const allowed = new Set(['src/lib/auth.ts: glyph.innerHTML = icon;', 'src/lib/auth.ts: logo.innerHTML = googleLogoSvg();']);
    const found: string[] = [];
    for (const f of files('src').filter((f) => /\.(ts|js)$/.test(f))) {
      // Comments may name the properties; code may not use them.
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      for (const line of code.split('\n')) {
        if (!/innerHTML|outerHTML|insertAdjacentHTML/.test(line)) continue;
        const text = line.trim();
        if (allowed.has(`${f.split(path.sep).join('/')}: ${text}`)) continue;
        if (/(innerHTML|outerHTML)\s*=\s*(['"])[^'"\\]*\2;?$/.test(text)) continue;
        found.push(`${f}: ${text}`);
      }
    }
    expect(found).toEqual([]);
  });
});
