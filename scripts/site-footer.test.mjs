// Run with: node --test scripts/site-footer.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { footerHtml, injectFooter, injectFooterIntoDir, MARKER, PROJECTS_URL, PROJECTS_LABEL, CONTACT_EMAIL, ACADEMIC_URL, ACADEMIC_LABEL, LOGO_SVG, FOOTER_STYLE_CSP } from './site-footer.mjs';
import { createHash } from 'node:crypto';

const page = '<!doctype html><html><head></head><body><div id="root"></div><script src="a.js"></script></body></html>';

test('footer links the projects page and email, naming the app in the subject', () => {
  const html = footerHtml('pluck-lab');
  assert.ok(html.includes(`href="${PROJECTS_URL}"`));
  assert.ok(html.includes(`href="mailto:${CONTACT_EMAIL}?subject=Project%20idea%20(via%20pluck-lab)"`));
  assert.ok(html.includes('<template shadowrootmode="open">'));
  assert.ok(html.includes('aria-label="About the builder"'));
  assert.ok(html.includes('<p>Yusuf Pisan, Chief Education Officer, HintWise</p>'));
  assert.ok(html.includes('HintWise builds tools like this for small businesses, startups and educators.<br>'));
  assert.ok(html.includes('Want something like this for your own work?'));
});

test('"More apps" links hintwise.org (owner, 7 Dec 2026; studio.hintwise.org now answers 301 there)', () => {
  assert.equal(PROJECTS_URL, 'https://hintwise.org/');
  assert.equal(PROJECTS_LABEL, 'hintwise.org');
  const html = footerHtml('app');
  assert.ok(html.includes('More apps: <a href="https://hintwise.org/">hintwise.org</a></p>'));
  assert.ok(!html.includes('studio.hintwise.org'));
});

test('footerHtml takes another "More apps" link and changes nothing else', () => {
  const other = footerHtml('app', { projectsUrl: 'https://studio.hintwise.org/', projectsLabel: 'studio.hintwise.org' });
  assert.equal(
    other,
    footerHtml('app').replace('<a href="https://hintwise.org/">hintwise.org</a>', '<a href="https://studio.hintwise.org/">studio.hintwise.org</a>'),
  );
  assert.equal(footerHtml('app', {}), footerHtml('app'));
});

test('footer shows the HintWise icon above the text, decorative and self-coloured', () => {
  const html = footerHtml('app');
  assert.ok(html.includes(`<aside aria-label="About the builder">${LOGO_SVG}<p>`));
  assert.ok(LOGO_SVG.includes('aria-hidden="true"'));
  assert.ok(LOGO_SVG.includes('fill="#312E81"') && LOGO_SVG.includes('fill="#FF7A45"'));
  assert.ok(!LOGO_SVG.includes('currentColor'));
  assert.ok(LOGO_SVG.length < 900);
});

test('contact address is builder@hintwise.org', () => {
  assert.equal(CONTACT_EMAIL, 'builder@hintwise.org');
  assert.ok(footerHtml('app').includes('>builder@hintwise.org</a>.</span>'));
  assert.ok(!footerHtml('app').includes('pisan.me'));
});

test('footer keeps the owner\'s six lines and the smiley on its line', () => {
  const html = footerHtml('app');
  const body = html.slice(html.indexOf('<p>') + 3, html.indexOf('</p>'));
  const lines = body.split('<br>');
  assert.equal(lines.length, 6);
  assert.equal(lines[0], 'HintWise builds tools like this for small businesses, startups and educators.');
  assert.equal(lines[1], 'Built with Claude, guided by experts.');
  assert.ok(lines[2].startsWith('Want something like this'));
  assert.ok(lines[2].includes('<span class="nb">Email <a '));
  assert.ok(lines[2].includes(`>${CONTACT_EMAIL}</a>.</span>`));
  assert.ok(html.includes('.nb { white-space: nowrap; }'));
  assert.equal(lines[3], 'Paid projects welcome, <span class="nb">interesting ones may be done for free&nbsp;:-)</span>');
  assert.equal(lines[4], `Academic page: <a href="${ACADEMIC_URL}">${ACADEMIC_LABEL}</a>`);
  assert.equal(lines[5], `More apps: <a href="${PROJECTS_URL}">${PROJECTS_LABEL}</a>`);
  assert.equal((html.match(/<p>/g) || []).length, 2);
  assert.ok(html.includes('</p><p>Yusuf Pisan, Chief Education Officer, HintWise</p></aside>'));
});

test('academic page is the owner\'s GitHub page', () => {
  assert.equal(ACADEMIC_URL, 'https://pisanorg.github.io/yusuf/');
  assert.equal(CONTACT_EMAIL, 'builder@hintwise.org');
});

test('footer markup is ASCII, so it survives a page without a UTF-8 charset', () => {
  assert.match(footerHtml('app'), /^[\x20-\x7e]*$/);
});

test('app names cannot break out of the href', () => {
  const html = footerHtml('"><script>x</script>');
  assert.ok(!html.includes('<script>x'));
});

test('inserts before </body>, after the app and its scripts', () => {
  const out = injectFooter(page, 'app');
  assert.ok(out.indexOf('<site-footer') > out.indexOf('a.js'));
  assert.ok(out.indexOf('<site-footer') < out.indexOf('</body>'));
  assert.ok(out.endsWith('</body></html>'));
});

test('uses the last </body> and matches it case-insensitively', () => {
  const html = '<BODY><pre>&lt;/body&gt; </body> in text</pre></BODY>';
  const out = injectFooter(html, 'app');
  assert.ok(out.indexOf('<site-footer') > out.indexOf('in text'));
  assert.ok(out.endsWith('</BODY>'));
});

test('appends when there is no </body>', () => {
  const out = injectFooter('<p>hi</p>', 'app');
  assert.ok(out.startsWith('<p>hi</p>'));
  assert.ok(out.includes(MARKER));
});

test('is idempotent', () => {
  const once = injectFooter(page, 'app');
  assert.equal(injectFooter(once, 'app'), once);
  assert.equal(once.split(MARKER).length, 2);
});

test('injectFooterIntoDir edits index.html once and reports it', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-footer-'));
  try {
    writeFileSync(path.join(dir, 'index.html'), page);
    assert.equal(injectFooterIntoDir(dir, 'app'), true);
    assert.equal(injectFooterIntoDir(dir, 'app'), false);
    assert.equal(readFileSync(path.join(dir, 'index.html'), 'utf8').split(MARKER).length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('injectFooterIntoDir fails loudly without index.html', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-footer-'));
  try {
    assert.throws(() => injectFooterIntoDir(dir, 'app'), /no index.html/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI adds the footer and rejects missing arguments', () => {
  const cli = fileURLToPath(new URL('./site-footer.mjs', import.meta.url));
  const dir = mkdtempSync(path.join(tmpdir(), 'site-footer-'));
  try {
    writeFileSync(path.join(dir, 'index.html'), page);
    execFileSync(process.execPath, [cli, dir, 'mult-streak']);
    assert.ok(readFileSync(path.join(dir, 'index.html'), 'utf8').includes('(via%20mult-streak)'));
    assert.throws(() => execFileSync(process.execPath, [cli], { stdio: 'pipe' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('FOOTER_STYLE_CSP is the hash of the footer\'s <style> contents, for strict CSPs', () => {
  const css = footerHtml('app').match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.equal(FOOTER_STYLE_CSP, `'sha256-${createHash('sha256').update(css).digest('base64')}'`);
  assert.equal(FOOTER_STYLE_CSP, "'sha256-4VDViIffTKl8oDDJg58VHCVBOHSQm7GPM7eZ1fAKuzc='");
});
