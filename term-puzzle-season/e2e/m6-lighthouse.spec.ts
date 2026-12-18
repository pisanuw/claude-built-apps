import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http2 from 'node:http2';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import puppeteer from 'puppeteer-core';
import { PgRest } from '../test/pglite-rest';
import { CORS, SESSION_KEY, sessionText, type Person } from './stubs';
import { makeWorld, type World } from './world';

/**
 * AC-54: Lighthouse (its mobile preset: a phone's screen, simulated slow 4G and a slower processor) on the production
 * build that `vite preview` serves, with the stand-in Data API: the home page, a group page, a puzzle page and the board
 * (the season page). Each needs a performance score of at least 90, a largest contentful paint under 2.5 seconds and a
 * layout shift of 0.1 or less.
 *
 * The stand-in answers on a real HTTP/2 server in this process, which Chromium reaches for auth.hintwise.org
 * (`--host-resolver-rules`, a certificate made for the run and accepted with `--ignore-certificate-errors`), so the run
 * has real connections to simulate, as the live page has (the live Data API answers over HTTP/2: D-115). Answering the
 * requests inside the browser instead (request interception) leaves Lighthouse no connection to measure, and it then
 * counts a cold one for every request; over HTTP/1.1 it counts one connection, and its handshake, for each of the six
 * the browser opens.
 * Lighthouse drives its own Chromium (the one Playwright uses) through puppeteer, which only puts the person's session
 * in storage before the page loads.
 */
let rest: PgRest;
const people: Person[] = [];
let w: World;
let server: http2.Http2SecureServer;
let port = 0;
/** The throwaway key and certificate, removed after the run (review m6 r1, other notes). */
let certDir = '';

test.beforeAll(async () => {
  rest = await PgRest.start();
  w = await makeWorld(rest, people, 'Speed club');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tps-lighthouse-'));
  certDir = dir;
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=auth.hintwise.org', '-addext', 'subjectAltName=DNS:auth.hintwise.org', '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem')], { stdio: 'ignore' });
  // HTTP/2, as the live Data API answers (one connection for every request), and HTTP/1.1 for anything that asks for it.
  server = http2.createSecureServer({ key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')), allowHTTP1: true }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => void answer(req.method ?? 'GET', `https://auth.hintwise.org${req.url ?? '/'}`, req.headers as unknown as Record<string, string>, chunks.length ? Buffer.concat(chunks).toString('utf8') : null).then((r) => res.writeHead(r.status, r.headers).end(r.body)));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  port = (server.address() as AddressInfo).port;
});

test.afterAll(async () => {
  await new Promise((ok) => server?.close(ok));
  if (certDir) fs.rmSync(certDir, { recursive: true, force: true });
});

test('AC-54: Lighthouse, mobile preset, on the home page, a group page, a puzzle page and the board: score 90 or more, LCP under 2.5 s, CLS 0.1 or less', async () => {
  test.setTimeout(600_000);
  const base = String(test.info().project.use.baseURL);
  const executable = (test.info().project.use.launchOptions?.executablePath as string | undefined) ?? chromium.executablePath();
  const pages = [
    { name: 'home', who: w.ann, url: w.urls.home, ready: '#groups-heading' },
    { name: 'group', who: w.ann, url: w.urls.group, ready: '#players-heading' },
    { name: 'puzzle', who: w.ben, url: w.urls.puzzle, ready: '#puzzle-input' },
    { name: 'board', who: w.ben, url: w.urls.season, ready: 'table.board' },
  ];
  type Result = { name: string; score: number; lcp: number; cls: number };
  const results: Result[] = [];
  /** Each page three times, and the median of each figure: one lab run varies with the machine (D-115). */
  const RUNS = 3;
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  for (const p of pages) {
    const runs: Result[] = [];
    for (let i = 0; i < RUNS; i++) runs.push(await measure(p));
    results.push({ name: p.name, score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)), cls: median(runs.map((r) => r.cls)) });
  }
  /** One Lighthouse run of one page, in a Chromium of its own. */
  async function measure(p: (typeof pages)[number]): Promise<Result> {
    const chrome = await chromeLauncher.launch({
      chromePath: executable,
      chromeFlags: ['--headless=new', '--no-sandbox', '--ignore-certificate-errors', '--no-proxy-server', `--host-resolver-rules=MAP auth.hintwise.org 127.0.0.1:${port}, MAP challenges.cloudflare.com 127.0.0.1:9`],
    });
    try {
      const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
      const page = await browser.newPage();
      // The person's session, in storage before the page's scripts run (Lighthouse keeps storage: disableStorageReset).
      await page.evaluateOnNewDocument((k: string, s: string) => localStorage.setItem(k, s), SESSION_KEY, sessionText(p.who));
      const run = await lighthouse(`${base}${p.url}`, { logLevel: 'error', onlyCategories: ['performance'], disableStorageReset: true }, undefined, page);
      if (!run) throw new Error('Lighthouse gave no result');
      const lhr = run.lhr;
      // The run drew the page it was meant to (not a sign-in screen or an error).
      expect(await page.$(p.ready), `${p.name}: ${p.ready}`).not.toBeNull();
      const result = { name: p.name, score: Math.round((lhr.categories.performance.score ?? 0) * 100), lcp: Math.round(lhr.audits['largest-contentful-paint'].numericValue ?? Infinity), cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity };
      await browser.disconnect();
      return result;
    } finally {
      chrome.kill();
    }
  }
  test.info().annotations.push({ type: 'lighthouse', description: JSON.stringify(results) });
  console.log(`Lighthouse: ${JSON.stringify(results)}`);
  for (const r of results) {
    expect(r.score, `${r.name}: ${JSON.stringify(r)}`).toBeGreaterThanOrEqual(90);
    expect(r.lcp, `${r.name}: ${JSON.stringify(r)}`).toBeLessThan(2500);
    expect(r.cls, `${r.name}: ${JSON.stringify(r)}`).toBeLessThanOrEqual(0.1);
  }
});

/** auth.hintwise.org from the stand-in: the Data API, the signed-in user, and nothing for the rest. */
async function answer(method: string, url: string, headers: Record<string, string>, body: string | null): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  const u = new URL(url);
  if (method === 'OPTIONS') return { status: 204, headers: { ...CORS, 'access-control-max-age': '600' }, body: '' };
  if (u.pathname.startsWith('/rest/v1/')) {
    const r = await rest.handle({ method, url, headers, body });
    return { status: r.status, headers: { ...CORS, ...r.headers }, body: r.body };
  }
  const json = { ...CORS, 'content-type': 'application/json' };
  if (u.pathname.startsWith('/auth/v1/user')) {
    const sub = /^Bearer [^.]+\.([^.]+)\./i.exec(headers.authorization ?? '')?.[1];
    const id = sub ? (JSON.parse(Buffer.from(sub, 'base64url').toString('utf8')) as { sub?: string }).sub : undefined;
    const p = people.find((x) => x.id === id);
    if (p) return { status: 200, headers: json, body: JSON.stringify({ id: p.id, email: p.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: { full_name: p.name } }) };
  }
  return { status: 200, headers: json, body: 'null' };
}
