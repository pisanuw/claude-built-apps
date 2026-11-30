/**
 * The live check of Heard-As Check (AC-79), with no sign-in:
 * 1. the page answers 200 with the app's HTML;
 * 2. the three recorded examples render in a browser (Chromium, through
 *    Playwright): each opens its result with its "Recorded on" line and a
 *    transcript, and opening them sends nothing to the capture service;
 * 3. the capture mount's health route answers 200 with `capture: true`,
 *    `payloadVersion: 1` and the pdf.js, Chromium and veraPDF versions.
 *
 * Usage (from heard-as-check/):
 *   npm run live-check                       # https://heard-as-check.hintwise.org and the mount in deploy/target.yml
 *   npm run live-check -- <page-url> <mount-url> [--no-browser]
 * Exits 0 when every check passes, 1 when one fails, and prints one line a check.
 * The checks are exported so test/live-check.test.ts and e2e/live-check.spec.ts run them against stubs.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const PAGE_URL = 'https://heard-as-check.hintwise.org/';
export const EXAMPLES = ['A table tagged with header cells', 'Hebrew stored in visual order, with no ActualText', 'A figure with no description'] as const;
/** Each answer read here is small; a larger one is refused before it is parsed. */
export const MAX_BYTES = 1_000_000;

export interface Outcome {
  name: string;
  ok: boolean;
  detail: string;
}
type Fetch = (url: string, init?: { redirect?: 'follow'; signal?: AbortSignal }) => Promise<Response>;

/** The mount's address from deploy/target.yml (VITE_CHECK_URL), so the check follows the deploy. */
export function mountUrlFrom(targetYml: string): string | null {
  const m = /^\s*VITE_CHECK_URL:\s*(\S+)\s*$/m.exec(targetYml);
  return m ? m[1].replace(/^['"]|['"]$/g, '') : null;
}

async function capped(r: Response): Promise<string> {
  const declared = Number(r.headers.get('content-length') ?? 0);
  if (declared > MAX_BYTES) throw new Error(`answer of ${declared} bytes, over ${MAX_BYTES}`);
  const text = await r.text();
  if (text.length > MAX_BYTES) throw new Error(`answer over ${MAX_BYTES} bytes`);
  return text;
}

export async function checkPage(url: string, fetchFn: Fetch = fetch): Promise<Outcome> {
  const name = 'The page answers 200';
  try {
    const r = await fetchFn(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    if (r.status !== 200) return { name, ok: false, detail: `HTTP ${r.status}` };
    const html = await capped(r);
    if (!/<title>Heard-As Check<\/title>/.test(html) || !html.includes('id="app"')) return { name, ok: false, detail: 'the HTML is not the app\'s' };
    return { name, ok: true, detail: `HTTP 200, ${html.length} bytes` };
  } catch (e) {
    return { name, ok: false, detail: (e as Error).message };
  }
}

export async function checkHealth(mountUrl: string, fetchFn: Fetch = fetch): Promise<Outcome> {
  const name = 'The health route answers capture: true with the versions';
  try {
    const r = await fetchFn(`${mountUrl.replace(/\/+$/, '')}/api/health`, { signal: AbortSignal.timeout(30_000) });
    if (r.status !== 200) return { name, ok: false, detail: `HTTP ${r.status}` };
    const b = JSON.parse(await capped(r)) as Record<string, unknown>;
    const missing = ['pdfjs', 'chromium', 'verapdf'].filter((k) => typeof b[k] !== 'string' || !b[k]);
    if (b.capture !== true) return { name, ok: false, detail: `capture is ${JSON.stringify(b.capture)}` };
    if (b.payloadVersion !== 1) return { name, ok: false, detail: `payloadVersion is ${JSON.stringify(b.payloadVersion)}, the page reads 1` };
    if (missing.length) return { name, ok: false, detail: `no ${missing.join(', ')} version` };
    return { name, ok: true, detail: `pdf.js ${String(b.pdfjs)}, Chromium ${String(b.chromium)}, ${String(b.verapdf)}` };
  } catch (e) {
    return { name, ok: false, detail: (e as Error).message };
  }
}

/** The few calls of a Playwright page the examples check uses. */
export interface ExamplePage {
  goto(url: string): Promise<unknown>;
  on(event: 'request', fn: (r: { url(): string }) => void): unknown;
  getByRole(role: 'button', o: { name: string; exact: true }): { click(): Promise<void> };
  locator(selector: string): { first(): { textContent(o?: { timeout?: number }): Promise<string | null> }; count(): Promise<number> };
  waitForFunction(fn: (title: string) => boolean, arg: string, o?: { timeout?: number }): Promise<unknown>;
}

export async function checkExamples(page: ExamplePage, url: string, mountUrl: string): Promise<Outcome> {
  const name = 'The recorded examples render';
  const mountOrigin = new URL(mountUrl).origin;
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  try {
    await page.goto(url);
    for (const title of EXAMPLES) {
      await page.getByRole('button', { name: title, exact: true }).click();
      await page.waitForFunction((t) => document.querySelector('#result-heading')?.textContent === `Example: ${t}` && document.querySelectorAll('#result-area .transcript li').length > 0, title, { timeout: 15_000 });
      const viewer = (await page.locator('#result-area .result .viewer').first().textContent({ timeout: 5_000 })) ?? '';
      if (!/^Recorded on \d{4}-\d{2}-\d{2} with pdf\.js \S+ in Chromium \S+$/.test(viewer)) return { name, ok: false, detail: `${title}: "${viewer}"` };
    }
    const toMount = asked.filter((u) => u.startsWith(mountOrigin));
    if (toMount.length) return { name, ok: false, detail: `opening the examples asked the capture service: ${toMount[0]}` };
    return { name, ok: true, detail: `${EXAMPLES.length} examples, nothing sent to the capture service` };
  } catch (e) {
    return { name, ok: false, detail: (e as Error).message.split('\n')[0] };
  }
}

export function report(outcomes: Outcome[], log: (line: string) => void = console.log): number {
  for (const o of outcomes) log(`${o.ok ? 'PASS' : 'FAIL'}  ${o.name}: ${o.detail}`);
  return outcomes.every((o) => o.ok) ? 0 : 1;
}

async function main(argv: string[]): Promise<number> {
  const args = argv.filter((a) => !a.startsWith('--'));
  const url = args[0] ?? PAGE_URL;
  const mountUrl = args[1] ?? mountUrlFrom(fs.readFileSync(new URL('../deploy/target.yml', import.meta.url), 'utf8'));
  if (!mountUrl) {
    console.error('No mount address: pass it, or set VITE_CHECK_URL in deploy/target.yml.');
    return 1;
  }
  const outcomes = [await checkPage(url), await checkHealth(mountUrl)];
  if (!argv.includes('--no-browser')) {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    try {
      outcomes.splice(1, 0, await checkExamples(await browser.newPage(), url, mountUrl));
    } finally {
      await browser.close();
    }
  }
  return report(outcomes);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
