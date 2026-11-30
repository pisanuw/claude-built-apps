/** AC-33 and AC-34: the result object, the JSON and Markdown reports, their names. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPayload } from '../src/core/payload';
import { buildResult, reportBase, reportName, toJson, toMarkdown } from '../src/core/report';
import { NO_TAG_TEXT_NOTE, SIMULATED_LABEL } from '../src/core/text';
import { buildTranscript } from '../src/core/transcript';
import { viewerLabel } from '../src/core/viewer';

const payload = checkPayload(JSON.parse(fs.readFileSync('test/captures/basic.json', 'utf8')));
const result = buildResult(payload, buildTranscript(payload), 'basic.pdf');

describe('AC-33: every report names the viewer and says what it is', () => {
  it('the result object, the JSON and the Markdown carry "pdf.js <version> in Chromium <version>" and the sentence', () => {
    const label = 'pdf.js 6.5.438 in Chromium 158.0.8127.36';
    expect(viewerLabel(payload.viewer)).toBe(label);
    expect(result.viewer.label).toBe(label);
    expect(result.label).toBe('Simulated from pdf.js in Chromium; evaluation, not certification.');
    const json = JSON.parse(toJson(result)) as typeof result;
    expect(json.viewer.label).toBe(label);
    expect(json.label).toBe(SIMULATED_LABEL);
    const md = toMarkdown(result);
    expect(md).toContain(label);
    expect(md).toContain(SIMULATED_LABEL);
  });
});

describe('AC-34: the downloads', () => {
  it('the JSON file is the result object of section 4, schema 1', () => {
    const json = JSON.parse(toJson(result)) as Record<string, unknown>;
    expect(Object.keys(json)).toEqual(['schema', 'viewer', 'file', 'notes', 'transcript', 'intended', 'faults', 'quirks', 'verapdf', 'verapdfError', 'verdict', 'counts', 'label', 'notCovered']);
    expect(json.schema).toBe(1);
    expect(json.file).toEqual({ name: 'basic.pdf', sha256: payload.file.sha256, bytes: payload.file.bytes, pages: 1, pagesRead: 1 });
    const t = json.transcript as { lines: { n: number; page: number; text: string }[]; note: string };
    expect(t.lines[0]).toEqual({ n: 1, page: 1, text: 'Language in the structure tree: none' });
    expect(t.note).toBe(NO_TAG_TEXT_NOTE);
    // Milestone 5's parts: the viewer quirks, the verdict, the counts and the "Not covered" list.
    expect(json.quirks).toEqual([expect.objectContaining({ id: 'no-tag-text', title: 'No tag is heard with its text', count: 8, page: 1 })]);
    expect(json.verdict).toBe('Passes the validator, reads as intended');
    expect(json.counts).toEqual({ errors: 0, warnings: 0, quirks: 1 });
    expect((json.notCovered as string[])[0]).toMatch(/^Acrobat/);
    // Milestone 4's: the intended reading, joined, and the faults (none on basic.pdf).
    expect((json.intended as { text: string }[]).map((l) => l.text).slice(0, 3)).toEqual(['Language in the structure tree: none', 'heading level 1: Quarterly sales', 'paragraph: Sales by region for the third quarter.']);
    expect(json.faults).toEqual([]);
    expect(json.verapdf).toMatchObject({ profile: 'PDF/UA-1 validation profile', compliant: true, failedRules: 0 });
  });

  it('the Markdown file holds the same facts: file, pages, notes, the note and every transcript line with its page', () => {
    const withNotes = buildResult({ ...payload, notes: ['Read the first 60 of 75 pages.'] }, buildTranscript(payload), 'my *file*.pdf', '2026-11-29');
    const md = toMarkdown(withNotes);
    expect(md).toContain('# Heard-As Check: my \\*file\\*.pdf');
    expect(md).toContain(`sha256 ${payload.file.sha256}`);
    expect(md).toContain('- Pages: 1, read 1');
    expect(md).toContain('- Read the first 60 of 75 pages.');
    expect(md).toContain('- Recorded on 2026-11-29');
    expect(md).toContain(NO_TAG_TEXT_NOTE);
    for (const l of withNotes.transcript.lines) expect(md).toContain(`p. ${l.page}  ${l.text}`);
    expect(JSON.parse(toJson(withNotes)).recordedAt).toBe('2026-11-29');
  });

  it('a transcript line with backticks cannot end the Markdown code block', () => {
    const t = { lines: [{ n: 1, page: 1, text: 'a ``` b ```` c' }], noTagText: false, languagesUnplaced: 0 };
    const md = toMarkdown(buildResult({ ...payload, verapdf: null }, t, 'x.pdf'));
    expect(md).toContain('`````\np. 1  a ``` b ```` c\n`````');
    expect(buildResult({ ...payload, verapdf: null }, t, 'x.pdf').transcript.note).toBeNull();
  });

  it('R3.1-5: the Markdown holds every fact of the JSON\'s veraPDF result, in words that claim no compliance', () => {
    const sample = JSON.parse(fs.readFileSync('src/samples/no-alt.json', 'utf8')) as { payload: unknown };
    const p = checkPayload(sample.payload);
    const r = buildResult(p, buildTranscript(p), 'no-alt.pdf');
    const md = toMarkdown(r);
    const v = r.verapdf!;
    expect(v.compliant).toBe(false);
    expect(md).toContain('## veraPDF');
    expect(md).toContain(`- Validator: ${v.version}`);
    expect(md).toContain(`- Profile: ${v.profile}`);
    expect(md).toContain('- Result: 1 rule of the profile failed');
    expect(v.clauses.length).toBeGreaterThan(0);
    for (const c of v.clauses) {
      expect(md).toContain(`clause ${c.clause}, test ${c.testNumber}, ${c.failedChecks} failed`);
      expect(md).toContain(c.description.slice(0, 40));
      expect(md).toContain(c.specification);
    }
    // The file that passes: the opposite case.
    const good = toMarkdown(result);
    expect(good).toContain('- Result: no rule of the profile failed');
    expect(good).not.toContain('Most frequent failed clauses');
    expect(`${md}${good}`).not.toMatch(/\b(compliant|conformant|certified)\b/i);
  });

  it('R3.1-7: a veraPDF that timed out or failed is said in the JSON and the Markdown; none at all is said too', () => {
    for (const [err, words] of [['timeout', 'veraPDF could not run (it ran out of time). The reading is shown without it.'], ['failed', 'veraPDF could not run (it failed). The reading is shown without it.']] as const) {
      const r = buildResult({ ...payload, verapdf: null, verapdfError: err }, buildTranscript(payload), 'x.pdf');
      expect(r.verapdf).toBeNull();
      expect(r.verapdfError).toBe(err);
      expect(toMarkdown(r)).toContain(words);
    }
    const none = buildResult({ ...payload, verapdf: null, verapdfError: null }, buildTranscript(payload), 'x.pdf');
    // A null result never reads as "no veraPDF faults" (acceptance/m2.md): it says veraPDF did not run.
    expect(toMarkdown(none)).toContain('veraPDF could not run. The reading is shown without it.');
    expect(none.verdict).toBe('The validator did not run; reading shown');
    // With a result, no error is carried.
    expect(buildResult({ ...payload, verapdfError: 'failed' }, buildTranscript(payload), 'x.pdf').verapdfError).toBeNull();
  });

  it('R3.1-2: a language change whose words are not heard is said in the notes of both reports', () => {
    const r = buildResult(payload, { ...buildTranscript(payload), languagesUnplaced: 2 }, 'x.pdf');
    expect(r.notes).toEqual(['The structure tree marks 2 changes of language whose words were not found in the heard text; they have no language line.']);
    expect(toMarkdown(r)).toContain('- The structure tree marks 2 changes of language');
    expect(result.notes).toEqual([]);
  });

  it('names each file <file name>.heard-as.<json|md>', () => {
    expect(reportName('basic.pdf', 'json')).toBe('basic.heard-as.json');
    expect(reportName('Report 2026.PDF', 'md')).toBe('Report 2026.heard-as.md');
    expect(reportName('notes', 'md')).toBe('notes.heard-as.md');
    expect(reportBase('C:\\docs\\a<b>.pdf')).toBe('ab');
    expect(reportBase('../x/y.pdf')).toBe('y');
    expect(reportBase('\u0007.pdf')).toBe('result');
  });
});
