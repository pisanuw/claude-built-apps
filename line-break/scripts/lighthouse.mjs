#!/usr/bin/env node
/**
 * AC-75: Lighthouse's mobile run on the page the deploy serves, with no request reaching a live host. Run by hand,
 * outside the app's CI job (Lighthouse is not a dependency of the app):
 *
 *   npm i --prefix /some/dir lighthouse@12.6.1
 *   LIGHTHOUSE_DIR=/some/dir node scripts/lighthouse.mjs [out.json]
 *
 * 1. Builds the app with deploy/target.yml's public values, as the deploy does, into a scratch folder, then passes it
 *    through claude-built-apps `scripts/site-footer.mjs` (injectFooter) and `scripts/site-analytics.mjs`
 *    (injectAnalytics), so it is the page Netlify serves. It needs the monorepo: in the app's own mirror it stops.
 * 2. Serves it on 127.0.0.1, compressed and cached as Netlify serves it, and answers auth.hintwise.org from a stub
 *    on 127.0.0.1 over TLS (a certificate made for the run): the sign-in's user, `touch_person`, the person's progress
 *    and rule (none), the analytics beacon. Chromium resolves auth.hintwise.org to the stub and every other host to
 *    nothing (`--host-resolver-rules`), so no request can reach a live host; the script lists every host asked.
 * 3. Runs Lighthouse (performance only, its default mobile settings: a phone's screen, simulated slow 4G and a 4x
 *    slower processor) on `#/` and `#/level/w1-01`, signed out and with a fake signed-in person (a session stored as
 *    supabase-js stores it), three times each from a cold cache, and prints every run and the medians.
 * Pass: performance at least 90, largest contentful paint under 2.5 s, cumulative layout shift under 0.1, each median.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_SCRIPTS = path.resolve(APP, '../scripts');
const OUT = process.argv[2] ?? null;
const RUNS = Number(process.env.LH_RUNS ?? 3);
const AUTH_PORT = Number(process.env.LH_AUTH_PORT ?? 443);

if (!fs.existsSync(path.join(ROOT_SCRIPTS, 'site-footer.mjs'))) {
  console.error('scripts/lighthouse.mjs needs the monorepo (../scripts/site-footer.mjs and site-analytics.mjs).');
  process.exit(2);
}
const lhDir = process.env.LIGHTHOUSE_DIR;
if (!lhDir) {
  console.error('Set LIGHTHOUSE_DIR to a folder where `npm i lighthouse@12.6.1` was run.');
  process.exit(2);
}
const req = createRequire(path.join(path.resolve(lhDir), 'package.json'));
const lighthouse = (await import(pathToFileURL(req.resolve('lighthouse')).href)).default;
const { chromium } = await import('@playwright/test');
const { build } = await import('vite');

// ---- 1. the page the deploy serves ------------------------------------------------------------------------------
const target = fs.readFileSync(path.join(APP, 'deploy/target.yml'), 'utf8');
const envOf = (name) => new RegExp(`^\\s+${name}: (\\S+)$`, 'm').exec(target)?.[1];
process.env.VITE_SUPABASE_URL = envOf('VITE_SUPABASE_URL');
process.env.VITE_SUPABASE_ANON_KEY = envOf('VITE_SUPABASE_ANON_KEY');
if (process.env.VITE_SUPABASE_URL !== 'https://auth.hintwise.org' || !process.env.VITE_SUPABASE_ANON_KEY) throw new Error('deploy/target.yml: no public values');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-lighthouse-'));
const dir = path.join(work, 'dist');
await build({ root: APP, logLevel: 'warn', build: { outDir: dir, emptyOutDir: true } });
const { injectFooterIntoDir } = await import(pathToFileURL(path.join(ROOT_SCRIPTS, 'site-footer.mjs')).href);
const { injectAnalyticsIntoDir } = await import(pathToFileURL(path.join(ROOT_SCRIPTS, 'site-analytics.mjs')).href);
injectFooterIntoDir(dir, 'line-break');
injectAnalyticsIntoDir(dir, 'line-break');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
if (!html.includes('data-site-footer') || !html.includes('/hw-events.js')) throw new Error('the footer or the analytics tag is missing');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.json': 'application/json' };
const page = http.createServer((rq, rs) => {
  const p = decodeURIComponent(new URL(rq.url ?? '/', 'http://x').pathname);
  const file = path.join(dir, p.endsWith('/') ? `${p}index.html` : p);
  if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void rs.writeHead(404).end();
  const ext = path.extname(file);
  const headers = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' };
  if (/\bgzip\b/.test(String(rq.headers['accept-encoding'] ?? '')) && ext !== '.woff2') {
    rs.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' });
    return void rs.end(zlib.gzipSync(fs.readFileSync(file)));
  }
  rs.writeHead(200, headers);
  fs.createReadStream(file).pipe(rs);
});
await new Promise((ok) => page.listen(0, '127.0.0.1', ok));
const ORIGIN = `http://127.0.0.1:${page.address().port}`;

// ---- 2. auth.hintwise.org, answered on this machine ---------------------------------------------------------------
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=auth.hintwise.org', '-addext', 'subjectAltName=DNS:auth.hintwise.org', '-keyout', path.join(work, 'key.pem'), '-out', path.join(work, 'cert.pem')], { stdio: 'ignore' });
const PERSON = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: { full_name: 'Ann Example' }, created_at: '2026-12-01T00:00:00Z' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 6 * 3600;
const SESSION = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: PERSON.id, role: 'authenticated', aud: 'authenticated', exp, email: PERSON.email })}.c2ln`, token_type: 'bearer', expires_in: 6 * 3600, expires_at: exp, refresh_token: 'refresh', user: PERSON };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
const asked = new Map();
const auth = https.createServer({ key: fs.readFileSync(path.join(work, 'key.pem')), cert: fs.readFileSync(path.join(work, 'cert.pem')) }, (rq, rs) => {
  const u = new URL(rq.url ?? '/', 'https://auth.hintwise.org');
  const key = `${rq.method} ${u.pathname}`;
  asked.set(key, (asked.get(key) ?? 0) + 1);
  const json = (status, body) => {
    rs.writeHead(status, { ...CORS, 'content-type': 'application/json' });
    rs.end(body === undefined ? '' : JSON.stringify(body));
  };
  if (rq.method === 'OPTIONS') return json(204);
  if (u.pathname === '/auth/v1/user') return json(200, PERSON);
  if (u.pathname === '/auth/v1/token') return json(200, SESSION);
  if (u.pathname === '/rest/v1/rpc/touch_person') return json(200, { ok: true });
  if (u.pathname.startsWith('/rest/v1/')) return json(200, []);
  if (u.pathname === '/functions/v1/app-events') return json(204);
  return json(404, { message: 'not in the stub' });
});
await new Promise((ok) => auth.listen(AUTH_PORT, '127.0.0.1', ok));

// ---- 3. Lighthouse ---------------------------------------------------------------------------------------------
const DEBUG_PORT = 9300 + Math.floor(Math.random() * 600);
const profile = path.join(work, 'profile');
const context = await chromium.launchPersistentContext(profile, {
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--no-sandbox',
    '--no-proxy-server',
    '--ignore-certificate-errors',
    `--host-resolver-rules=MAP auth.hintwise.org 127.0.0.1:${AUTH_PORT}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost`,
  ],
});
const tab = context.pages()[0] ?? (await context.newPage());
const cdp = await context.newCDPSession(tab);
await tab.goto(`${ORIGIN}/#/about`);

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const results = [];
// LH_ONLY=in|out and LH_ROUTE=<route> narrow the runs, for a look at one case.
for (const signedIn of [false, true].filter((x) => !process.env.LH_ONLY || process.env.LH_ONLY === (x ? 'in' : 'out'))) {
  for (const route of ['#/', '#/level/w1-01'].filter((r) => !process.env.LH_ROUTE || process.env.LH_ROUTE === r)) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      // A cold cache every run, and the session (or none) in this origin's storage, which Lighthouse then keeps.
      await cdp.send('Network.clearBrowserCache');
      await tab.goto(`${ORIGIN}/#/about`);
      await tab.evaluate(([s, on]) => {
        localStorage.clear();
        if (on) localStorage.setItem('sb-auth-auth-token', s);
      }, [JSON.stringify(SESSION), signedIn]);
      await cdp.send('Network.clearBrowserCache');
      const r = await lighthouse(`${ORIGIN}/${route}`, { port: DEBUG_PORT, logLevel: 'error', onlyCategories: ['performance'], disableStorageReset: true });
      const lhr = r.lhr;
      const hosts = [...new Set((lhr.audits['network-requests'].details?.items ?? []).map((x) => new URL(x.url).host))];
      runs.push({
        score: Math.round((lhr.categories.performance.score ?? 0) * 100),
        lcp: Math.round(lhr.audits['largest-contentful-paint'].numericValue),
        cls: Number(lhr.audits['cumulative-layout-shift'].numericValue.toFixed(4)),
        fcp: Math.round(lhr.audits['first-contentful-paint'].numericValue),
        tbt: Math.round(lhr.audits['total-blocking-time'].numericValue),
        lcpElement: lhr.audits['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.snippet ?? null,
        // What the trace saw, before Lighthouse's simulation of a slow phone and network.
        observed: { fcp: Math.round(lhr.audits.metrics.details?.items?.[0]?.observedFirstContentfulPaint ?? -1), lcp: Math.round(lhr.audits.metrics.details?.items?.[0]?.observedLargestContentfulPaint ?? -1) },
        hosts,
      });
      console.log(JSON.stringify({ signedIn, route, run: i + 1, ...runs.at(-1) }));
      if (process.env.LH_DEBUG) {
        for (const x of lhr.audits['network-requests'].details?.items ?? []) console.log('  request', Math.round(x.networkRequestTime ?? x.startTime ?? -1), Math.round(x.networkEndTime ?? x.endTime ?? -1), x.url.slice(0, 90));
        console.log('  lcp element', JSON.stringify(lhr.audits['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node));
      }
    }
    const m = { signedIn, route, score: median(runs.map((x) => x.score)), lcp: median(runs.map((x) => x.lcp)), cls: median(runs.map((x) => x.cls)), runs };
    m.pass = m.score >= 90 && m.lcp < 2500 && m.cls < 0.1;
    results.push(m);
  }
}
// Did the signed-in runs draw the person? The stub was asked for the user and for touch_person.
const summary = { origin: ORIGIN, authAsked: Object.fromEntries(asked), results: results.map(({ runs, ...x }) => x) };
console.log(JSON.stringify(summary, null, 2));
if (OUT) fs.writeFileSync(OUT, `${JSON.stringify({ ...summary, results }, null, 2)}\n`);
await context.close();
page.close();
auth.close();
fs.rmSync(work, { recursive: true, force: true });
process.exit(results.every((x) => x.pass) ? 0 : 1);
