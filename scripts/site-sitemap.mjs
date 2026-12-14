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
 * runner's `/* /index.html 200` fallback does not shadow these files; a
 * forced catch-all (`200!`, `force = true`) would, and shadowingRules()
 * finds one.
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

/** True when the page carries a robots (or googlebot) meta tag with noindex. */
export function isNoindex(html) {
  for (const [tag] of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    if (/\bname\s*=\s*["']?(robots|googlebot)["'\s/>]/i.test(tag) && /\bcontent\s*=\s*["'][^"']*\b(noindex|none)\b/i.test(tag)) {
      return true;
    }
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
    urls.push(`${base}${encodeURI(name)}`);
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
 * Forced rules (the catch-all /*, or /robots.txt or /sitemap.xml themselves)
 * that would answer those paths with something else even though the file exists. Reads a _redirects file
 * (`from to status!`) or netlify.toml ([[redirects]] with force = true).
 * Host-scoped rules (from = https://other.host/...) are ignored: they do not
 * apply on the served domain. Returns the offending `from` patterns.
 */
export function shadowingRules(text, kind = '_redirects') {
  const catchAll = (from) => ['/*', '/robots.txt', '/sitemap.xml'].includes(from);
  const out = [];
  if (kind === 'netlify.toml') {
    for (const block of String(text).split(/^\s*\[\[redirects\]\]\s*$/m).slice(1)) {
      const body = block.split(/^\s*\[/m)[0];
      const from = body.match(/^\s*from\s*=\s*["']([^"']*)["']/m)?.[1];
      if (from && catchAll(from) && /^\s*force\s*=\s*true\b/m.test(body)) out.push(from);
    }
    return out;
  }
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [from, , status = ''] = line.split(/\s+/);
    if (catchAll(from) && status.endsWith('!')) out.push(from);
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
