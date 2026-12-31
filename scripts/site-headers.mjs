#!/usr/bin/env node
/**
 * Baseline security response headers for every deployed Netlify app.
 *
 * On 31 December 2026, 80 of 97 live hosts sent no nosniff, no frame
 * restriction, no Content-Security-Policy and no Referrer-Policy. Like the
 * footer (site-footer.mjs) and the sitemap (site-sitemap.mjs), the baseline is
 * added to the built publish dir at deploy time, as Netlify's `_headers` file:
 *   /*
 *     X-Content-Type-Options: nosniff
 *     Referrer-Policy: strict-origin-when-cross-origin
 *     X-Frame-Options: SAMEORIGIN
 *
 * An app's own `_headers` always wins. Its lines are kept byte for byte and the
 * baseline is appended after them, without any header the app sets itself, on
 * any path: Netlify joins a header repeated in one block with a comma, and what
 * it does when two matching blocks disagree is not documented, so the runner
 * never writes a header twice. A header the app sets only on some paths is left
 * out too, with a warning.
 *
 * The frame restriction is X-Frame-Options, so an app with its own
 * Content-Security-Policy never gets a second one. It is left out when the app
 * decides framing itself (X-Frame-Options, or a policy with frame-ancestors).
 *
 * target.yml, top level:
 *   headers: false                     no baseline at all
 *   headers:
 *     frameAncestors: any              any site may frame the app
 *   headers:
 *     frameAncestors:                  these sites may (and the app itself)
 *       - https://canvas.example.edu
 * A list becomes `Content-Security-Policy: frame-ancestors 'self' <origins>`,
 * since X-Frame-Options cannot name an origin.
 *
 * Not in the baseline: a full Content-Security-Policy (each app needs its own
 * list of sources) and Permissions-Policy (several apps use the microphone,
 * camera or clipboard). An app adds them in its own `_headers`.
 *
 * Netlify applies `_headers` to the files it serves, not to function responses.
 *
 * addSiteHeaders() is what the runner calls: it never throws, so a failure here
 * is a warning and the deploy goes on.
 *
 * Editing this file deploys nothing by itself.
 *
 * Usage: node scripts/site-headers.mjs <publishDir>
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const NOSNIFF = Object.freeze(['X-Content-Type-Options', 'nosniff']);
export const REFERRER = Object.freeze(['Referrer-Policy', 'strict-origin-when-cross-origin']);
export const SAME_ORIGIN_FRAMES = Object.freeze(['X-Frame-Options', 'SAMEORIGIN']);

const CSP = 'content-security-policy';
const EVERY_PATH = '/*';

/** Around what this script appends, so a second run replaces it instead of adding to it. */
export const BLOCK_START = '# HintWise baseline headers, added at deploy time (scripts/site-headers.mjs).';
export const BLOCK_END = '# End of the HintWise baseline headers.';

/** https, a host name (or *.host) and an optional port: nothing that could end the directive or the line. */
const ORIGIN = /^https:\/\/(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d{1,5})?$/i;

/**
 * What target.yml's `headers` asks for:
 *   { off, frames: 'self' | 'any' | [origins], warnings }
 * Anything not understood keeps the default restriction and is a warning.
 */
export function headerSettings(cfg) {
  const h = cfg?.headers;
  const out = { off: h === false, frames: 'self', warnings: [] };
  if (h === undefined || h === null || h === true || h === false) return out;
  if (typeof h !== 'object' || Array.isArray(h)) {
    out.warnings.push(`headers: ${JSON.stringify(h)} in target.yml is not understood (use false, or frameAncestors); the default headers are used.`);
    return out;
  }
  const unknown = Object.keys(h).filter((k) => k !== 'frameAncestors');
  if (unknown.length) out.warnings.push(`headers.${unknown.join(', headers.')} in target.yml is not known and is ignored.`);
  const f = h.frameAncestors;
  if (f === undefined) return out;
  if (f === 'any') out.frames = 'any';
  else if (Array.isArray(f) && f.length && f.every((o) => typeof o === 'string' && ORIGIN.test(o))) out.frames = [...new Set(f)];
  else {
    out.warnings.push(
      `headers.frameAncestors: ${JSON.stringify(f)} in target.yml is not "any" or a list of https origins such as https://canvas.example.edu; other sites still may not frame the app.`,
    );
  }
  return out;
}

/**
 * The headers a `_headers` file sets, read the way Netlify reads it
 * (@netlify/headers-parser): lines are trimmed, so indentation does not
 * matter; # starts a comment line; a line starting with / opens a block; a
 * header before any path, or with no value, is dropped.
 * Returns [{ path, headers: [{ name (lowercase), value }] }] in file order.
 */
export function parseHeadersFile(text) {
  const blocks = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    if (line.startsWith('/')) {
      blocks.push({ path: line, headers: [] });
      continue;
    }
    const colon = line.indexOf(':');
    const name = line.slice(0, Math.max(colon, 0)).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (colon < 0 || !name || !value || !blocks.length) continue;
    blocks.at(-1).headers.push({ name, value });
  }
  return blocks;
}

/** True when a policy has a frame-ancestors directive. */
export function hasFrameAncestors(policy) {
  return /(?:^|[;,])\s*frame-ancestors(?:[\s;,]|$)/i.test(policy);
}

/**
 * The baseline headers to add beside an app's own `_headers` text:
 *   { add: [[name, value]], kept: [names the app decides], warnings }
 */
export function baselineFor(appText, frames = 'self') {
  const blocks = parseHeadersFile(appText);
  /** The paths on which the app sets a header that passes the test. */
  const pathsWhere = (test) => blocks.filter((b) => b.headers.some(test)).map((b) => b.path);
  const out = { add: [], kept: [], warnings: [] };
  const keep = (label, paths) => {
    out.kept.push(label);
    if (!paths.includes(EVERY_PATH)) {
      out.warnings.push(`its own _headers sets ${label} only on ${paths.join(', ')}, so the deploy adds none for the other paths; set it under /* there too.`);
    }
  };

  for (const [name, value] of [NOSNIFF, REFERRER]) {
    const paths = pathsWhere((h) => h.name === name.toLowerCase());
    if (paths.length) keep(name, paths);
    else out.add.push([name, value]);
  }

  const framing = pathsWhere((h) => h.name === 'x-frame-options' || (h.name === CSP && hasFrameAncestors(h.value)));
  if (framing.length) {
    keep('the frame restriction', framing);
    if (frames !== 'self') out.warnings.push('its own _headers restricts framing, so headers.frameAncestors in target.yml has no effect; change the _headers file.');
  } else if (frames === 'self') {
    out.add.push([...SAME_ORIGIN_FRAMES]);
  } else if (frames !== 'any') {
    const directive = `frame-ancestors 'self' ${frames.join(' ')}`;
    if (pathsWhere((h) => h.name === CSP).length) {
      out.warnings.push(`its own _headers has a Content-Security-Policy, so headers.frameAncestors in target.yml has no effect and any site may frame the app; add "${directive}" to that policy.`);
    } else {
      out.add.push(['Content-Security-Policy', directive]);
    }
  }
  return out;
}

/** A `_headers` text without what an earlier run of this script appended. */
export function withoutBaseline(text) {
  const start = text.indexOf(`${BLOCK_START}\n`);
  const end = text.indexOf(`${BLOCK_END}\n`, start);
  return start < 0 || end < 0 ? text : text.slice(0, start) + text.slice(end + BLOCK_END.length + 1);
}

/** The app's text with the given headers appended for every path. */
export function appendBaseline(appText, add) {
  if (!add.length) return appText;
  // When the app's last block is already /*, the lines continue it.
  const open = parseHeadersFile(appText).at(-1)?.path === EVERY_PATH;
  const lines = [BLOCK_START, ...(open ? [] : [EVERY_PATH]), ...add.map(([name, value]) => `  ${name}: ${value}`), BLOCK_END, ''];
  return appText + (appText && !appText.endsWith('\n') ? '\n' : '') + lines.join('\n');
}

/**
 * Write or complete publishDir/_headers. Returns, for the deploy log:
 *   { file: 'written' | 'completed' | 'kept', added: [[name, value]], kept, warnings }
 */
export function writeSiteHeaders(publishDir, frames = 'self') {
  if (!existsSync(publishDir) || !statSync(publishDir).isDirectory()) throw new Error(`site-headers: no publish directory ${publishDir}`);
  const file = path.join(publishDir, '_headers');
  const bytes = existsSync(file) ? readFileSync(file) : Buffer.alloc(0);
  const current = bytes.toString('utf8');
  if (!Buffer.from(current).equals(bytes)) throw new Error('site-headers: its own _headers is not UTF-8 text');
  const own = withoutBaseline(current);
  const { add, kept, warnings } = baselineFor(own, frames);
  const next = appendBaseline(own, add);
  if (next !== current) writeFileSync(file, next);
  return { file: !add.length ? 'kept' : own ? 'completed' : 'written', added: add, kept, warnings };
}

/**
 * The runner's step, never throwing: { off, result, warnings }. `off` is true
 * for `headers: false`; a failure leaves result null and is a warning.
 */
export function addSiteHeaders(cfg, publishDir) {
  const { off, frames, warnings } = headerSettings(cfg);
  const out = { off, result: null, warnings };
  if (off) return out;
  try {
    out.result = writeSiteHeaders(publishDir, frames);
    out.warnings.push(...out.result.warnings);
  } catch (e) {
    out.warnings.push(`security headers not written (${String(e?.message || e).slice(0, 200)}); the deploy goes on without them.`);
  }
  return out;
}

/** One line for the deploy log. */
export function describeHeaders({ off, result }) {
  if (off) return 'Security headers: off (headers: false in target.yml).';
  if (!result) return 'Security headers: not written.';
  const added = result.added.length ? result.added.map(([n, v]) => `${n}: ${v}`).join('; ') : 'nothing to add';
  return `Security headers: _headers ${result.file}; ${added}${result.kept.length ? `; the app's own: ${result.kept.join(', ')}` : ''}.`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2);
  if (!dir) {
    console.error('usage: node scripts/site-headers.mjs <publishDir>');
    process.exit(2);
  }
  const result = writeSiteHeaders(path.resolve(dir));
  console.log(`[site-headers] ${describeHeaders({ off: false, result })}`);
  for (const w of result.warnings) console.warn(`[site-headers] warning: ${w}`);
}
