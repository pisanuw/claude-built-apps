/**
 * The CI check's engine half (AC-66, AC-67): the committed captures read by
 * core/ci.ts, compared with a baseline as the mount gives it.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASELINE_CREATED, MISSING_ALT_INTENDED, ciAnswer, ciCheck, fails, SUMMARY_FAULTS, viewerChangedLine, type CiBaseline } from '../src/core/ci';
import { compareFaults } from '../src/core/faults';
import { runInput, transcriptBody } from '../src/core/history';
import { checkPayload } from '../src/core/payload';
import { buildResult } from '../src/core/report';
import { SIMULATED_LABEL } from '../src/core/text';
import { buildTranscript } from '../src/core/transcript';

const text = (n: string) => fs.readFileSync(`test/captures/${n}.json`, 'utf8');
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** The baseline ci_baseline would return for a saved CI run of `n`. */
function baselineOf(n: string, over: Partial<CiBaseline> = {}): CiBaseline {
  const { run } = ciCheck(text(n), { document: 'report', failOn: 'error', baseline: null }, sha);
  return {
    id: '11111111-1111-4111-8111-111111111111',
    created_at: '2026-11-30T10:00:00.000Z',
    source: 'ci',
    file_sha256: run.file_sha256,
    pdfjs_version: run.pdfjs_version,
    chromium_version: run.chromium_version,
    verdict: run.verdict,
    transcript_sha256: run.transcript_sha256,
    faults: run.faults,
    ...over,
  };
}

describe('AC-67: the first run is the baseline; later runs fail only on a new counted error', () => {
  it('the first run passes with "Baseline created", whatever its faults', () => {
    const { result } = ciCheck(text('no-alt'), { document: 'report', failOn: 'error', baseline: null }, sha);
    expect(result).toMatchObject({ status: 'pass', baselineCreated: true, viewerChanged: false, newFaults: [], baseline: null, label: SIMULATED_LABEL });
    expect(result.summary).toContain(BASELINE_CREATED);
    expect(result.summary.split('\n')[0]).toBe('### Heard-As Check: report: pass');
  });

  it('good-table then no-alt fails with the new missing-alt; good-table twice passes', () => {
    const base = baselineOf('good-table');
    const bad = ciCheck(text('no-alt'), { document: 'report', failOn: 'error', baseline: base }, sha).result;
    expect(bad.status).toBe('fail');
    expect(bad.newFaults.map((f) => f.class)).toContain('missing-alt');
    expect(bad.summary).toContain('#### New faults');
    expect(bad.summary).toMatch(/Figure .*\(error\)/);
    // The figure's line says what is intended, not the words heard twice (Manager's M6 note 3).
    const line = bad.summary.split('\n').find((l) => /Figure .*\(error\)/.test(l))!;
    expect(line).toContain(`heard "figure, no description"; intended ${MISSING_ALT_INTENDED}`);
    const same = ciCheck(text('good-table'), { document: 'report', failOn: 'error', baseline: base }, sha).result;
    expect(same).toMatchObject({ status: 'pass', baselineCreated: false, newFaults: [], fixed: 0 });
    expect(same.baseline).toMatchObject({ id: base.id, fileSha256: base.file_sha256 });
  });

  it('the same fault as many times as the baseline passes; once more fails (a multiset by key)', () => {
    const base = baselineOf('no-alt');
    expect(ciCheck(text('no-alt'), { document: 'r', failOn: 'error', baseline: base }, sha).result.status).toBe('pass');
    // The baseline holds the fault once fewer: the run's copy is new.
    const fewer = { ...base, faults: base.faults!.slice(1) };
    const r = ciCheck(text('no-alt'), { document: 'r', failOn: 'error', baseline: fewer }, sha).result;
    expect(r.status).toBe(base.faults![0].severity === 'error' ? 'fail' : 'pass');
    expect(r.newFaults).toHaveLength(1);
  });

  it('a new warning fails only with failOn=warning; a viewer quirk never counts', () => {
    // rtl-reversed has a reversed-rtl warning (AC-43) and no error.
    const base = baselineOf('good-rtl');
    const warn = ciCheck(text('rtl-reversed'), { document: 'r', failOn: 'error', baseline: base }, sha).result;
    expect(warn.newFaults.some((f) => f.severity === 'warning')).toBe(true);
    expect(warn.newFaults.some((f) => f.severity === 'error')).toBe(false);
    expect(warn.status).toBe('pass');
    expect(ciCheck(text('rtl-reversed'), { document: 'r', failOn: 'warning', baseline: base }, sha).result.status).toBe('fail');
    expect(fails({ severity: 'warning' }, 'error')).toBe(false);
    expect(fails({ severity: 'warning' }, 'warning')).toBe(true);
    expect(fails({ severity: 'error' }, 'error')).toBe(true);
    // control-actualtext's difference is a quirk: listed, never a new fault, against an empty baseline.
    const q = ciCheck(text('control-actualtext'), { document: 'r', failOn: 'warning', baseline: baselineOf('basic', { faults: [] }) }, sha).result;
    expect(q.quirks.map((x) => x.id)).toContain('actualtext-not-applied');
    expect(q.newFaults.some((f) => f.class === 'heard-differs')).toBe(false);
    expect(q.summary).toContain('#### Viewer quirks (not counted)');
  });

  it('another viewer pair than the baseline\'s: viewerChanged, said on the summary\'s first line', () => {
    const base = baselineOf('good-table', { pdfjs_version: '6.4.0', chromium_version: '157.0.1.1' });
    const r = ciCheck(text('good-table'), { document: 'report', failOn: 'error', baseline: base }, sha).result;
    expect(r.viewerChanged).toBe(true);
    expect(r.summary.split('\n')[0]).toBe(viewerChangedLine({ pdfjs: '6.4.0', chromium: '157.0.1.1' }, { pdfjs: r.versions.pdfjs, chromium: r.versions.chromium }));
    expect(r.summary.split('\n')[0]).toMatch(/^The viewer changed from pdf\.js 6\.4\.0 in Chromium 157\.0\.1\.1 to pdf\.js /);
    expect(ciCheck(text('good-table'), { document: 'report', failOn: 'error', baseline: baselineOf('good-table') }, sha).result.viewerChanged).toBe(false);
  });
});

describe('AC-66 and AC-70: the answer and the run saved', () => {
  it('carries status, newFaults, quirks, a Markdown summary, the versions and the label', () => {
    const { result } = ciCheck(text('no-alt'), { document: 'docs/a b.pdf', failOn: 'error', baseline: baselineOf('good-table') }, sha);
    expect(Object.keys(result)).toEqual(expect.arrayContaining(['status', 'newFaults', 'quirks', 'summary', 'versions', 'label', 'viewerChanged']));
    expect(result.versions).toEqual({ pdfjs: '6.5.438', chromium: '158.0.8127.36', verapdf: expect.any(String) });
    expect(result.label).toBe(SIMULATED_LABEL);
    expect(result.summary).toContain(`_${SIMULATED_LABEL.replace(/\./g, '.')}_`);
    // The name's Markdown characters are escaped in the heading.
    expect(result.summary).toContain('### Heard-As Check: docs/a b.pdf: fail');
  });

  it('the run is the page\'s run for the same result, without document or source, and holds no transcript text', () => {
    const { run } = ciCheck(text('no-alt'), { document: 'r', failOn: 'error', baseline: null }, sha);
    const p = checkPayload(JSON.parse(text('no-alt')));
    const r = buildResult(p, buildTranscript(p), 'r.pdf');
    const page: Record<string, unknown> = { ...runInput(r, 'x', sha(transcriptBody(r))) };
    delete page.document_id;
    delete page.source;
    expect(run).toEqual(page);
    expect(Object.keys(run)).not.toContain('transcript');
    expect(JSON.stringify(run)).not.toContain(r.transcript.lines[0].text);
  });

  it('lists at most 50 new faults in the summary, and says how many more', () => {
    const p = checkPayload(JSON.parse(text('no-alt')));
    const r = buildResult(p, buildTranscript(p), 'r.pdf');
    const f = r.faults!.find((x) => !x.quirk)!;
    const many = { ...r, faults: Array.from({ length: 60 }, (_, i) => ({ ...f, key: `${f.key}|${i}` })) };
    const a = ciAnswer(many, { document: 'r', failOn: 'error', baseline: baselineOf('good-table', { faults: [] }) });
    expect(a.newFaults).toHaveLength(60);
    expect(a.summary.split('\n').filter((l) => l.startsWith('- p. '))).toHaveLength(SUMMARY_FAULTS);
    expect(a.summary).toContain('- and 10 more (see the JSON answer).');
    expect(a.status).toBe('fail');
  });

  it('a baseline with no faults column compares as none; an unreadable payload throws', () => {
    const a = ciCheck(text('good-table'), { document: 'r', failOn: 'error', baseline: baselineOf('good-table', { faults: null }) }, sha).result;
    expect(a.fixed).toBe(0);
    expect(() => ciCheck('{"not":"a payload"}', { document: 'r', failOn: 'error', baseline: null }, sha)).toThrow();
  });
});

describe('compareFaults is linear in the faults that share a key (D-132)', () => {
  it('gives the same multiset answer, in the same order, with 20,000 faults of one key', () => {
    const f = (i: number) => ({ key: 'k', i });
    const base = Array.from({ length: 20_000 }, (_, i) => f(i));
    const run = Array.from({ length: 19_990 }, (_, i) => f(100_000 + i));
    const c = compareFaults(base, run);
    expect(c.unchanged).toHaveLength(19_990);
    expect(c.fixed.map((x) => x.i)).toEqual(Array.from({ length: 10 }, (_, i) => 19_990 + i));
    expect(c.new).toEqual([]);
  });
});
