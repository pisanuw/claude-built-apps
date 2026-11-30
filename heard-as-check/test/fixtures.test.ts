/**
 * AC-3: the fixture generator writes the same bytes twice, and veraPDF.json
 * holds a veraPDF result for every fixture made so far, for those exact bytes;
 * a fixture marked mustPass is compliant. The entries come from the hub image's
 * veraPDF 1.30.4 (test/fixtures/verapdf.ts, run in the spike image), so a change
 * to the generator fails here until veraPDF has been run on the new bytes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { codeOf, FIXTURES, generateAll, pdfText, writePdf, type Made } from './fixtures/generate';

const SPIKE_SET = ['basic', 'roles', 'five-pages', 'stress', 'big-tree', 'rtl-reversed', 'good-rtl', 'control-rowspan'];
/** Milestone 2's fixtures (the capture mount): SPEC section 4 and AC-17, AC-18, AC-20, AC-21, AC-23. */
const M2_SET = ['selftest', 'seventy-five-pages', 'no-tags', 'password', 'hostile', 'memory-bomb', 'deep-tree', 'many-glyphs'];
/** Milestone 3's fixtures (the transcript's golden files and the recorded examples): SPEC section 4, AC-27 to AC-32. */
const M3_SET = ['table-3x2', 'lang-span', 'multi-page', 'good-table', 'no-alt'];
/** Milestone 4's fixtures (the known-good files and one per fault class): SPEC section 4, AC-39 to AC-48. */
const M4_SET = ['good-lists', 'good-figures', 'good-multilang', 'order-swap', 'untagged-text', 'two-figures-no-alt', 'lang-missing', 'table-shape', 'repeated-title'];
/** Milestone 4's review fixes: a running header drawn as an artifact that repeats the heading (AC-40, D-99). */
const M4_FIX_SET = ['header-bdc', 'header-bmc'];
/** Milestone 4's round-2 fixes: headings with no valid aria-level (R4.2-1, D-112). */
const M4_FIX2_SET = ['heading-h', 'heading-deep'];
/** Milestone 5's controls that generate quirks.json, beside control-rowspan, basic and roles (AC-55). */
const M5_SET = ['control-actualtext', 'control-order'];
const ALL = [...SPIKE_SET, ...M2_SET, ...M3_SET, ...M4_SET, ...M4_FIX_SET, ...M4_FIX2_SET, ...M5_SET];
const vera = JSON.parse(fs.readFileSync('test/fixtures/veraPDF.json', 'utf8')) as Record<string, { sha256: string; bytes: number; pages: number; mustPass: boolean; compliant: boolean; profile: string; verapdf: string; failedClauses: string[]; note?: string }>;

let first: Made[];
let second: Made[];
beforeAll(() => {
  first = generateAll(fs.mkdtempSync(path.join(os.tmpdir(), 'hac-fx1-')));
  second = generateAll(fs.mkdtempSync(path.join(os.tmpdir(), 'hac-fx2-')));
}, 120_000);

describe('AC-3: the fixture generator', () => {
  it('makes milestone 1\'s eight fixtures, the ones the spike uses, then milestone 2\'s to milestone 5\'s', () => {
    expect(FIXTURES.map((f) => f.name)).toEqual(ALL);
  });

  it('keeps milestone 2\'s fixtures within the upload limit, and shaped as their criteria need', () => {
    for (const m of first.filter((x) => M2_SET.includes(x.name))) expect(m.bytes, m.name).toBeLessThanOrEqual(10 * 1024 * 1024);
    expect(first.find((m) => m.name === 'seventy-five-pages')!.pages).toBe(75);
    expect(first.find((m) => m.name === 'many-glyphs')!.pages).toBe(60);
    const deep = fs.readFileSync(first.find((m) => m.name === 'deep-tree')!.file, 'latin1');
    expect(deep.match(/\/S \/Div /g)?.length).toBe(100_000 - 1);
    // The /K cycle: the fifth element also lists the second as a kid.
    expect(deep).toMatch(/\/S \/Div \/P 11 0 R \/K \[13 0 R 9 0 R\]/);
    const pw = fs.readFileSync(first.find((m) => m.name === 'password')!.file, 'latin1');
    expect(pw).toContain('/Filter /Standard /V 1 /R 2');
    expect(pw).not.toContain('needs the password');
    const nt = fs.readFileSync(first.find((m) => m.name === 'no-tags')!.file, 'latin1');
    expect(nt).not.toContain('/StructTreeRoot');
    expect(nt).not.toContain('BDC');
    const hostile = fs.readFileSync(first.find((m) => m.name === 'hostile')!.file, 'latin1');
    for (const part of ['/S /URI /URI (https://hac-outside.invalid/open-action)', '/S /JavaScript', 'hac-marker.invalid', '/FontFile2', '/Subtype /Link']) expect(hostile).toContain(part);
    const bomb = fs.readFileSync(first.find((m) => m.name === 'memory-bomb')!.file, 'latin1');
    expect(bomb.match(/\/Filter \/RunLengthDecode/g)?.length).toBe(40);
  });

  it('shapes milestone 3\'s fixtures as their criteria need', () => {
    const text = (n: string) => fs.readFileSync(first.find((m) => m.name === n)!.file, 'latin1');
    // AC-30: three rows of two cells, the first of header cells.
    expect(text('table-3x2').match(/\/S \/TR /g)?.length).toBe(3);
    expect(text('table-3x2').match(/\/S \/TH /g)?.length).toBe(2);
    // AC-31: an English document with one Arabic span whose Lang is ar.
    const ls = text('lang-span');
    expect(ls).toContain(`/S /Span /P`);
    expect(ls.match(/\/Lang <FEFF00610072>/g)?.length).toBe(1);
    expect(ls).toContain('/Lang <FEFF0065006E>');
    // The Arabic glyphs are in this file's font only: the earlier fixtures keep their bytes (their veraPDF entries say so).
    expect(ls).toContain('/LastChar 233');
    expect(text('basic')).toContain('/LastChar 186');
    expect(first.find((m) => m.name === 'multi-page')!.pages).toBe(3);
    // AC-42's fixture, used by AC-27's sample: a Figure with neither Alt nor ActualText.
    const fig = /\/S \/Figure [^>]*>>/.exec(text('no-alt'))![0];
    expect(fig).not.toMatch(/\/Alt|\/ActualText/);
  });

  it('shapes milestone 4\'s fixtures as their criteria need', () => {
    const text = (n: string) => fs.readFileSync(first.find((m) => m.name === n)!.file, 'latin1');
    // AC-41: one cell's text drawn outside any marked content, not as an artifact.
    expect(text('untagged-text')).toMatch(/\nBT \/F1 11 Tf [\d.]+ [\d.]+ Td <[0-9A-F]+> Tj ET\n/);
    expect(text('untagged-text').match(/\/S \/TD /g)?.length).toBe(4);
    // AC-45: a table of three rows and no header cell.
    expect(text('table-shape').match(/\/S \/TR /g)?.length).toBe(3);
    expect(text('table-shape')).not.toContain('/S /TH ');
    // AC-46: the H1's Alt is its own text.
    expect(text('repeated-title')).toMatch(new RegExp(`/S /H1 [^>]*/Alt ${pdfText('Annual report 2026')}`));
    // AC-44: an Arabic Span with no Lang.
    expect(text('lang-missing')).toMatch(/\/S \/Span \/P \d+ 0 R \/Pg \d+ 0 R \/ActualText/);
    expect(text('lang-missing').match(/\/Lang /g)?.length).toBe(2);
    // AC-48: two figures without a description.
    expect(text('two-figures-no-alt').match(/\/S \/Figure /g)?.length).toBe(2);
    // AC-39: the content stream draws the second paragraph before the first.
    const swap = text('order-swap');
    expect(swap.indexOf('/P <</MCID 2>>')).toBeLessThan(swap.indexOf('/P <</MCID 1>>'));
    // S3-5: a link whose appearance stream draws text; AC-40: a footer drawn as an artifact (BMC).
    expect(text('good-figures')).toMatch(/\/AP << \/N \d+ 0 R >>/);
    expect(text('good-lists')).toContain('/Artifact BMC');
  });

  it('writes every fixture with the same sha256 twice', () => {
    expect(second.map((m) => [m.name, m.sha256])).toEqual(first.map((m) => [m.name, m.sha256]));
    for (const m of first) expect(fs.readFileSync(m.file).equals(fs.readFileSync(second.find((s) => s.name === m.name)!.file)), m.name).toBe(true);
  });

  it('keeps the sizes the spike relies on: stress has 60 pages within 10 MB, big-tree within 10 MB', () => {
    const stress = first.find((m) => m.name === 'stress')!;
    expect(stress.pages).toBe(60);
    expect(stress.bytes).toBeLessThanOrEqual(10_000_000);
    expect(stress.bytes).toBeGreaterThan(9_000_000);
    expect(first.find((m) => m.name === 'big-tree')!.bytes).toBeLessThanOrEqual(10_000_000);
    expect(first.find((m) => m.name === 'five-pages')!.pages).toBe(5);
  });

  it('every fixture has a veraPDF entry for its exact bytes', () => {
    expect(Object.keys(vera).sort()).toEqual([...ALL].sort());
    for (const m of first) {
      const e = vera[m.name];
      expect(e, m.name).toBeDefined();
      expect(e.sha256, `${m.name}: run test/fixtures/verapdf.ts after changing the generator`).toBe(m.sha256);
      expect(e.bytes).toBe(m.bytes);
      expect(e.profile).toBe('PDF/UA-1');
      expect(e.verapdf).toBe('1.30.4');
    }
  });

  it('a fixture marked mustPass is compliant; the entries carry the generator\'s marks', () => {
    for (const f of FIXTURES) {
      expect(vera[f.name].mustPass, f.name).toBe(f.mustPass);
      if (f.mustPass) expect(vera[f.name].compliant, f.name).toBe(true);
    }
    // roles has a figure without alt text: PDF/UA-1 clause 7.3 fails, and only that.
    expect(vera.roles).toMatchObject({ compliant: false, failedClauses: ['7.3-1'] });
    // no-alt fails PDF/UA-1 for its figure, and only for that (AC-53).
    expect(vera['no-alt']).toMatchObject({ compliant: false, failedClauses: ['7.3-1'] });
    // The fulgur case passes the validator (SPEC AC-53).
    expect(vera['rtl-reversed'].compliant).toBe(true);
    // veraPDF gives no result for three of milestone 2's: the entry says why.
    expect(vera.password.note).toMatch(/encrypted/);
    expect(vera['deep-tree'].note).toMatch(/no report/);
    expect(vera['many-glyphs'].note).toMatch(/OutOfMemory/);
  });
});

describe('the writer', () => {
  it('stores visual-order text reversed and logical text as is', () => {
    const doc = (visual: boolean) => writePdf({ title: 't', lang: 'en', root: { role: 'Document', kids: [{ role: 'P', kids: [{ text: 'אב', visual }] }] } }).toString('latin1');
    expect(doc(false)).toContain('<A0A1> Tj');
    expect(doc(true)).toContain('<A1A0> Tj');
  });

  it('refuses a character the fixture font has no glyph for, rather than writing a wrong one', () => {
    expect(codeOf('A')).toBe(65);
    expect(codeOf('ש')).toBe(160 + 0x05e9 - 0x05d0);
    // Arabic letters have glyphs since milestone 3 (lang-span.pdf); a Persian letter still has none.
    expect(codeOf('ب')).toBe(192 + 0x0628 - 0x0621);
    expect(() => codeOf('پ')).toThrow(/no glyph for U\+067E/);
    expect(() => writePdf({ title: 't', lang: 'en', root: { role: 'Document', kids: [{ role: 'P', kids: [{ text: 'é' }] }] } })).toThrow(/U\+00E9/);
  });

  it('writes text strings as UTF-16BE with a byte order mark', () => {
    expect(pdfText('he')).toBe('<FEFF00680065>');
  });

  it('refuses a table cell holding anything but text', () => {
    expect(() =>
      writePdf({ title: 't', lang: 'en', root: { role: 'Document', kids: [{ role: 'Table', kids: [{ role: 'TR', kids: [{ role: 'TD', kids: [{ role: 'P', kids: [] }] }] }] }] } }),
    ).toThrow(/text only/);
  });
});
