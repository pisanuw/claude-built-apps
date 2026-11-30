/**
 * AC-79: scripts/live-check.ts against stubs: a local server stands in for
 * the page and the capture mount's health route, with each way it can fail.
 * The examples check runs in a browser against `vite preview` in
 * e2e/live-check.spec.ts.
 */
import http from 'node:http';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkHealth, checkPage, MAX_BYTES, mountUrlFrom, report } from '../scripts/live-check';

const HTML = fs.readFileSync('index.html', 'utf8');
let answer: { status: number; type: string; body: string } = { status: 200, type: 'text/html', body: HTML };
let server: http.Server;
let base = '';
beforeAll(async () => {
  server = http.createServer((_req, res) => {
    res.writeHead(answer.status, { 'content-type': answer.type });
    res.end(answer.body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
const health = (o: Record<string, unknown>) => (answer = { status: 200, type: 'application/json', body: JSON.stringify(o) });
const GOOD = { status: 'ok', capture: true, payloadVersion: 1, pdfjs: '6.5.438', chromium: '158.0.8127.36', verapdf: 'veraPDF 1.30.4' };

describe('AC-79: the live check, against stubs', () => {
  it('passes for the app\'s page and a health answer with capture: true and the versions', async () => {
    answer = { status: 200, type: 'text/html', body: HTML };
    expect(await checkPage(`${base}/`)).toMatchObject({ ok: true });
    health(GOOD);
    expect(await checkHealth(`${base}/heard-as-check`)).toEqual({ name: 'The health route answers capture: true with the versions', ok: true, detail: 'pdf.js 6.5.438, Chromium 158.0.8127.36, veraPDF 1.30.4' });
  });

  it('fails a page that is not 200, or not the app\'s', async () => {
    answer = { status: 404, type: 'text/html', body: 'Not found' };
    expect(await checkPage(`${base}/`)).toMatchObject({ ok: false, detail: 'HTTP 404' });
    answer = { status: 200, type: 'text/html', body: '<title>Site not found</title>' };
    expect(await checkPage(`${base}/`)).toMatchObject({ ok: false, detail: "the HTML is not the app's" });
    answer = { status: 200, type: 'text/html', body: 'x'.repeat(MAX_BYTES + 1) };
    expect((await checkPage(`${base}/`)).ok).toBe(false);
    expect(await checkPage('http://127.0.0.1:9/')).toMatchObject({ ok: false });
  });

  it('fails a health answer without capture, with another payload version, a missing version, or not JSON', async () => {
    for (const [o, detail] of [
      [{ ...GOOD, capture: false }, 'capture is false'],
      [{ ...GOOD, payloadVersion: null }, 'payloadVersion is null, the page reads 1'],
      [{ ...GOOD, verapdf: undefined }, 'no verapdf version'],
      [{ ...GOOD, pdfjs: '', chromium: 3 }, 'no pdfjs, chromium version'],
    ] as const) {
      health(o);
      expect(await checkHealth(base)).toMatchObject({ ok: false, detail });
    }
    answer = { status: 503, type: 'application/json', body: '{}' };
    expect(await checkHealth(base)).toMatchObject({ ok: false, detail: 'HTTP 503' });
    answer = { status: 200, type: 'text/html', body: '<html>' };
    expect((await checkHealth(base)).ok).toBe(false);
  });

  it('reads the mount from deploy/target.yml and reports one line a check, exit 1 on any failure', () => {
    expect(mountUrlFrom(fs.readFileSync('deploy/target.yml', 'utf8'))).toBe('https://backend-hub-wk2e.onrender.com/heard-as-check');
    expect(mountUrlFrom("env:\n  VITE_CHECK_URL: 'https://x.example/m'\n")).toBe('https://x.example/m');
    expect(mountUrlFrom('env: {}')).toBeNull();
    const lines: string[] = [];
    expect(report([{ name: 'a', ok: true, detail: 'fine' }], (l) => lines.push(l))).toBe(0);
    expect(report([{ name: 'a', ok: true, detail: 'fine' }, { name: 'b', ok: false, detail: 'HTTP 500' }], (l) => lines.push(l))).toBe(1);
    expect(lines).toEqual(['PASS  a: fine', 'PASS  a: fine', 'FAIL  b: HTTP 500']);
  });
});
