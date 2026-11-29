/** Reading the mount's result (payloadVersion 1, D-37): the shape is checked, the size capped before parsing. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPayload, MAX_RESULT_CHARS, parsePayload, PayloadError, PAYLOAD_VERSION } from '../src/core/payload';

const basic = fs.readFileSync('test/captures/basic.json', 'utf8');
const obj = () => JSON.parse(basic) as Record<string, unknown>;

describe('parsePayload', () => {
  it('reads a recorded capture, version 1, and keeps its parts', () => {
    const p = parsePayload(basic);
    expect(PAYLOAD_VERSION).toBe(1);
    expect(p.viewer).toEqual({ pdfjs: '6.5.438', chromium: '158.0.8127.36' });
    expect(p.file.pages).toBe(1);
    expect(p.heard.length).toBeGreaterThan(10);
    expect(p.structTrees[0].tree?.r).toBe('Root');
    expect(p.runs[0]).toMatchObject({ p: 1, mcid: 0, text: 'Quarterly sales' });
    expect(p.verapdf?.compliant).toBe(true);
    expect(p.verapdfError).toBeNull();
  });

  it('refuses a text over the cap before parsing it, at the cap it parses', () => {
    expect(() => parsePayload(' '.repeat(MAX_RESULT_CHARS + 1))).toThrow(/too large/);
    expect(() => parsePayload(' '.repeat(MAX_RESULT_CHARS))).toThrow(/not JSON/);
  });

  it('refuses another version, a missing part, or a wrong shape', () => {
    const bad = (f: (o: Record<string, unknown>) => void) => {
      const o = obj();
      f(o);
      return () => checkPayload(o);
    };
    expect(() => checkPayload(null)).toThrow(PayloadError);
    expect(() => checkPayload([])).toThrow(/not an object/);
    expect(bad((o) => (o.payloadVersion = 2))).toThrow(/version/);
    expect(bad((o) => delete o.viewer)).toThrow(/viewer/);
    expect(bad((o) => (o.file = { bytes: 1 }))).toThrow(/file/);
    expect(bad((o) => (o.tagged = 'yes'))).toThrow(/flags/);
    expect(bad((o) => (o.notes = [1]))).toThrow(/notes/);
    expect(bad((o) => ((o.heard as unknown[]).push({ p: 1, i: 2, r: 'x', c: [] })))).toThrow(/heard/);
    expect(bad((o) => ((o.heard as unknown[]).push({ p: 1, i: '2', r: 'x', c: [], n: 3 })))).toThrow(/heard/);
    expect(bad((o) => ((o.heard as unknown[]).push({ p: 1, i: '2', r: 'x', c: [], owns: [1] })))).toThrow(/heard/);
    expect(bad((o) => ((o.heard as unknown[]).push({ p: 1, i: '2', r: 'x', c: [], pr: 'x' })))).toThrow(/heard/);
    expect(bad((o) => ((o.runs as unknown[]).push({ p: 1, mcid: 'a', text: '', tags: [] })))).toThrow(/runs/);
    expect(bad((o) => (o.structTrees = [{ p: 1, tree: 'x' }]))).toThrow(/structTrees/);
    expect(bad((o) => (o.structTrees = [{ p: 1, tree: { r: 'Root', k: [{ k: [] }] } }]))).toThrow(/structure element/);
    expect(bad((o) => (o.structTrees = [{ p: 1, tree: { r: 'Root', k: [5] } }]))).toThrow(/structure node/);
    expect(bad((o) => (o.structTrees = [{ p: 1, tree: { r: 'Root', lang: 3, k: [] } }]))).toThrow(/lang/);
    expect(bad((o) => (o.verapdf = 'x'))).toThrow(/verapdf/);
  });

  it('accepts what the mount may leave empty: no veraPDF, a null tree, a null kid, an unknown veraPDF error', () => {
    const o = obj();
    o.verapdf = null;
    o.verapdfError = 'something';
    o.declaredUa = undefined;
    o.structTrees = [{ p: 1, tree: null }, { p: 2, tree: { r: 'Root', k: [null, { t: 'content', id: 'x' }] } }];
    const p = checkPayload(o);
    expect(p.verapdf).toBeNull();
    expect(p.verapdfError).toBeNull();
    expect(p.declaredUa).toBeNull();
    expect(checkPayload({ ...obj(), verapdfError: 'timeout' }).verapdfError).toBe('timeout');
  });
});
