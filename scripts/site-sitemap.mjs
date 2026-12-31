#!/usr/bin/env node
/**
 * robots.txt and sitemap.xml for every deployed Netlify app.
 *
 * Before December 2026 no app served either file: /robots.txt and
 * /sitemap.xml fell through to the SPA fallback and came back as the app's
 * index.html, so search engines found no sitemap. Like the footer
 * (site-footer.mjs) and analytics (site-analytics.mjs), the files are added
 * to the built publish dir at deploy time, so no app carries its own copy:
 *   - robots.txt, when the app ships none: allow everything and name
 *     https://<served domain>/sitemap.xml. An app's own robots.txt is kept;
 *     if it names no Sitemap, the deploy logs a notice and changes nothing.
 *   - sitemap.xml, when the app ships none: https://<served domain>/ plus
 *     every other top-level .html page, except 404.html and pages marked
 *     noindex. An app's own sitemap.xml is kept.
 * The served domain is target.yml's netlify.customDomain mapped through
 * appDomainFor() (scripts/domains.mjs), so <app>.pisan.me becomes
 * <app>.hintwise.org. An app with no customDomain has no public address and
 * gets nothing. `sitemap: false` in target.yml opts an app out.
 *
 * Netlify serves a file that exists before a non-forced rewrite, so the
 * runner's own `/* /index.html 200` fallback (it rewrites `_redirects`) does
 * not shadow these files.
 *
 * addSitemapFiles() is what the runner calls: it never throws, so a failure
 * here is a warning and the deploy goes on.
 *
 * Editing this file deploys nothing by itself.
 *
 * Usage: node scripts/site-sitemap.mjs <publishDir> <domain>
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appDomainFor } from './domains.mjs';

/** Pages never listed: the not-found page is not content. */
export const SKIPPED_PAGES = Object.freeze(['404.html']);

const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/;

/**
 * The served host for a target.yml customDomain ("bombe-bench.pisan.me" ->
 * "bombe-bench.hintwise.org"), or '' when there is none or it is not a host name.
 */
export function servedDomain(customDomain) {
  const host = appDomainFor(customDomain);
  return HOST.test(host) ? host : '';
}

/**
 * The host to write the files for, from a parsed target.yml: '' when the app
 * opts out (`sitemap: false`) or has no netlify.customDomain (no public address).
 */
export function sitemapHost(cfg) {
  if (!cfg || cfg.sitemap === false) return '';
  return servedDomain(cfg.netlify?.customDomain);
}

/** The robots.txt written when an app ships none. */
export function robotsTxt(domain) {
  return `User-agent: *\nAllow: /\n\nSitemap: https://${domain}/sitemap.xml\n`;
}

/** True when a robots.txt names a sitemap. */
export function hasSitemapLine(robots) {
  return /^\s*sitemap\s*:/im.test(robots);
}

const escapeXml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

/** A sitemaps.org urlset for the given absolute URLs, each with a lastmod date (YYYY-MM-DD). */
export function sitemapXml(urls, lastmod) {
  const entries = urls
    .map((u) => `  <url>\n    <loc>${escapeXml(u)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>\n`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}</urlset>\n`;
}

/** The attributes of one start tag, names lowercased; values quoted or not. */
export function tagAttributes(tag) {
  const attrs = {};
  const body = String(tag).replace(/^<\s*[a-z]+/i, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(/([^\s"'=<>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

/**
 * True when the page carries a robots (or googlebot) meta tag whose content
 * has the token noindex or none (comma-separated, any case, quoted or not).
 * Comments are ignored, and tokens such as max-image-preview:none do not count.
 */
export function isNoindex(html) {
  const text = String(html).replace(/<!--[\s\S]*?-->/g, '');
  for (const [tag] of text.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const a = tagAttributes(tag);
    if (!['robots', 'googlebot'].includes(String(a.name ?? '').trim().toLowerCase())) continue;
    const tokens = String(a.content ?? '').split(',').map((t) => t.trim().toLowerCase());
    if (tokens.includes('noindex') || tokens.includes('none')) return true;
  }
  return false;
}

/** A full HTML page (not a fragment or a snippet a build emits). */
const isFullPage = (html) => /<(head|html)[\s>]/i.test(html);

/**
 * The URLs to list for a publish dir: the root when index.html is indexable,
 * then every other top-level .html full page that is not skipped or noindex,
 * sorted by name.
 */
export function sitemapUrls(publishDir, domain) {
  const base = `https://${domain}/`;
  const urls = [];
  const index = path.join(publishDir, 'index.html');
  if (!existsSync(index) || !isNoindex(readFileSync(index, 'utf8'))) urls.push(base);
  const names = readdirSync(publishDir)
    .filter((n) => n.endsWith('.html') && n !== 'index.html' && !SKIPPED_PAGES.includes(n.toLowerCase()))
    .sort();
  for (const name of names) {
    const file = path.join(publishDir, name);
    if (!statSync(file).isFile()) continue;
    const html = readFileSync(file, 'utf8');
    if (!isFullPage(html) || isNoindex(html)) continue;
    urls.push(`${base}${name.split('/').map(encodeURIComponent).join('/')}`);
  }
  return urls;
}

/**
 * Write robots.txt and sitemap.xml into publishDir where the app ships none.
 * Returns what happened, for the deploy log:
 *   { robots: 'written' | 'kept' | 'kept-without-sitemap', sitemap: 'written' | 'kept', urls }
 * `urls` lists the sitemap's entries when it was written, else [].
 */
export function writeSitemapFiles(publishDir, domain, { today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!HOST.test(String(domain))) throw new Error(`site-sitemap: "${domain}" is not a host name`);
  if (!existsSync(path.join(publishDir, 'index.html'))) throw new Error(`site-sitemap: no index.html in ${publishDir}`);
  const result = { robots: 'written', sitemap: 'written', urls: [] };

  const robotsFile = path.join(publishDir, 'robots.txt');
  if (existsSync(robotsFile)) {
    result.robots = hasSitemapLine(readFileSync(robotsFile, 'utf8')) ? 'kept' : 'kept-without-sitemap';
  } else {
    writeFileSync(robotsFile, robotsTxt(domain));
  }

  const sitemapFile = path.join(publishDir, 'sitemap.xml');
  if (existsSync(sitemapFile)) {
    result.sitemap = 'kept';
  } else {
    result.urls = sitemapUrls(publishDir, domain);
    writeFileSync(sitemapFile, sitemapXml(result.urls, today));
  }
  return result;
}

/**
 * The runner's step: write the files for the app's served host, never
 * throwing. Returns { host, result, warnings }: host is '' when the app opts
 * out or has no customDomain; a failure leaves result null and is a warning.
 */
export function addSitemapFiles(cfg, publishDir, options) {
  const host = sitemapHost(cfg);
  const out = { host, result: null, warnings: [] };
  if (!host) return out;
  try {
    out.result = writeSitemapFiles(publishDir, host, options);
  } catch (e) {
    out.warnings.push(`robots.txt and sitemap.xml not written (${String(e?.message || e).slice(0, 200)}); the deploy goes on without them.`);
    return out;
  }
  if (out.result.robots === 'kept-without-sitemap') {
    out.warnings.push(`its own robots.txt names no Sitemap; add "Sitemap: https://${host}/sitemap.xml" to it.`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, domain] = process.argv.slice(2);
  const host = servedDomain(domain);
  if (!dir || !host) {
    console.error('usage: node scripts/site-sitemap.mjs <publishDir> <domain>');
    process.exit(2);
  }
  const r = writeSitemapFiles(path.resolve(dir), host);
  console.log(`[site-sitemap] ${host}: robots.txt ${r.robots}; sitemap.xml ${r.sitemap}${r.urls.length ? ` (${r.urls.join(', ')})` : ''}`);
}
