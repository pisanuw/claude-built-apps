// Run with: node --test scripts/site-headers.test.mjs
// The last tests read target.yml with the deploy runner's YAML parser and run the runner, so they need `npm ci` in accessibility-lens/deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addSiteHeaders,
  appendBaseline,
  baselineFor,
  BLOCK_END,
  BLOCK_START,
  describeHeaders,
  hasFrameAncestors,
  headerSettings,
  parseHeadersFile,
  splitBaseline,
  writeSiteHeaders,
} from './site-headers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGE = '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>';
const BUILD = { 'index.html': PAGE, 'assets/index-abc123.js': 'console.log(1);\n', 'assets/index-abc123.css': 'body{}\n' };
const BASELINE = `${BLOCK_START}
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
${BLOCK_END}
`;
const SHARE_A_DECK = readFileSync(path.join(ROOT, 'share-a-deck/public/_headers'), 'utf8');

/** A temporary copy of a build output: index.html, assets, and an app's own _headers when given. */
function publishDir(headers) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'site-headers-'));
  const files = headers === undefined ? BUILD : { ...BUILD, _headers: headers };
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), body);
  }
  return dir;
}
const read = (dir) => readFileSync(path.join(dir, '_headers'), 'utf8');

/** Every header the file sets on every path, names lowercased; fails when one is set twice anywhere. */
function served(text) {
  const all = parseHeadersFile(text).flatMap((b) => b.headers.map((h) => ({ ...h, path: b.path })));
  const names = all.map((h) => h.name);
  assert.equal(new Set(names).size, names.length, `a header is set twice: ${names.join(', ')}`);
  return Object.fromEntries(all.filter((h) => h.path === '/*').map((h) => [h.name, h.value]));
}

test('an app with no _headers gets the baseline, and nothing else changes', () => {
  const dir = publishDir();
  const r = addSiteHeaders({}, dir);
  assert.equal(read(dir), BASELINE);
  assert.equal(r.result.file, 'written');
  assert.deepEqual(r.warnings, []);
  for (const [name, body] of Object.entries(BUILD)) assert.equal(readFileSync(path.join(dir, name), 'utf8'), body);
});

test("share-a-deck's own file is kept byte for byte and gets only the Referrer-Policy", () => {
  const dir = publishDir(SHARE_A_DECK);
  const r = addSiteHeaders({}, dir);
  assert.equal(read(dir), `${SHARE_A_DECK}${BLOCK_START}\n  Referrer-Policy: strict-origin-when-cross-origin\n${BLOCK_END}\n`);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.result.file, 'completed');
  assert.deepEqual(r.result.kept, ['X-Content-Type-Options', 'the frame restriction']);
  assert.match(served(read(dir))['content-security-policy'], /frame-ancestors 'none'$/);
  assert.equal(parseHeadersFile(read(dir)).length, 1, 'one block for /*');
});

test('an app policy without frame-ancestors gets X-Frame-Options, never a second policy', () => {
  const own = "/*\n  Content-Security-Policy: default-src 'self'\n";
  const dir = publishDir(own);
  addSiteHeaders({}, dir);
  assert.ok(read(dir).startsWith(own));
  assert.deepEqual(served(read(dir)), {
    'content-security-policy': "default-src 'self'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-frame-options': 'SAMEORIGIN',
  });
});

test('an app that already sets nosniff, in any case, does not get it twice', () => {
  const own = '/*\n  x-content-type-options: nosniff\n';
  const dir = publishDir(own);
  addSiteHeaders({}, dir);
  assert.ok(read(dir).startsWith(own));
  assert.equal(read(dir).match(/nosniff/g).length, 1);
  assert.equal(served(read(dir))['x-frame-options'], 'SAMEORIGIN');
});

test('an app that sets everything is left untouched', () => {
  const own = '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n';
  const dir = publishDir(own);
  assert.equal(addSiteHeaders({}, dir).result.file, 'kept');
  assert.equal(read(dir), own);
});

test('a header the app sets on one path only is never set again for every path, and is a warning', () => {
  const own = '/*\n  Referrer-Policy: no-referrer\n/print/*\n  X-Frame-Options: DENY';
  const dir = publishDir(own);
  const r = addSiteHeaders({}, dir);
  // The app's last block is not /*, and its file has no final newline.
  assert.equal(read(dir), `${own}\n${BLOCK_START}\n/*\n  X-Content-Type-Options: nosniff\n${BLOCK_END}\n`);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /sets the frame restriction only on \/print\/\*, so the deploy adds none for the other paths/);
});

test('running it twice gives the same file and the same warnings, whatever the app ships', () => {
  const files = [undefined, '', '\n', '# only a comment', '/assets/*\n  Cache-Control: public', '/print/*\n  X-Frame-Options: DENY', '/*\r\n  X-Frame-Options: DENY\r\n', SHARE_A_DECK];
  for (const own of files) {
    for (const cfg of [{}, { headers: { frameAncestors: ['https://canvas.example.edu'] } }]) {
      const dir = publishDir(own);
      const first = addSiteHeaders(cfg, dir);
      const text = read(dir);
      assert.ok(text.startsWith(own ?? ''), 'the app’s bytes come first');
      const second = addSiteHeaders(cfg, dir);
      assert.equal(read(dir), text);
      assert.deepEqual(second.warnings, first.warnings);
    }
  }
});

test('a changed setting replaces the earlier baseline instead of adding to it', () => {
  const dir = publishDir('/assets/*\n  Cache-Control: public\n');
  addSiteHeaders({}, dir);
  addSiteHeaders({ headers: { frameAncestors: 'any' } }, dir);
  assert.ok(!/x-frame-options/i.test(read(dir)));
  assert.equal(read(dir).split(BLOCK_START).length, 2);
  assert.deepEqual(splitBaseline(read(dir)), { own: '/assets/*\n  Cache-Control: public\n', edited: false });
});

test("only the script's own block is replaced: a list, then the default, then nothing", () => {
  const dir = publishDir();
  addSiteHeaders({ headers: { frameAncestors: ['https://canvas.example.edu:8443', 'https://*.instructure.com'] } }, dir);
  assert.match(read(dir), /frame-ancestors 'self' https:\/\/canvas\.example\.edu:8443/);
  assert.deepEqual(addSiteHeaders({}, dir).warnings, []);
  assert.equal(read(dir), BASELINE);
});

test("an app's own lines between or after copied markers are kept, with a warning and no second block", () => {
  const csp = "  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'\n";
  const edited = [
    // A published file, its frame line replaced by the app's policy.
    BASELINE.replace('  X-Frame-Options: SAMEORIGIN\n', csp),
    // The start marker, the app's blocks, then a whole generated block.
    `${BLOCK_START}\n/*\n${csp}/print/*\n  X-A: 1\n${BASELINE}`,
    // An untouched block, with the app's policy continuing its /* after the end marker.
    `${BASELINE}${csp}`,
    // Windows line endings, and a marker on its own.
    BASELINE.replaceAll('\n', '\r\n'),
    `/*\n${csp}${BLOCK_END}\n`,
    `  ${BASELINE}`,
    // A policy that only starts like the script's.
    BASELINE.replace('  X-Frame-Options: SAMEORIGIN', "  Content-Security-Policy: frame-ancestors 'self' https://a.example.edu; default-src 'self'"),
  ];
  for (const own of edited) {
    for (const cfg of [{}, { headers: { frameAncestors: ['https://canvas.example.edu'] } }]) {
      const dir = publishDir(own);
      const r = addSiteHeaders(cfg, dir);
      assert.equal(read(dir), own);
      assert.equal(r.warnings.length, 1);
      assert.match(r.warnings[0], /marker comments around or before lines the deploy did not write, so the file is left as it is/);
      assert.equal(r.result.file, 'kept');
      assert.match(describeHeaders(r), /_headers kept; nothing to add/);
    }
  }
  assert.match(addSiteHeaders({}, publishDir(`/*\n${csp}${BLOCK_END}\n`)).warnings[0], /It lacks: X-Content-Type-Options, Referrer-Policy\./);
});

test('headers: false writes nothing and touches no file', () => {
  const dir = publishDir();
  const r = addSiteHeaders({ headers: false }, dir);
  assert.deepEqual(r, { off: true, result: null, warnings: [] });
  assert.ok(!existsSync(path.join(dir, '_headers')));
  assert.match(describeHeaders(r), /off \(headers: false/);
  const own = publishDir(SHARE_A_DECK);
  addSiteHeaders({ headers: false }, own);
  assert.equal(read(own), SHARE_A_DECK);
});

test('frameAncestors: named origins become one frame-ancestors policy with the app itself', () => {
  const dir = publishDir();
  const r = addSiteHeaders({ headers: { frameAncestors: ['https://canvas.example.edu', 'https://*.instructure.com'] } }, dir);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(served(read(dir)), {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'content-security-policy': "frame-ancestors 'self' https://canvas.example.edu https://*.instructure.com",
  });
});

test('frameAncestors: any leaves out the frame restriction only', () => {
  const dir = publishDir();
  assert.deepEqual(addSiteHeaders({ headers: { frameAncestors: 'any' } }, dir).warnings, []);
  assert.deepEqual(served(read(dir)), { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' });
});

test("frameAncestors on an app with its own policy keeps SAMEORIGIN, never a second policy, and says what to do", () => {
  const cfg = { headers: { frameAncestors: ['https://canvas.example.edu'] } };
  for (const own of ["/*\n  Content-Security-Policy: default-src 'self'\n", '/embed/*\n  Content-Security-Policy: frame-ancestors *\n']) {
    const dir = publishDir(own);
    const r = addSiteHeaders(cfg, dir);
    assert.ok(read(dir).startsWith(own));
    assert.equal(read(dir).match(/content-security-policy/gi).length, 1);
    assert.equal(served(read(dir))['x-frame-options'], 'SAMEORIGIN');
    assert.equal(r.warnings.length, 1);
    assert.match(r.warnings[0], /SAMEORIGIN stays and the listed sites may not frame the app until that policy has "frame-ancestors 'self' https:\/\/canvas\.example\.edu"/);
  }
  const denied = publishDir('/*\n  X-Frame-Options: DENY\n');
  assert.match(addSiteHeaders(cfg, denied).warnings[0], /restricts framing, so headers\.frameAncestors in target\.yml has no effect/);
  assert.equal(served(read(denied))['x-frame-options'], 'DENY');
});

test('frame-ancestors on one path leaves SAMEORIGIN on the rest of the app', () => {
  const own = '/embed/*\n  Content-Security-Policy: frame-ancestors *\n';
  const dir = publishDir(own);
  assert.deepEqual(addSiteHeaders({}, dir).warnings, []);
  assert.equal(read(dir), own + BASELINE);
  // `any` still opens the other paths, and says that this one follows the app.
  const any = publishDir(own);
  assert.match(addSiteHeaders({ headers: { frameAncestors: 'any' } }, any).warnings[0], /frame-ancestors on \/embed\/\*, which still decides/);
  assert.ok(!('x-frame-options' in served(read(any))));
});

test('a policy without frame-ancestors on one path keeps SAMEORIGIN beside the one under /*', () => {
  const own = "/*\n  Content-Security-Policy: frame-ancestors 'none'\n/print/*\n  Content-Security-Policy: default-src 'self'\n";
  const dir = publishDir(own);
  addSiteHeaders({}, dir);
  assert.equal(read(dir), own + BASELINE);
});

test('a report-only policy enforces nothing, so it changes nothing', () => {
  const own = "/*\n  Content-Security-Policy-Report-Only: frame-ancestors 'none'\n";
  const dir = publishDir(own);
  addSiteHeaders({}, dir);
  assert.equal(served(read(dir))['x-frame-options'], 'SAMEORIGIN');
  const list = publishDir(own);
  assert.deepEqual(addSiteHeaders({ headers: { frameAncestors: ['https://canvas.example.edu'] } }, list).warnings, []);
  assert.equal(served(read(list))['content-security-policy'], "frame-ancestors 'self' https://canvas.example.edu");
});

test('a setting that is not understood keeps the restriction and is a warning', () => {
  const bad = [
    { headers: 'off' },
    { headers: ['nosniff'] },
    { headers: { frameAncestors: 'https://canvas.example.edu' } },
    { headers: { frameAncestors: [] } },
    { headers: { frameAncestors: null } },
    { headers: { frameAncestors: ['http://canvas.example.edu'] } },
    { headers: { frameAncestors: ['https://a.example.edu/path'] } },
    { headers: { frameAncestors: ['https://*'] } },
    { headers: { frameAncestors: ['https://a.example.edu:0'] } },
    { headers: { frameAncestors: ['https://a.example.edu:65536'] } },
    { headers: { frameAncestors: ['https://a.example.edu; script-src *'] } },
    { headers: { frameAncestors: ['https://a.example.edu\n  X-Evil: 1'] } },
    { headers: { nosniff: false } },
  ];
  for (const cfg of bad) {
    const dir = publishDir();
    const r = addSiteHeaders(cfg, dir);
    assert.equal(r.warnings.length, 1, JSON.stringify(cfg));
    assert.equal(read(dir), BASELINE, JSON.stringify(cfg));
  }
  assert.match(headerSettings({ headers: { frameAncestors: ['https://a.example.edu:99999'] } }).warnings[0], /a port, if any, from 1 to 65535/);
  assert.deepEqual(headerSettings({ headers: { frameAncestors: ['https://a.example.edu:65535'] } }).frames, ['https://a.example.edu:65535']);
  for (const cfg of [undefined, {}, { headers: true }, { headers: null }]) {
    assert.deepEqual(headerSettings(cfg), { off: false, frames: 'self', warnings: [] });
  }
});

test('the runner step never throws: no publish dir, or a _headers it cannot read, is a warning', () => {
  const missing = path.join(publishDir(), 'does-not-exist');
  const r = addSiteHeaders({}, missing);
  assert.equal(r.result, null);
  assert.match(r.warnings[0], /^security headers not written \(site-headers: no publish directory .*\); the deploy goes on without them\.$/);
  assert.ok(!existsSync(missing));
  assert.equal(describeHeaders(r), 'Security headers: not written.');

  const folder = publishDir();
  mkdirSync(path.join(folder, '_headers'));
  assert.equal(addSiteHeaders({}, folder).warnings.length, 1);

  const latin1 = publishDir(Buffer.from('/*\n  X-Name: caf\xe9\n', 'latin1'));
  assert.match(addSiteHeaders({}, latin1).warnings[0], /not UTF-8/);
  assert.equal(readFileSync(path.join(latin1, '_headers'), 'latin1'), '/*\n  X-Name: caf\xe9\n');
});

test('_headers is read as Netlify reads it', () => {
  const text = '\ufeff# c\nX-Orphan: 1\n/*\nX-A: 1\n  # X-Commented: 1\n\tx-b : a: b\n  X-Empty:\n  no colon\n  /deep/*  \r\n  X-C: 2\r\n';
  assert.deepEqual(parseHeadersFile(text), [
    { path: '/*', headers: [{ name: 'x-a', value: '1' }, { name: 'x-b', value: 'a: b' }] },
    { path: '/deep/*', headers: [{ name: 'x-c', value: '2' }] },
  ]);
  // A nosniff Netlify would drop (no path) does not count as set.
  assert.equal(baselineFor('X-Content-Type-Options: nosniff\n').add[0][0], 'X-Content-Type-Options');
  assert.ok(hasFrameAncestors("default-src 'self';frame-ancestors 'none'"));
  assert.ok(hasFrameAncestors("default-src 'self'; Frame-Ancestors 'none'"), 'directive names have no case');
  assert.ok(hasFrameAncestors("default-src 'self', frame-ancestors 'none'"), 'a comma starts another policy');
  assert.ok(!hasFrameAncestors("default-src 'self'; report-uri /frame-ancestors"));
  assert.equal(appendBaseline('/*\n  X-A: 1\n', []), '/*\n  X-A: 1\n');
});

test('the CLI writes the baseline and refuses a missing argument', () => {
  const cli = fileURLToPath(new URL('./site-headers.mjs', import.meta.url));
  const dir = publishDir();
  assert.match(execFileSync('node', [cli, dir], { encoding: 'utf8' }), /_headers written; X-Content-Type-Options: nosniff/);
  assert.equal(read(dir), BASELINE);
  assert.throws(() => execFileSync('node', [cli], { stdio: 'pipe' }), /usage/);
  assert.throws(() => writeSiteHeaders(path.join(dir, 'nope')), /no publish directory/);
});

test('the deploy runner calls the never-throwing step after the build and before the upload', () => {
  const runner = readFileSync(path.join(ROOT, 'accessibility-lens/deploy/deploy.mjs'), 'utf8');
  assert.match(runner, /for \(const w of headers\.warnings\) ghWarning\('security-headers', /);
  assert.ok(!runner.includes('writeSiteHeaders('), 'the runner does not call the throwing function directly');
  const order = ['async function deployNetlify(cfg)', 'runBuild(cfg, appDir);', 'addSitemapFiles(cfg, publishDir', 'addSiteHeaders(cfg, publishDir)', "'deploy',\n      '--prod'"].map((s) => runner.indexOf(s));
  assert.ok(order.every((i) => i > 0), 'every step is present');
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.equal(runner.split('addSiteHeaders(').length, 2, 'called once, for Netlify only');
});

test('every target.yml that sets headers is understood', () => {
  const { parse } = createRequire(path.join(ROOT, 'accessibility-lens/deploy/deploy.mjs'))('yaml');
  const listing = execFileSync('git', ['ls-files', '*/deploy/target.yml'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
  assert.ok(listing.length > 50);
  for (const f of listing) assert.deepEqual(headerSettings(parse(readFileSync(path.join(ROOT, f), 'utf8'))).warnings, [], f);
});

/** Runs deploy.mjs on a small app with the Netlify CLI replaced by a recorder: { stdout, uploaded }. */
async function runRunner({ files = {}, yml = '' } = {}) {
  const work = mkdtempSync(path.join(os.tmpdir(), 'site-headers-runner-'));
  const app = path.join(work, 'demo');
  for (const [name, body] of Object.entries({ ...BUILD, ...files })) {
    mkdirSync(path.dirname(path.join(app, 'src', name)), { recursive: true });
    writeFileSync(path.join(app, 'src', name), body);
  }
  // No customDomain: the runner then asks no DNS server and attaches no domain. The page check goes to this server.
  const server = createServer((_req, res) => res.end(PAGE));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    writeFileSync(
      path.join(app, 'target.yml'),
      `provider: netlify\nprojectName: demo\ndirectory: demo\nbuild: cp -r src dist\npublish: dist\n${yml}netlify:\n  functionsDir: ''\n  siteId: demo-site\n`,
    );
    // `npx --yes netlify-cli@latest deploy --prod ... --dir <dir>`: copy <dir> as it is at the upload, call nothing.
    const bin = path.join(work, 'bin');
    const uploaded = path.join(work, 'uploaded');
    mkdirSync(bin);
    writeFileSync(
      path.join(bin, 'npx'),
      `#!${process.execPath}
const { cpSync } = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('deploy')) {
  cpSync(args[args.indexOf('--dir') + 1], ${JSON.stringify(uploaded)}, { recursive: true });
  console.log(JSON.stringify({ url: 'http://127.0.0.1:${server.address().port}' }));
}
`,
      { mode: 0o755 },
    );
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [path.join(ROOT, 'accessibility-lens/deploy/deploy.mjs'), '--config', path.join(app, 'target.yml')],
      { cwd: work, env: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, TMPDIR: work, NETLIFY_AUTH_TOKEN: 'not-a-token' } },
    );
    assert.match(stdout, /demo page OK: http:\/\/127\.0\.0\.1/);
    return { stdout, uploaded };
  } finally {
    server.close();
  }
}

test('the whole runner: the uploaded folder holds the _headers', async () => {
  const { stdout, uploaded } = await runRunner();
  assert.equal(read(uploaded), BASELINE);
  assert.ok(existsSync(path.join(uploaded, '_redirects')));
  assert.match(stdout, /Security headers: _headers written; X-Content-Type-Options: nosniff; Referrer-Policy: .*; X-Frame-Options: SAMEORIGIN\./);
  assert.ok(!stdout.includes('::warning title=security-headers::'));
});

test('the whole runner: headers in target.yml reaches the step', async () => {
  const off = await runRunner({ yml: 'headers: false\n' });
  assert.ok(!existsSync(path.join(off.uploaded, '_headers')));
  const list = await runRunner({ yml: 'headers:\n  frameAncestors:\n    - https://canvas.example.edu\n' });
  assert.equal(served(read(list.uploaded))['content-security-policy'], "frame-ancestors 'self' https://canvas.example.edu");
});

test('the whole runner: a failed step is a warning under its own title, and the deploy goes on', async () => {
  const { stdout } = await runRunner({ files: { '_headers/x': 'a folder, not a file' } });
  assert.match(stdout, /^::warning title=security-headers::demo: security headers not written \(/m);
});
