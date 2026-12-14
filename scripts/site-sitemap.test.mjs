// Run with: node --test scripts/site-sitemap.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addSitemapFiles,
  hasSitemapLine,
  isNoindex,
  robotsTxt,
  servedDomain,
  sitemapHost,
  sitemapUrls,
  sitemapXml,
  tagAttributes,
  writeSitemapFiles,
} from './site-sitemap.mjs';
import { APP_DOMAIN } from './domains.mjs';

const PAGE = '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>';
const NOINDEX = '<!doctype html><html><head><meta name="robots" content="noindex" /></head><body>x</body></html>';
const TODAY = '2026-12-14';

function publishDir(files = { 'index.html': PAGE }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'site-sitemap-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

test('the served domain comes from APP_DOMAIN, not the pisan.me name in target.yml', () => {
  assert.equal(APP_DOMAIN, 'hintwise.org');
  assert.equal(servedDomain('bombe-bench.pisan.me'), 'bombe-bench.hintwise.org');
  assert.equal(servedDomain('daily-project-ideas.pisan.me'), 'studio.hintwise.org');
  assert.equal(servedDomain('pastemd.example.com'), 'pastemd.example.com');
  assert.equal(servedDomain(''), '');
  assert.equal(servedDomain(undefined), '');
  assert.equal(servedDomain('not a host'), '');
});

test('sitemap: false opts out, no customDomain gets nothing, default on', () => {
  assert.equal(sitemapHost({ netlify: { customDomain: 'net-units.pisan.me' } }), 'net-units.hintwise.org');
  assert.equal(sitemapHost({ sitemap: true, netlify: { customDomain: 'net-units.pisan.me' } }), 'net-units.hintwise.org');
  assert.equal(sitemapHost({ sitemap: false, netlify: { customDomain: 'net-units.pisan.me' } }), '');
  assert.equal(sitemapHost({ netlify: { customDomain: '' } }), '');
  assert.equal(sitemapHost({ netlify: {} }), '');
  assert.equal(sitemapHost({}), '');
  assert.equal(sitemapHost(undefined), '');
});

test('robots.txt allows everything and names the sitemap on the served domain', () => {
  assert.equal(robotsTxt('net-units.hintwise.org'), 'User-agent: *\nAllow: /\n\nSitemap: https://net-units.hintwise.org/sitemap.xml\n');
  assert.ok(hasSitemapLine('User-agent: *\nsitemap: https://x.org/sitemap.xml\n'));
  assert.ok(!hasSitemapLine('User-agent: *\nDisallow: /admin\n# Sitemap: commented\n'));
});

test('the sitemap is a sitemaps.org urlset with escaped locs and a lastmod', () => {
  const xml = sitemapXml(['https://a.hintwise.org/', 'https://a.hintwise.org/a&b.html'], TODAY);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'));
  assert.ok(xml.includes('<loc>https://a.hintwise.org/</loc>\n    <lastmod>2026-12-14</lastmod>'));
  assert.ok(xml.includes('<loc>https://a.hintwise.org/a&amp;b.html</loc>'));
  assert.ok(xml.endsWith('</urlset>\n'));
  assert.ok(!sitemapXml(['https://a.hintwise.org/']).includes('lastmod'));
});

test('noindex is found in robots and googlebot meta tags, quoted or not, in either attribute order', () => {
  assert.ok(isNoindex(NOINDEX));
  assert.ok(isNoindex('<meta content="noindex, nofollow" name="robots">'));
  assert.ok(isNoindex("<META NAME='googlebot' CONTENT='NOINDEX'>"));
  assert.ok(isNoindex('<meta name="robots" content="none">'));
  assert.ok(isNoindex('<meta name=robots content=noindex>'));
  assert.ok(isNoindex('<meta name=robots content=noindex/>'));
  assert.ok(isNoindex('<meta name="robots" content="nofollow,NoIndex">'));
  assert.ok(isNoindex('<meta data-x="a>b" name="robots" content="noindex">'));
  assert.ok(!isNoindex('<meta name="robots" content="index, follow">'));
  assert.ok(!isNoindex('<meta name="robots" content="max-image-preview:none">'));
  assert.ok(!isNoindex('<meta name="robots" content="noindexing">'));
  assert.ok(!isNoindex('<meta name="description" content="noindex">'));
  assert.ok(!isNoindex('<meta name="robotsx" content="noindex">'));
  assert.ok(!isNoindex('<!-- <meta name="robots" content="noindex"> -->'));
  assert.ok(!isNoindex('<meta name="robots">'));
  assert.ok(!isNoindex(PAGE));
});

test('tag attributes are read quoted, single-quoted, unquoted and bare, first one wins', () => {
  assert.deepEqual(tagAttributes(`<meta name=robots content='a, b' data-x="1" async name="other">`), {
    name: 'robots',
    content: 'a, b',
    'data-x': '1',
    async: '',
  });
  assert.deepEqual(tagAttributes('<meta/>'), {});
});

test('both files are written when missing: root plus top-level pages, 404 and noindex pages skipped', () => {
  const dir = publishDir({
    'index.html': PAGE,
    'privacy.html': PAGE,
    'terms.html': PAGE,
    'about us.html': PAGE,
    'a#b?c.html': PAGE,
    '404.html': PAGE,
    'practice.html': NOINDEX,
    'snippet.html': '<link rel="icon" href="/favicon.svg">',
    'nested/page.html': PAGE,
    'folder.html/x.txt': 'a directory named like a page',
  });
  const r = writeSitemapFiles(dir, 'popup-check.hintwise.org', { today: TODAY });
  assert.equal(r.robots, 'written');
  assert.equal(r.sitemap, 'written');
  assert.deepEqual(r.urls, [
    'https://popup-check.hintwise.org/',
    'https://popup-check.hintwise.org/a%23b%3Fc.html',
    'https://popup-check.hintwise.org/about%20us.html',
    'https://popup-check.hintwise.org/privacy.html',
    'https://popup-check.hintwise.org/terms.html',
  ]);
  assert.equal(readFileSync(path.join(dir, 'robots.txt'), 'utf8'), robotsTxt('popup-check.hintwise.org'));
  const xml = readFileSync(path.join(dir, 'sitemap.xml'), 'utf8');
  assert.equal(xml, sitemapXml(r.urls, TODAY));
  for (const skipped of ['404.html', 'practice.html', 'snippet.html', 'page.html', 'folder.html']) assert.ok(!xml.includes(skipped), skipped);
});

test('a noindex index.html leaves the root out', () => {
  const dir = publishDir({ 'index.html': NOINDEX, 'about.html': PAGE });
  assert.deepEqual(sitemapUrls(dir, 'a.hintwise.org'), ['https://a.hintwise.org/about.html']);
});

test("an app's own robots.txt and sitemap.xml are left as they are", () => {
  const robots = 'User-agent: *\nDisallow: /admin\n\nSitemap: https://own.hintwise.org/sitemap.xml\n';
  const sitemap = '<?xml version="1.0"?><urlset/>';
  const dir = publishDir({ 'index.html': PAGE, 'robots.txt': robots, 'sitemap.xml': sitemap });
  const r = writeSitemapFiles(dir, 'own.hintwise.org', { today: TODAY });
  assert.deepEqual(r, { robots: 'kept', sitemap: 'kept', urls: [] });
  assert.equal(readFileSync(path.join(dir, 'robots.txt'), 'utf8'), robots);
  assert.equal(readFileSync(path.join(dir, 'sitemap.xml'), 'utf8'), sitemap);
});

test('an own robots.txt with no Sitemap line is kept unchanged and reported', () => {
  const robots = 'User-agent: *\nDisallow:\n';
  const dir = publishDir({ 'index.html': PAGE, 'robots.txt': robots });
  const r = writeSitemapFiles(dir, 'own.hintwise.org', { today: TODAY });
  assert.equal(r.robots, 'kept-without-sitemap');
  assert.equal(r.sitemap, 'written');
  assert.equal(readFileSync(path.join(dir, 'robots.txt'), 'utf8'), robots);
});

test('a second run changes nothing', () => {
  const dir = publishDir({ 'index.html': PAGE, 'privacy.html': PAGE });
  writeSitemapFiles(dir, 'a.hintwise.org', { today: TODAY });
  const before = readFileSync(path.join(dir, 'sitemap.xml'), 'utf8');
  assert.deepEqual(writeSitemapFiles(dir, 'a.hintwise.org', { today: '2027-01-01' }), { robots: 'kept', sitemap: 'kept', urls: [] });
  assert.equal(readFileSync(path.join(dir, 'sitemap.xml'), 'utf8'), before);
});

test('a bad domain or a publish dir without index.html writes nothing', () => {
  const dir = publishDir({ 'index.html': PAGE });
  assert.throws(() => writeSitemapFiles(dir, 'https://a.hintwise.org/'), /not a host name/);
  assert.throws(() => writeSitemapFiles(dir, ''), /not a host name/);
  assert.ok(!existsSync(path.join(dir, 'robots.txt')));
  const empty = publishDir({});
  assert.throws(() => writeSitemapFiles(empty, 'a.hintwise.org'), /no index.html/);
  assert.ok(!existsSync(path.join(empty, 'sitemap.xml')));
  const r = writeSitemapFiles(dir, 'a.hintwise.org');
  assert.match(readFileSync(path.join(dir, 'sitemap.xml'), 'utf8'), /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.equal(r.sitemap, 'written');
});

test('the runner step writes the files and reports a robots.txt with no Sitemap line', () => {
  const cfg = { netlify: { customDomain: 'own.pisan.me' } };
  const dir = publishDir({ 'index.html': PAGE, 'robots.txt': 'User-agent: *\n' });
  const r = addSitemapFiles(cfg, dir, { today: TODAY });
  assert.equal(r.host, 'own.hintwise.org');
  assert.deepEqual(r.result, { robots: 'kept-without-sitemap', sitemap: 'written', urls: ['https://own.hintwise.org/'] });
  assert.deepEqual(r.warnings, ['its own robots.txt names no Sitemap; add "Sitemap: https://own.hintwise.org/sitemap.xml" to it.']);
  const clean = addSitemapFiles(cfg, publishDir({ 'index.html': PAGE }), { today: TODAY });
  assert.equal(clean.result.robots, 'written');
  assert.deepEqual(clean.warnings, []);
});

test('the runner step never throws: a failure is a warning and nothing else happens', () => {
  const empty = publishDir({});
  let r;
  assert.doesNotThrow(() => {
    r = addSitemapFiles({ netlify: { customDomain: 'a.pisan.me' } }, empty);
  });
  assert.equal(r.host, 'a.hintwise.org');
  assert.equal(r.result, null);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /^robots\.txt and sitemap\.xml not written \(site-sitemap: no index\.html in .*\); the deploy goes on without them\.$/);
  assert.ok(!existsSync(path.join(empty, 'robots.txt')));
  const missing = path.join(empty, 'does-not-exist');
  assert.equal(addSitemapFiles({ netlify: { customDomain: 'a.pisan.me' } }, missing).warnings.length, 1);
});

test('the runner step does nothing when the app opts out or has no customDomain', () => {
  const dir = publishDir({ 'index.html': PAGE });
  assert.deepEqual(addSitemapFiles({ sitemap: false, netlify: { customDomain: 'a.pisan.me' } }, dir), { host: '', result: null, warnings: [] });
  assert.deepEqual(addSitemapFiles({ netlify: {} }, dir), { host: '', result: null, warnings: [] });
  assert.ok(!existsSync(path.join(dir, 'robots.txt')));
  assert.ok(!existsSync(path.join(dir, 'sitemap.xml')));
});

test('the CLI writes the files for the served domain and refuses missing arguments', () => {
  const cli = fileURLToPath(new URL('./site-sitemap.mjs', import.meta.url));
  const dir = publishDir({ 'index.html': PAGE });
  const out = execFileSync('node', [cli, dir, 'pluck-lab.pisan.me'], { encoding: 'utf8' });
  assert.match(out, /pluck-lab\.hintwise\.org: robots.txt written; sitemap.xml written \(https:\/\/pluck-lab\.hintwise\.org\/\)/);
  assert.match(readFileSync(path.join(dir, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/pluck-lab\.hintwise\.org\/sitemap\.xml/);
  assert.throws(() => execFileSync('node', [cli, dir], { stdio: 'pipe' }), /usage/);
});

test('the deploy runner calls the never-throwing step and reports its warnings', () => {
  const runner = readFileSync(new URL('../accessibility-lens/deploy/deploy.mjs', import.meta.url), 'utf8');
  assert.match(runner, /const \{ result: r, warnings \} = addSitemapFiles\(cfg, publishDir\);\n\s+if \(r\) log\(/);
  assert.match(runner, /for \(const w of warnings\) ghNotice\(`warning: \$\{cfg\.projectName\}: \$\{w\}`\);/);
  assert.ok(!runner.includes('writeSitemapFiles('), 'the runner does not call the throwing function directly');
  // After the build and the footer, before the upload.
  const order = ['runBuild(cfg, appDir);', 'injectFooterIntoDir(publishDir', 'addSitemapFiles(cfg, publishDir', "'deploy',\n      '--prod'"].map((s) => runner.indexOf(s));
  assert.ok(order.every((i) => i > 0), 'every step is present');
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  // The runner's SPA fallback stays non-forced, so the files are served.
  assert.match(runner, /'\/\*      \/index\.html                     200\\n'/);
});

test('every Netlify target.yml with sitemap: false is a boolean opt-out', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const listing = execFileSync('git', ['ls-files', '*/deploy/target.yml'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
  for (const f of listing) {
    const text = readFileSync(path.join(root, f), 'utf8');
    const line = text.match(/^sitemap:\s*(.*)$/m);
    if (line) assert.match(line[1], /^(true|false)\b/, `${f}: sitemap must be true or false`);
  }
});
