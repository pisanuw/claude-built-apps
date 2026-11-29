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
    expect(Object.keys(json)).toEqual(['schema', 'viewer', 'file', 'notes', 'transcript', 'intended', 'faults', 'quirks', 'verapdf', 'verdict', 'label', 'notCovered']);
    expect(json.schema).toBe(1);
    expect(json.file).toEqual({ name: 'basic.pdf', sha256: payload.file.sha256, bytes: payload.file.bytes, pages: 1, pagesRead: 1 });
    const t = json.transcript as { lines: { n: number; page: number; text: string }[]; note: string };
    expect(t.lines[0]).toEqual({ n: 1, page: 1, text: 'Document language: not declared' });
    expect(t.note).toBe(NO_TAG_TEXT_NOTE);
    // Milestone 5's parts are not built yet: null, never an empty list that would read as "none found" (D-65).
    for (const k of ['quirks', 'verdict', 'notCovered']) expect(json[k], k).toBeNull();
    // Milestone 4's: the intended reading, joined, and the faults (none on basic.pdf).
    expect((json.intended as { text: string }[]).map((l) => l.text).slice(0, 3)).toEqual(['Document language: not declared', 'heading level 1: Quarterly sales', 'paragraph: Sales by region for the third quarter.']);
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
    const t = { lines: [{ n: 1, page: 1, text: 'a ``` b ```` c' }], noTagText: false };
    const md = toMarkdown(buildResult({ ...payload, verapdf: null }, t, 'x.pdf'));
    expect(md).toContain('`````\np. 1  a ``` b ```` c\n`````');
    expect(buildResult({ ...payload, verapdf: null }, t, 'x.pdf').transcript.note).toBeNull();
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
