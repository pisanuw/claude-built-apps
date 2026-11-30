/**
 * Part 2 of the job's own reading (AC-12): static/runs.mjs, the code the
 * capture page runs on pdf.js's operator list, run here in Node on the operator
 * list of the same pdf.js (6.5.438, its legacy build for Node). A marked-content
 * tag reaches the page as a string from BDC and as a Name object ({ name })
 * from BMC; both are recorded by name (SI-7, D-95).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface Run { p: number; mcid: number | null; tag: string | null; tags: string[]; text: string }
interface RunsModule {
  KEPT_TAGS: readonly string[];
  tagName: (t: unknown) => string | null;
  bmcTag: (t: unknown) => string | null;
  readRuns: (ops: { fnArray: number[]; argsArray: unknown[][] }, O: Record<string, number>, p: number, emit: (r: Run) => void) => void;
}
// The page's own module, loaded by its path (it is browser JavaScript, not part of the TypeScript build).
const RUNS = new URL('../static/runs.mjs', import.meta.url).href;
const PDFJS = new URL('../node_modules/pdfjs-dist/legacy/build/pdf.mjs', import.meta.url).href;

/** A one-page PDF whose content stream is `content` (Helvetica as /F1). */
function pdfWith(content: string): Uint8Array {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.7\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

const show = (text: string, y: number) => `BT /F1 12 Tf 72 ${y} Td (${text}) Tj ET`;

/** The runs of page 1 of a PDF with `content`, read by the real pdf.js and runs.mjs. */
async function runsOf(content: string): Promise<{ runs: Run[]; bmcArg: unknown; bdcArg: unknown }> {
  const pdfjs = (await import(PDFJS)) as any;
  const { readRuns } = (await import(RUNS)) as RunsModule;
  const task = pdfjs.getDocument({ data: pdfWith(content), disableFontFace: true, isEvalSupported: false, verbosity: 0, standardFontDataUrl: path.join(path.dirname(new URL(PDFJS).pathname), '../../standard_fonts/') });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const ops = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
    const runs: Run[] = [];
    readRuns(ops, pdfjs.OPS, 1, (r) => runs.push(r));
    const argOf = (fn: number) => ops.argsArray[ops.fnArray.indexOf(fn)]?.[0];
    return { runs, bmcArg: argOf(pdfjs.OPS.beginMarkedContent), bdcArg: argOf(pdfjs.OPS.beginMarkedContentProps) };
  } finally {
    await task.destroy();
  }
}

describe('part 2: the show-text strings and their marked-content tags (AC-12, SI-7)', () => {
  it('records an Artifact or ReversedChars tag opened with BMC, as it does one opened with BDC', async () => {
    const { runs, bmcArg, bdcArg } = await runsOf(
      [
        `/Artifact BMC ${show('Footer as BMC', 40)} EMC`,
        `/Artifact <</Type /Pagination /Subtype /Header>> BDC ${show('Header as BDC', 760)} EMC`,
        `/ReversedChars BMC ${show('olleh', 600)} EMC`,
        `/ReversedChars <<>> BDC ${show('dlrow', 580)} EMC`,
        `/Artifact BMC /ReversedChars BMC ${show('both', 560)} EMC EMC`,
        `/P <</MCID 0>> BDC ${show('Body', 700)} EMC`,
        `/Artifact BMC /P <</MCID 1>> BDC ${show('Inside', 680)} EMC EMC`,
        `/Span BMC ${show('Plain span', 520)} EMC`,
        // R2.F2-1: a string operand of BMC is not a tag (pdf.js reads none and the text is heard).
        `(Artifact) BMC ${show('String operand', 510)} EMC`,
        show('Bare', 500),
        '',
      ].join('\n'),
    );
    // What pdf.js hands the page: a BMC tag as a Name object, a BDC tag as a string (the forms SI-7 names).
    expect(typeof bmcArg).toBe('object');
    expect(bmcArg).toEqual({ name: 'Artifact' });
    expect(bdcArg).toBe('Artifact');
    expect(runs).toEqual([
      // The case SI-7 found: before the fix, tags was [] for both BMC forms.
      { p: 1, mcid: null, tag: null, tags: ['Artifact'], text: 'Footer as BMC' },
      // The BDC form the old code got right, unchanged.
      { p: 1, mcid: null, tag: null, tags: ['Artifact'], text: 'Header as BDC' },
      { p: 1, mcid: null, tag: null, tags: ['ReversedChars'], text: 'olleh' },
      { p: 1, mcid: null, tag: null, tags: ['ReversedChars'], text: 'dlrow' },
      { p: 1, mcid: null, tag: null, tags: ['Artifact', 'ReversedChars'], text: 'both' },
      // A structure element's marked content: its id and tag, as before.
      { p: 1, mcid: 0, tag: 'P', tags: [], text: 'Body' },
      { p: 1, mcid: 1, tag: 'P', tags: ['Artifact'], text: 'Inside' },
      // Other tags are not kept, and text outside marked content has none.
      { p: 1, mcid: null, tag: null, tags: [], text: 'Plain span' },
      { p: 1, mcid: null, tag: null, tags: [], text: 'String operand' },
      { p: 1, mcid: null, tag: null, tags: [], text: 'Bare' },
    ]);
  });

  it('reads a tag by its name from either form, and nothing else as a tag', async () => {
    const { tagName, KEPT_TAGS } = (await import(RUNS)) as RunsModule;
    expect(tagName('Artifact')).toBe('Artifact');
    expect(tagName({ name: 'ReversedChars' })).toBe('ReversedChars');
    for (const bad of [null, undefined, 3, {}, { name: 7 }, ['Artifact']]) expect(tagName(bad)).toBeNull();
    expect(KEPT_TAGS).toEqual(['Artifact', 'ReversedChars']);
    // BMC's own: the Name object only, never a string (R2.F2-1).
    const { bmcTag } = (await import(RUNS)) as RunsModule;
    expect(bmcTag({ name: 'Artifact' })).toBe('Artifact');
    for (const bad of ['Artifact', null, undefined, {}, { name: 1 }]) expect(bmcTag(bad)).toBeNull();
  });

  it('is the code the capture page runs, served beside it', () => {
    const page = readFileSync(path.resolve(import.meta.dirname, '../static/capture.mjs'), 'utf8');
    expect(page).toContain("import { readRuns } from './runs.mjs';");
    expect(page).toContain('readRuns(ops, pdfjsLib.OPS, n, (run) => state.runs.push(count(JSON.stringify(run))));');
    // The tag comparison lives in runs.mjs only.
    expect(page).not.toContain("'ReversedChars'");
  });
});
