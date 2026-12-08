/**
 * The page's content security policy (AC-16), built from the files it must allow, so it cannot drift from them:
 * - the theme's inline head script in index.html (THEME_INIT_CSP, platform/src/theme/README.md);
 * - the deploy's footer style (FOOTER_STYLE_CSP, scripts/site-footer.mjs, which the deploy injects after the build);
 * - the sign-in panel's one <style> block (src/lib/signin-styles.ts) and the two style attributes inside Google's G
 *   (src/lib/google-g-light.svg, unmodified, as the branding rules ask), by hash, with 'unsafe-hashes' for the two;
 * - the interpreter's WebAssembly, from the app's own origin: 'wasm-unsafe-eval' only, never 'unsafe-eval';
 * - Supabase, the platform's analytics and the hub (connect-src), the Turnstile hosts of SPEC section 6, and the
 *   match worker (worker-src 'self').
 * This script writes it to dist/_headers itself, as the last step of `npm run build` and of Playwright's preview
 * server; Netlify serves it on every path (the worker's script too, so the worker runs under the same policy).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGN_IN_CSS } from '../src/lib/signin-styles.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, '..');
// The deploy's own scripts, plain JavaScript with no types: read as modules of unknown shape.
const platform = (file: string) => import(new URL(`../../scripts/${file}`, import.meta.url).href) as Promise<Record<string, string>>;
const { FOOTER_STYLE_CSP } = await platform('site-footer.mjs');
const { ANALYTICS_CONNECT_CSP } = await platform('site-analytics.mjs');
const hash = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

/** The inline scripts of index.html (one: the theme's), each as a hash source. */
export function inlineScriptHashes(html = readFileSync(path.join(APP, 'index.html'), 'utf8')): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => hash(m[1]));
}

/** The style attributes in Google's G, as hash sources ('unsafe-hashes'). */
export function svgStyleHashes(svg = readFileSync(path.join(APP, 'src/lib/google-g-light.svg'), 'utf8')): string[] {
  return [...new Set([...svg.matchAll(/ style="([^"]*)"/g)].map((m) => hash(m[1])))];
}

/** The hub's origin (src/lib/ladder.ts HUB_URL; test/m6b-csp.test.ts holds the two together). */
export const HUB_ORIGIN = 'https://backend-hub-wk2e.onrender.com';

export const TURNSTILE_HOSTS = ['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com'];

export function contentSecurityPolicy(): string {
  const connect = [...new Set(["'self'", 'https://auth.hintwise.org', ANALYTICS_CONNECT_CSP, HUB_ORIGIN, ...TURNSTILE_HOSTS])];
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", "'wasm-unsafe-eval'", ...inlineScriptHashes(), ...TURNSTILE_HOSTS]],
    ['style-src', ["'self'", "'unsafe-hashes'", FOOTER_STYLE_CSP, hash(SIGN_IN_CSS), ...svgStyleHashes()]],
    ['img-src', ["'self'", 'data:']],
    ['connect-src', connect],
    ['frame-src', TURNSTILE_HOSTS],
    ['worker-src', ["'self'"]],
    ['font-src', ["'self'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    // R6b.1-7.
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

/** Netlify's _headers file: the policy on every path. */
export function headersFile(): string {
  return `/*\n  Content-Security-Policy: ${contentSecurityPolicy()}\n`;
}

// `node --experimental-strip-types scripts/csp.ts dist` (the last step of `npm run build`) writes dist/_headers.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.join(APP, process.argv[2] ?? 'dist', '_headers');
  writeFileSync(out, headersFile());
  console.log(`${out}: ${contentSecurityPolicy().length} characters`);
}
