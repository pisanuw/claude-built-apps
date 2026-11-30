// @vitest-environment jsdom
/**
 * AC-55: viewer quirks. quirks.json is generated from the control fixtures for
 * the pinned pair (never written by hand); a reading difference that matches
 * an entry is listed under "Viewer quirks (not counted against your file)" and
 * left out of the counts, the verdict and the CI rule; a file fault is never a
 * quirk; an entry is a pattern, never a class; and the two entries of the other
 * kind ("No tag is heard with its text", "A link is heard by its URL") are
 * listed once with their number and first page, each within its boundary.
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { findFaults, type Fault } from '../src/core/faults';
import { checkPayload, type HeardRecord, type Payload, type StructNode } from '../src/core/payload';
import { applyQuirks, CANDIDATES, generateQuirks, linksByUrl, matches, QUIRKS, QUIRKS_HEADING, quirkCount, quirksNotApplied, tagsWithoutText, type QuirkEntry } from '../src/core/quirks';
import { NO_DIFFERENCES } from '../src/core/text';
import { clip, normalise } from '../src/core/words';
import { buildResult, toJson, toMarkdown } from '../src/core/report';
import { buildTranscript } from '../src/core/transcript';
import { PINNED_VIEWER } from '../src/core/viewer';
import { resultView } from '../src/ui/result';

const cap = (name: string): Payload => checkPayload(JSON.parse(fs.readFileSync(`test/captures/${name}.json`, 'utf8')));
const result = (p: Payload, entries?: readonly QuirkEntry[]) => buildResult(p, buildTranscript(p), 'x.pdf', undefined, findFaults(p), entries);

afterEach(() => document.body.replaceChildren());

describe('AC-55: quirks.json is generated from the controls for the pinned pair', () => {
  it('equals what the committed control captures give (npm run samples writes it; the image test compares it fresh)', () => {
    const controls = new Map([...new Set(CANDIDATES.map((c) => c.control))].map((n) => [n, { payload: cap(n), findings: findFaults(cap(n)) }]));
    expect(generateQuirks(PINNED_VIEWER, controls)).toEqual(QUIRKS);
    expect(QUIRKS.viewer).toEqual(PINNED_VIEWER);
  });

  it('holds the entries its controls show on this pair, and none for the controls that show nothing', () => {
    expect(QUIRKS.entries.map((e) => [e.id, e.control])).toEqual([
      ['actualtext-not-applied', 'control-actualtext'],
      ['no-tag-text', 'basic'],
      ['link-url', 'roles'],
    ]);
    expect(QUIRKS.controls.find((c) => c.name === 'control-rowspan')!.found).toEqual([]);
    expect(QUIRKS.controls.find((c) => c.name === 'control-order')!.found).toEqual([]);
    // Every difference entry is one class and one role: a pattern, never a class-wide mask (section 9).
    for (const e of QUIRKS.entries.filter((x) => x.kind === 'difference')) expect([e.class, e.role, e.pattern.length > 40]).toEqual(['heard-differs', 'text', true]);
  });

  it('a control missing from the captures stops the generation', () => {
    expect(() => generateQuirks(PINNED_VIEWER, new Map())).toThrow(/control-actualtext was not captured/);
  });
});

describe('AC-55: a matching reading difference is a quirk, listed and not counted', () => {
  it('control-actualtext: "Dr." heard for the ActualText "Doctor" is listed under the quirks, with the fault, and not counted', () => {
    const p = cap('control-actualtext');
    const r = result(p);
    const f = r.faults!.find((x) => x.class === 'heard-differs')!;
    expect(f).toMatchObject({ heard: 'Dr.', intended: 'Doctor', quirk: true, quirkId: 'actualtext-not-applied' });
    expect(r.counts).toEqual({ errors: 0, warnings: 0, quirks: 2 });
    expect(r.verdict).toBe('Passes the validator, reads as intended');
    expect(r.quirks.find((q) => q.id === 'actualtext-not-applied')).toMatchObject({ count: 1, page: 1, unit: 'difference' });
    // Without the entry the same difference is counted: it is the entry, not the class, that sets it apart.
    const bare = result(p, []);
    expect(bare.faults!.find((x) => x.class === 'heard-differs')!.quirk).toBe(false);
    expect(bare.verdict).toBe('Passes the validator, fails the reading');
    // The screen shows both: the entry once, with its number, and the difference it covers, not as an error.
    const v = resultView(document, { payload: p, fileName: 'control-actualtext.pdf' });
    document.body.append(v.el);
    const q = v.el.querySelector('#panel-differences section.quirks')!;
    expect(q.querySelector('h3')!.textContent).toBe(`${QUIRKS_HEADING} (2)`);
    const li = q.querySelector('li[data-quirk="actualtext-not-applied"]')!;
    expect(li.querySelector('.fault-head')!.textContent).toBe('ActualText is not applied: 1 place, first on page 1');
    expect(li.querySelector(':scope ul li.fault .fault-head')!.textContent).toBe('Heard differently (viewer quirk, not counted), page 1');
    expect(li.textContent).not.toContain('Why it matters');
    expect(v.el.querySelector('#tab-differences')!.textContent).toBe('Differences');
    expect(v.el.querySelector('#panel-differences > p.notice')!.textContent).toMatch(/^No differences found/);
    // And both reports.
    expect(JSON.parse(toJson(r)).quirks.map((x: { id: string }) => x.id)).toEqual(['actualtext-not-applied', 'no-tag-text']);
    const md = toMarkdown(r);
    expect(md).toContain(`### ${QUIRKS_HEADING}`);
    expect(md).toContain('- ActualText is not applied: 1 place, first on page 1.');
    expect(md).toContain('  - p. 1: heard "Dr."; intended "Doctor"');
    // R5.1-5: every difference is a quirk, so the Markdown says what the page says.
    expect(md).toContain(NO_DIFFERENCES);
    expect(md).not.toContain('None found.');
  });

  it('R5.1-3: a difference matches the ActualText element only when it is that element, word for word', () => {
    const p = cap('control-actualtext');
    const ctx = { intended: findFaults(p).intended, drawn: new Map<number, string>() };
    const diff = (heard: string, intended: string, page = 1): Fault => ({ key: `heard-differs|text|${intended}`, class: 'heard-differs', kind: 'reading', severity: 'error', page, heard, intended, quirk: false });
    expect(matches('actualtext-not-applied', diff('Dr.', 'Doctor'), ctx)).toBe(true);
    // The reviewer's four: pieces of the element's two texts, not the element.
    for (const [h, i] of [['r', 'to'], ['D', 'Do'], ['Dr', 'or'], ['Dr.', 'Doc']]) expect(matches('actualtext-not-applied', diff(h, i), ctx), `${h}/${i}`).toBe(false);
    // The element, but on another page.
    expect(matches('actualtext-not-applied', diff('Dr.', 'Doctor', 2), ctx)).toBe(false);
  });

  it('R5.2-1: an ActualText element that shares a word with its ActualText is still the quirk; round 1\'s pieces stay counted', () => {
    /** control-actualtext with its Span drawn as `span` (ActualText `alt`) and the next paragraph as `after`, heard as pdf.js hears it (the Reviewer's probe). */
    const probe = (span: string, alt: string, after: string) => {
      const p = JSON.parse(JSON.stringify(cap('control-actualtext'))) as Payload;
      p.runs.find((r) => r.mcid === 2)!.text = span;
      p.runs.find((r) => r.mcid === 3)!.text = after;
      for (const h of p.heard) {
        if (h.n === 'Dr.') h.n = span;
        if (h.n === 'Smith for the results.') h.n = after;
        if (h.d === 'Doctor') h.d = alt;
      }
      const walk = (n: StructNode) => {
        if (n.alt === 'Doctor') n.alt = alt;
        for (const k of n.k) if (k && !('t' in k)) walk(k);
      };
      for (const t of p.structTrees) if (t.tree) walk(t.tree);
      return result(p);
    };
    for (const [span, alt, after, n] of [
      ['Dr. Smith', 'Doctor Smith', 'for the results.', 1],
      ['Fig. 3', 'Figure 3', 'shows the results.', 1],
      ['No. 5', 'Number 5', 'for the results.', 1],
      ['St. John', 'Saint John', 'for the results.', 1],
      ['Dr. J. Smith', 'Doctor John Smith', 'for the results.', 2],
    ] as const) {
      const r = probe(span, alt, after);
      const heard = r.faults!.filter((f) => f.class === 'heard-differs');
      expect(heard.length, span).toBe(n);
      expect(heard.every((f) => f.quirk && f.quirkId === 'actualtext-not-applied'), span).toBe(true);
      expect(r.verdict, span).toBe('Passes the validator, reads as intended');
    }
    expect(probe('Dr. Smith', 'Doctor Smith', 'for the results.').faults!.find((f) => f.quirk)).toMatchObject({ heard: 'Dr.', intended: 'Doctor' });
    // Round 1's four pieces of the control's texts are still not the element (R5.1-3).
    const ctx = { intended: findFaults(cap('control-actualtext')).intended, drawn: new Map<number, string>() };
    const diff = (heard: string, intended: string): Fault => ({ key: `heard-differs|text|${intended}`, class: 'heard-differs', kind: 'reading', severity: 'error', page: 1, heard, intended, quirk: false });
    for (const [h, i] of [['r', 'to'], ['D', 'Do'], ['Dr', 'or'], ['Dr.', 'Doc']]) expect(matches('actualtext-not-applied', diff(h, i), ctx), `${h}/${i}`).toBe(false);
  });

  it('R5.3-4: a piece of an ActualText element with an empty side is not keyed, so a lost word elsewhere on the page stays counted', () => {
    /** control-actualtext with its Span drawn as `span` (ActualText `alt`), and the last paragraph stored as `stored` and heard as `heard` (the Reviewer's probe). */
    const probe = (span: string, alt: string, stored: string, heard: string) => {
      const p = JSON.parse(JSON.stringify(cap('control-actualtext'))) as Payload;
      p.runs.find((r) => r.mcid === 2)!.text = span;
      p.runs.find((r) => r.mcid === 4)!.text = stored;
      for (const h of p.heard) {
        if (h.n === 'Dr.') h.n = span;
        if (h.n === 'End of the document.') h.n = heard;
        if (h.d === 'Doctor') h.d = alt;
      }
      const walk = (n: StructNode) => {
        if (n.alt === 'Doctor') n.alt = alt;
        for (const k of n.k) if (k && !('t' in k)) walk(k);
      };
      for (const t of p.structTrees) if (t.tree) walk(t.tree);
      return result(p);
    };
    const rows = (r: ReturnType<typeof result>) => r.faults!.filter((f) => f.kind === 'reading').map((f) => [f.heard, f.intended, f.quirk]);
    // The case named: "e.g." for "for example", and "for" lost from a later paragraph.
    const eg = probe('e.g.', 'for example', 'Then wait for all the results.', 'Then wait all the results.');
    expect(rows(eg)).toEqual([['', 'for', false], ['e.g.', 'example', true], ['', 'for', false]]);
    expect(eg.verdict).toBe('Passes the validator, fails the reading');
    // The nearest case the old code got right: "Dr." for "Doctor" with the same lost "for".
    const dr = probe('Dr.', 'Doctor', 'Then wait for all the results.', 'Then wait all the results.');
    expect(rows(dr)).toEqual([['Dr.', 'Doctor', true], ['', 'for', false]]);
    // Another form: the empty side on the heard text ("for example" stored, "e.g." as ActualText); and nothing lost.
    const other = probe('for example', 'e.g.', 'End of the document.', 'End of the document.');
    expect(rows(other).filter((x) => x[2] === false).every((x) => x[0] === '' || x[1] === '')).toBe(true);
    expect(rows(probe('Dr. Smith', 'Doctor Smith', 'End of the document.', 'End of the document.'))).toEqual([['Dr.', 'Doctor', true]]);
  });

  it('R5.3-1: nested ActualText elements key only the outermost, so the index is linear in the text', () => {
    /** control-actualtext's Span replaced by `depth` nested Spans with ActualText over one run of `n` words (the Reviewer's probe). */
    const nested = (depth: number, n: number) => {
      const p = JSON.parse(JSON.stringify(cap('control-actualtext'))) as Payload;
      const big = Array.from({ length: n }, (_, i) => `w${i % 997}x${i}`).join(' ');
      p.runs.find((r) => r.mcid === 2)!.text = big;
      for (const h of p.heard) if (h.n === 'Dr.') h.n = big;
      const walk = (node: StructNode) => {
        node.k.forEach((k, i) => {
          if (!k || 't' in k) return;
          if (k.alt === 'Doctor') {
            let inner: StructNode = { r: 'Span', alt: 'Doctor', k: [{ t: 'content', id: 'p10R_mc2' }] };
            for (let d = 1; d < depth; d++) inner = { r: 'Span', alt: `Alt ${d}`, k: [inner] };
            node.k[i] = inner;
          } else walk(k);
        });
      };
      for (const t of p.structTrees) if (t.tree) walk(t.tree);
      return checkPayload(p);
    };
    for (const depth of [1, 2, 40]) {
      const p = nested(depth, 200);
      const ctx = { intended: findFaults(p).intended, drawn: new Map<number, string>() } as Parameters<typeof matches>[2];
      const outer = depth === 1 ? 'Doctor' : `Alt ${depth - 1}`;
      const diff = (heard: string, intended: string): Fault => ({ key: `heard-differs|text|${intended}`, class: 'heard-differs', kind: 'reading', severity: 'error', page: 1, heard, intended, quirk: false });
      const stored = p.runs.find((r) => r.mcid === 2)!.text;
      expect(matches('actualtext-not-applied', diff(clip(normalise(stored)), outer), ctx), `depth ${depth}`).toBe(true);
      // One element keyed, however deep: the inner ones are never read on their own.
      expect(ctx.keyed, `depth ${depth}`).toBe(1);
      if (depth > 1) expect(matches('actualtext-not-applied', diff(clip(normalise(stored)), 'Doctor'), ctx)).toBe(false);
    }
    // Two ActualText elements side by side (not nested) are both keyed.
    const two = JSON.parse(JSON.stringify(cap('control-actualtext'))) as Payload;
    const add = (n: StructNode): boolean => {
      for (const k of n.k) {
        if (!k || 't' in k) continue;
        if (k.alt === 'Doctor') {
          n.k.push({ r: 'Span', alt: 'Mister', k: [{ t: 'content', id: 'p10R_mc3' }] });
          return true;
        }
        if (add(k)) return true;
      }
      return false;
    };
    for (const t of two.structTrees) if (t.tree) add(t.tree);
    const ctx2 = { intended: findFaults(checkPayload(two)).intended, drawn: new Map<number, string>() } as Parameters<typeof matches>[2];
    matches('actualtext-not-applied', { key: 'heard-differs|text|x', class: 'heard-differs', kind: 'reading', severity: 'error', page: 1, heard: 'x', intended: 'y', quirk: false }, ctx2);
    expect(ctx2.keyed).toBe(2);
  });

  it('R5.1-4: the entries apply only to a result read by the pair they were made for; another pair gets none, and a note', () => {
    const p = cap('control-actualtext');
    const other = { ...p, viewer: { ...p.viewer, chromium: '159.0.0.1' } };
    const r = result(other);
    expect(r.quirks).toEqual([]);
    expect(r.faults!.find((f) => f.class === 'heard-differs')!.quirk).toBe(false);
    expect(r.verdict).toBe('Passes the validator, fails the reading');
    const note = quirksNotApplied(other.viewer, QUIRKS.viewer);
    expect(note).toBe(`Viewer quirks are not applied: this result was read by pdf.js ${p.viewer.pdfjs} in Chromium 159.0.0.1, and the quirks list is for pdf.js ${QUIRKS.viewer.pdfjs} in Chromium ${QUIRKS.viewer.chromium}.`);
    expect(r.notes).toContain(note);
    expect(toMarkdown(r)).toContain(note);
    expect(applyQuirks(p, findFaults(p)).note).toBeNull();
    // generateQuirks stops when a control was read by another pair than the one named.
    const controls = new Map([...new Set(CANDIDATES.map((c) => c.control))].map((n) => [n, { payload: cap(n), findings: findFaults(cap(n)) }]));
    controls.set('control-actualtext', { payload: other, findings: findFaults(other) });
    expect(() => generateQuirks(PINNED_VIEWER, controls)).toThrow(/control-actualtext/);
  });

  it('a file fault is never a quirk, whatever its text', () => {
    const ctx = { intended: findFaults(cap('control-actualtext')).intended, drawn: new Map<number, string>() };
    const fileFault: Fault = { key: 'heard-differs|text|Doctor', class: 'untagged-content', kind: 'file', severity: 'error', page: 1, heard: 'Dr.', intended: 'Doctor', quirk: false };
    for (const e of CANDIDATES) expect(matches(e.id, fileFault, ctx)).toBe(false);
    // no-alt's missing-alt and untagged-text's untagged-content stay counted with every candidate as an entry.
    for (const n of ['no-alt', 'untagged-text', 'rtl-reversed', 'table-shape']) {
      const r = result(cap(n), CANDIDATES);
      expect(r.faults!.filter((f) => f.kind === 'file').every((f) => !f.quirk), n).toBe(true);
    }
  });

  it('the entry covers its pattern only: another word lost, or another word heard at the ActualText element, is counted', () => {
    // A word lost elsewhere on the same page.
    const p = cap('control-actualtext');
    for (const h of p.heard) if (h.n === 'Smith for the results.') h.n = 'Smith for the';
    const r = result(p);
    const lost = r.faults!.filter((f) => !f.quirk);
    expect(lost).toHaveLength(1);
    expect(lost[0]).toMatchObject({ class: 'heard-differs', intended: 'results.' });
    // "Mr." heard where the file stores "Dr." with ActualText "Doctor": not the stored text, so not the pattern.
    const q = cap('control-actualtext');
    for (const h of q.heard) if (h.n === 'Dr.') h.n = 'Mr.';
    const r2 = result(q);
    expect(r2.faults!.filter((f) => !f.quirk).map((f) => [f.heard, f.intended])).toEqual([['Mr.', 'Doctor']]);
    expect(r2.verdict).toBe('Passes the validator, fails the reading');
    // AC-40's committed case (a word missing from basic's heard text) is counted with the entry in force.
    const b = checkPayload(JSON.parse(fs.readFileSync('test/cases/basic-heard-word-missing.json', 'utf8')));
    expect(result(b).faults!.filter((f) => !f.quirk)).toHaveLength(1);
  });

  it('rowspan-ignored and order-by-position, which this pair does not show, match only their own pattern', () => {
    // A table difference on a page whose table has a spanning cell.
    const rs = cap('control-rowspan');
    const ctx = { intended: findFaults(rs).intended, drawn: new Map<number, string>() };
    const tableDiff: Fault = { key: 'heard-differs|table|table, 3 rows', class: 'heard-differs', kind: 'reading', severity: 'error', page: 1, heard: 'table, 3 rows, 3 columns', intended: 'table, 3 rows, 2 columns', quirk: false };
    expect(matches('rowspan-ignored', tableDiff, ctx)).toBe(true);
    const plain = { intended: findFaults(cap('table-3x2')).intended, drawn: new Map<number, string>() };
    expect(matches('rowspan-ignored', tableDiff, plain)).toBe(false);
    expect(matches('rowspan-ignored', { ...tableDiff, key: 'heard-differs|text|x' }, ctx)).toBe(false);
    // control-order with its first paragraph heard last: the file draws and tags it first, so the viewer moved it.
    const co = cap('control-order');
    const paras = ['The left column opens the text.', 'It continues down the left side.', 'The right column comes second.'];
    const recs = paras.map((t) => co.heard.find((h) => h.n === t)!);
    recs.forEach((h, k) => (h.n = paras[(k + 1) % paras.length]));
    const moved = result(co, CANDIDATES);
    const orders = moved.faults!.filter((f) => f.class === 'reading-order');
    expect(orders.length).toBeGreaterThan(0);
    expect(orders.every((f) => f.quirk && f.quirkId === 'order-by-position')).toBe(true);
    expect(moved.verdict).toBe('Passes the validator, reads as intended');
    // order-swap.pdf draws its blocks in the heard order: the file's own fault, counted (AC-39).
    const os = result(cap('order-swap'), CANDIDATES);
    expect(os.faults!.filter((f) => f.class === 'reading-order').map((f) => f.quirk)).toEqual([false]);
    expect(os.verdict).toBe('Passes the validator, fails the reading');
  });
});

describe('AC-55: "No tag is heard with its text", within its boundary (acceptance/m2.md: where pdf.js puts owns)', () => {
  it('basic.pdf, its control: the heading, the paragraph, the two column headers and the four cells, first on page 1', () => {
    expect(tagsWithoutText(cap('basic').heard)).toEqual({ count: 8, page: 1 });
    const r = result(cap('basic'));
    expect(r.quirks).toEqual([expect.objectContaining({ id: 'no-tag-text', count: 8, page: 1, unit: 'element' })]);
    expect(quirkCount(r.quirks[0])).toBe('8 elements, first on page 1');
  });

  it('an owns on a child span counts once for the element above it: roles.pdf\'s three list items, not their six spans', () => {
    const p = cap('roles');
    const items = p.heard.filter((h) => h.r === 'listitem');
    expect(items).toHaveLength(3);
    const r = tagsWithoutText(p.heard);
    // 3 headings + 1 paragraph + 3 list items + 1 paragraph (the link's, two spans) + 6 cells + 1 heading + 1 paragraph.
    expect(r.count).toBe(16);
    // Removing the owns of one list item's two spans takes that item out, and only it.
    for (const h of p.heard) if (items[0].c.includes(h.i)) delete h.owns;
    expect(tagsWithoutText(p.heard).count).toBe(15);
  });

  it('an element with no owns, a named element and a figure are not covered; the first page is the first element\'s', () => {
    const rec = (i: string, r: string, extra: Partial<HeardRecord> = {}, p = 2): HeardRecord => ({ p, i, r, c: [], ...extra });
    expect(tagsWithoutText([rec('1', 'heading')])).toEqual({ count: 0, page: 0 });
    expect(tagsWithoutText([rec('1', 'heading', { owns: ['p1R_mc0'], n: 'Named' })]).count).toBe(0);
    expect(tagsWithoutText([rec('1', 'figure', { owns: ['p1R_mc0'] })]).count).toBe(0);
    // An owns of an annotation id alone is the link's, not this entry's.
    expect(tagsWithoutText([rec('1', 'generic', { owns: ['pdfjs_internal_id_27R'] })]).count).toBe(0);
    expect(tagsWithoutText([rec('1', 'heading', { owns: ['p1R_mc0'] }, 3), rec('2', 'paragraph', { owns: ['p1R_mc1'] }, 2)])).toEqual({ count: 2, page: 2 });
  });
});

describe('AC-55: "A link is heard by its URL", within its own boundary', () => {
  const roles = () => cap('roles');
  const link = (p: Payload) => p.heard.find((h) => h.r === 'link')!;

  it('roles.pdf, its control: one link, named by the URI of the annotation its Link element owns, whose own text differs', () => {
    expect(linksByUrl(roles())).toEqual({ count: 1, page: 1 });
    expect(result(roles()).quirks.find((q) => q.id === 'link-url')).toMatchObject({ count: 1, page: 1, unit: 'link' });
  });

  it('(a) a link named anything but the annotation\'s URI is not covered', () => {
    const p = roles();
    link(p).n = 'the project page, elsewhere';
    expect(linksByUrl(p).count).toBe(0);
    const q = roles();
    link(q).pr = {};
    expect(linksByUrl(q).count).toBe(0);
  });

  it('(b) a link whose parent owns no annotation, or an annotation the structure tree does not hold, is not covered', () => {
    const p = roles();
    for (const h of p.heard) if (h.c.includes(link(p).i)) h.owns = ['p10R_mc10'];
    expect(linksByUrl(p).count).toBe(0);
    const q = roles();
    for (const h of q.heard) if (h.c.includes(link(q).i)) h.owns = ['pdfjs_internal_id_99R'];
    expect(linksByUrl(q).count).toBe(0);
  });

  it('(c) a link whose structure element\'s own text is its URI is not covered', () => {
    const p = roles();
    for (const r of p.runs) if (r.text === 'the project page') r.text = 'https://example.org/project';
    expect(linksByUrl(p).count).toBe(0);
  });

  it('a PDF with no tags lists neither entry', () => {
    expect(result({ ...cap('roles'), tagged: false }).quirks).toEqual([]);
  });
});

describe('AC-55: matching stays linear (src/core/ runs on the hub from milestone 6)', () => {
  it('four times the differences take well under sixteen times as long (best of five, in turn; D-93\'s growth test)', () => {
    const p = cap('control-actualtext');
    const findings = findFaults(p);
    const f = findings.faults!.find((x) => x.class === 'heard-differs')!;
    const many = (n: number) => ({ ...findings, faults: Array.from({ length: n }, (_, k) => ({ ...f, heard: k % 2 ? f.heard : `word${k}` })) });
    const once = (input: ReturnType<typeof many>, n: number) => {
      const t0 = performance.now();
      const out = applyQuirks(p, input);
      const t = performance.now() - t0;
      expect(out.faults!.filter((x) => x.quirk)).toHaveLength(Math.floor(n / 2));
      return t;
    };
    const s2 = many(2000);
    const s8 = many(8000);
    // Best of five, small and large in turn, so a burst of load falls on both (Manager's M6 note 5); linear is 4, quadratic 16.
    let small = Infinity;
    let large = Infinity;
    for (let r = 0; r < 5; r++) {
      small = Math.min(small, once(s2, 2000));
      large = Math.min(large, once(s8, 8000));
    }
    expect(large / Math.max(small, 0.5)).toBeLessThan(10);
  }, 60_000);
});
