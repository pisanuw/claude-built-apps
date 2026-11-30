// @vitest-environment jsdom
/**
 * AC-51 to AC-54 and AC-56: veraPDF beside the reading, the six verdict
 * sentences, the fixtures of AC-53, a veraPDF that did not run, and the "Not
 * covered" panel; and AC-52's rule that nothing claims a file is compliant,
 * conformant or certified.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findFaults, NO_TREE_LANGUAGE, type Fault } from '../src/core/faults';
import { checkPayload, type Payload } from '../src/core/payload';
import { buildResult, toJson, toMarkdown } from '../src/core/report';
import { VERAPDF_NOT_RUN, VERAPDF_UNDECLARED, checkDone } from '../src/core/text';
import { buildTranscript } from '../src/core/transcript';
import {
  countsOf,
  NOT_COVERED_ALWAYS,
  NOT_COVERED_MARKED,
  NOT_COVERED_NO_LANGUAGE,
  NOT_COVERED_RTL_ORDER,
  NOT_COVERED_RTL_WORDS,
  NOT_COVERED_SOME_LANGUAGE,
  notCoveredOf,
  rtlDrawing,
  verdictOf,
  VERDICTS,
} from '../src/core/verdict';
import { resultView } from '../src/ui/result';

const cap = (name: string): Payload => checkPayload(JSON.parse(fs.readFileSync(`test/captures/${name}.json`, 'utf8')));
const result = (p: Payload) => buildResult(p, buildTranscript(p), 'x.pdf');
const view = (p: Payload) => {
  const v = resultView(document, { payload: p, fileName: 'x.pdf' });
  document.body.replaceChildren(v.el);
  return v.el;
};
const fault = (severity: 'error' | 'warning', quirk = false): Fault => ({ key: 'k', class: 'heard-differs', kind: 'reading', severity, page: 1, heard: '', intended: '', quirk });
const vera = (compliant: boolean) => ({ profile: 'PDF/UA-1 validation profile', version: 'veraPDF 1.30.4', compliant, failedRules: compliant ? 0 : 1, clauses: [], declared: true });

afterEach(() => document.body.replaceChildren());

describe('AC-52: the verdict is one of six sentences', () => {
  it('"fails the reading" means a counted fault of severity error; a warning or a quirk never fails it', () => {
    const tagged = { tagged: true };
    expect(verdictOf({ ...tagged, verapdf: vera(true) }, [])).toBe(VERDICTS[0]);
    expect(verdictOf({ ...tagged, verapdf: vera(true) }, [fault('warning')])).toBe('Passes the validator, reads as intended');
    expect(verdictOf({ ...tagged, verapdf: vera(true) }, [fault('error', true)])).toBe('Passes the validator, reads as intended');
    expect(verdictOf({ ...tagged, verapdf: vera(true) }, [fault('error')])).toBe('Passes the validator, fails the reading');
    expect(verdictOf({ ...tagged, verapdf: vera(false) }, [fault('warning')])).toBe('Fails the validator, reads as intended');
    expect(verdictOf({ ...tagged, verapdf: vera(false) }, [fault('error')])).toBe('Fails the validator and the reading');
    expect(verdictOf({ tagged: false, verapdf: vera(false) }, null)).toBe('No tags found');
    // AC-54: without veraPDF's result, whatever else holds.
    expect(verdictOf({ tagged: false, verapdf: null }, null)).toBe('The validator did not run; reading shown');
    expect(verdictOf({ ...tagged, verapdf: null }, [fault('error')])).toBe('The validator did not run; reading shown');
    expect(VERDICTS).toHaveLength(6);
  });

  it('the counts leave quirks out and count the listed quirk entries', () => {
    expect(countsOf([fault('error'), fault('warning'), fault('warning'), fault('error', true)], 3)).toEqual({ errors: 1, warnings: 2, quirks: 3 });
    expect(countsOf(null, 0)).toEqual({ errors: 0, warnings: 0, quirks: 0 });
  });

  it('the verdict is the first thing under the label, on screen and in both reports, and the live region says it after a check', () => {
    const el = view(cap('order-swap'));
    expect(el.querySelector('.verdict')!.textContent).toBe('Verdict: Passes the validator, fails the reading');
    expect(el.querySelector('.verdict-box')!.textContent).toContain('Counted against the file: 1 error and 0 warnings.');
    const r = result(cap('order-swap'));
    expect(JSON.parse(toJson(r)).verdict).toBe('Passes the validator, fails the reading');
    expect(toMarkdown(r)).toContain('- Verdict: Passes the validator, fails the reading');
    expect(checkDone(r.verdict)).toBe('The check is done. The reading is shown below. Passes the validator, fails the reading.');
  });

  it('no string in the page\'s sources, on any result screen or in any report claims that a file is compliant, conformant or certified', () => {
    const claim = /\b(compliant|conformant|certified)\b/i;
    // The sources the page is built from: every string literal and JSON value (a property name such as `compliant` is not a claim).
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|json|css|html)$/.test(f)) files.push(p);
      }
    };
    walk('src');
    files.push('index.html');
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      if (f.endsWith('.json')) {
        const values: string[] = [];
        JSON.parse(text, (_k, v) => (typeof v === 'string' && values.push(v), v));
        for (const v of values) expect(v, f).not.toMatch(claim);
      } else {
        // Quoted words with a space in them (a bare 'compliant' is a property name); template literals are checked as rendered, below.
        for (const m of text.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) if (/\s/.test(m[0])) expect(m[0], f).not.toMatch(claim);
      }
    }
    // Every committed capture's screen and reports, the JSON's values but not its keys.
    for (const f of fs.readdirSync('test/captures')) {
      const p = cap(f.replace(/\.json$/, ''));
      const r = result(p);
      expect(view(p).textContent, f).not.toMatch(claim);
      expect(toMarkdown(r), f).not.toMatch(claim);
      const values: string[] = [];
      JSON.parse(toJson(r), (_k, v) => (typeof v === 'string' && values.push(v), v));
      expect(values.join('\n'), f).not.toMatch(claim);
    }
  });
});

describe('AC-53: the fixtures veraPDF passes, and the two PDF/UA itself rejects', () => {
  const entries = JSON.parse(fs.readFileSync('test/fixtures/veraPDF.json', 'utf8')) as Record<string, { compliant: boolean }>;

  it('rtl-reversed.pdf: its reversed-rtl fault is a warning (part 3 not read), so the warning form, with the warning listed', () => {
    expect(entries['rtl-reversed'].compliant).toBe(true);
    const r = result(cap('rtl-reversed'));
    expect(r.verdict).toBe('Passes the validator, reads as intended');
    expect(r.faults!.filter((f) => !f.quirk).map((f) => [f.class, f.severity])).toEqual([['reversed-rtl', 'warning']]);
    const el = view(cap('rtl-reversed'));
    expect([...el.querySelectorAll('.warnings li')].map((li) => li.textContent)).toEqual(['Warning: Right-to-left text stored reversed, page 1']);
  });

  it('lang-missing.pdf and repeated-title.pdf: "Passes the validator, reads as intended", with their warnings listed', () => {
    for (const [name, title] of [['lang-missing', 'Language not declared'], ['repeated-title', 'Text said twice']]) {
      expect(entries[name].compliant).toBe(true);
      expect(result(cap(name)).verdict).toBe('Passes the validator, reads as intended');
      expect([...view(cap(name)).querySelectorAll('.warnings li')].map((li) => li.textContent)).toEqual([`Warning: ${title}, page 1`]);
    }
  });

  it('no-alt.pdf and untagged-text.pdf: "Fails the validator and the reading"', () => {
    for (const name of ['no-alt', 'untagged-text']) {
      expect(entries[name].compliant).toBe(false);
      expect(result(cap(name)).verdict).toBe('Fails the validator and the reading');
    }
  });

  it('a file with no warning lists none', () => {
    expect(view(cap('good-table')).querySelector('.warnings')).toBeNull();
  });
});

describe('AC-51: veraPDF\'s result in its own tab', () => {
  it('shows the profile, the version, passes or not, the number of failed rules and the failed clauses', () => {
    const el = view(cap('no-alt'));
    const panel = el.querySelector('#panel-verapdf')!;
    const rows = [...panel.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);
    expect(rows).toEqual([
      ['Validator', 'veraPDF 1.30.4'],
      ['Profile', 'PDF/UA-1 validation profile'],
      ['Result', '1 rule of the profile failed'],
      ['Failed rules', '1'],
    ]);
    expect(panel.querySelector('h3')!.textContent).toBe('The 1 most frequent failed clauses');
    expect(panel.querySelector('.clauses li')!.textContent).toMatch(/^ISO 14289-1:2014 clause 7\.3, test 1: .+ \(1 failed check\)$/);
    expect(panel.textContent).not.toContain(VERAPDF_UNDECLARED);
    const good = view(cap('basic')).querySelector('#panel-verapdf')!;
    expect(good.textContent).toContain('no rule of the profile failed');
    expect(good.querySelector('.clauses')).toBeNull();
  });

  it('a file that declares no PDF/UA part was checked against PDF/UA-1, and says so; at most 10 clauses are shown', () => {
    const p = cap('no-alt');
    const c = p.verapdf!.clauses[0];
    p.verapdf = { ...p.verapdf!, declared: false, failedRules: 12, clauses: Array.from({ length: 12 }, (_, k) => ({ ...c, clause: `7.${k}` })) };
    const el = view(p);
    expect(el.querySelector('#panel-verapdf .notice')!.textContent).toBe(VERAPDF_UNDECLARED);
    expect(el.querySelectorAll('#panel-verapdf .clauses li')).toHaveLength(10);
    const r = result(p);
    expect(r.verapdf!.clauses).toHaveLength(10);
    expect(r.verapdf!.declared).toBe(false);
    expect(toMarkdown(r)).toContain(`- ${VERAPDF_UNDECLARED}`);
  });
});

describe('AC-54: veraPDF did not run', () => {
  it('a timeout, a failure, or no report: the words, the verdict, and never "no veraPDF faults" (acceptance/m2.md)', () => {
    for (const verapdfError of ['timeout', 'failed', null] as const) {
      const p = { ...cap('basic'), verapdf: null, verapdfError };
      const r = result(p);
      expect(r.verdict).toBe('The validator did not run; reading shown');
      const el = view(p);
      expect(el.querySelector('.verdict-box .notice')!.textContent).toBe(VERAPDF_NOT_RUN);
      const panel = el.querySelector('#panel-verapdf')!;
      expect(panel.textContent).toBe(VERAPDF_NOT_RUN);
      expect(panel.textContent).not.toMatch(/no rule|failed rules|0 rules/i);
      expect(toMarkdown(r)).toMatch(/veraPDF could not run.*The reading is shown without it\./);
      expect(JSON.parse(toJson(r))).toMatchObject({ verapdf: null, verdict: 'The validator did not run; reading shown' });
      // The reading is still shown.
      expect(el.querySelectorAll('.transcript li').length).toBeGreaterThan(3);
    }
  });
});

describe('AC-56: the "Not covered" panel', () => {
  it('lists the viewers, the screen readers, size-dependent bugs with pdf.js#22597, forms, math and OCR, conformance, and marked content while part 3 is not read', () => {
    const el = view(cap('good-table'));
    const items = [...el.querySelectorAll('#panel-not-covered li')].map((li) => li.textContent);
    expect(items.slice(0, 5)).toEqual([...NOT_COVERED_ALWAYS]);
    expect(items.join(' ')).toMatch(/Acrobat.*Chrome's built-in PDF viewer.*Firefox's own accessibility layer/);
    expect(items.join(' ')).toMatch(/NVDA, JAWS or VoiceOver/);
    expect(items.join(' ')).toMatch(/mozilla\/pdf\.js#22597/);
    expect(items.join(' ')).toMatch(/Forms, spoken math and text in images \(OCR\)/);
    expect(items.join(' ')).toMatch(/Conformance or certification/);
    expect(items).toContain(NOT_COVERED_MARKED);
    expect(el.querySelector('#tab-not-covered')!.textContent).toBe('Not covered');
    // With part 3 read, the marked-content line goes.
    expect(notCoveredOf(cap('good-table'), findFaults(cap('good-table')), true)).not.toContain(NOT_COVERED_MARKED);
  });

  it('AC-44\'s words for a tree that declares no language; other words where the tree declares some (acceptance/m4.md)', () => {
    for (const n of ['basic', 'roles']) {
      const nc = result(cap(n)).notCovered;
      expect(nc, n).toContain(NOT_COVERED_NO_LANGUAGE);
      expect(nc, n).not.toContain(NOT_COVERED_SOME_LANGUAGE);
    }
    expect(NOT_COVERED_NO_LANGUAGE).toBe(NO_TREE_LANGUAGE);
    expect(NO_TREE_LANGUAGE).toContain('the file declares no language in its structure tree');
    // lang-missing with every lang taken out of its tree: AC-44's case.
    const lm = cap('lang-missing');
    const strip = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      const o = n as { lang?: string; k?: unknown[] };
      delete o.lang;
      for (const k of o.k ?? []) strip(k);
    };
    for (const s of lm.structTrees) strip(s.tree);
    expect(result(lm).notCovered).toContain(NOT_COVERED_NO_LANGUAGE);
    // rtl-reversed and good-rtl declare `he` on the Hebrew paragraph: the sentence must not say the file declares none.
    for (const n of ['rtl-reversed', 'good-rtl']) {
      const nc = result(cap(n)).notCovered;
      expect(nc, n).toContain(NOT_COVERED_SOME_LANGUAGE);
      expect(nc.join(' '), n).not.toMatch(/declares no language/);
    }
    // A tree with a language over all its text gives neither.
    expect(result(cap('good-table')).notCovered.join(' ')).not.toMatch(/language in force|declares no language/);
  });

  it('D-116\'s limits where they apply: word order inside a right-to-left line, and line order on a page drawn as several strings', () => {
    expect(result(cap('rtl-reversed')).notCovered).toContain(NOT_COVERED_RTL_WORDS);
    expect(result(cap('rtl-reversed')).notCovered).not.toContain(NOT_COVERED_RTL_ORDER);
    expect(result(cap('good-table')).notCovered).not.toContain(NOT_COVERED_RTL_WORDS);
    const p = cap('rtl-reversed');
    const run = p.runs.find((r) => /[א-ת]/.test(r.text))!;
    const words = run.text.split(' ');
    p.runs.splice(p.runs.indexOf(run), 1, ...words.map((w) => ({ ...run, text: w })));
    expect(rtlDrawing(p)).toEqual({ rtl: true, pieces: true });
    expect(result(p).notCovered).toContain(NOT_COVERED_RTL_ORDER);
    expect(rtlDrawing(cap('good-table'))).toEqual({ rtl: false, pieces: false });
  });

  it('a language the check does not know is named; a PDF with no tags lists only what no result covers', () => {
    const p = cap('lang-span');
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      const o = n as { lang?: string; k?: unknown[] };
      if (o.lang === 'ar') o.lang = 'x-klingon';
      for (const k of o.k ?? []) walk(k);
    };
    for (const s of p.structTrees) walk(s.tree);
    expect(result(p).notCovered.join(' ')).toContain('The script of text in the language x-klingon is not compared with that language');
    const none = result({ ...cap('basic'), tagged: false }).notCovered;
    expect(none).toEqual([...NOT_COVERED_ALWAYS, NOT_COVERED_MARKED]);
  });

  it('the JSON\'s notCovered carries the same entries, and the Markdown lists them', () => {
    const r = result(cap('rtl-reversed'));
    expect(JSON.parse(toJson(r)).notCovered).toEqual(r.notCovered);
    const md = toMarkdown(r);
    expect(md).toContain('## Not covered');
    expect(md).toContain(`- ${NOT_COVERED_SOME_LANGUAGE}`);
  });
});
