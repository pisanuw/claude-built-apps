/**
 * AC-45: the monorepo's accessibility-lens analyzer (accessibility-lens/server/src/engine/analyze.ts), run on what a
 * page shows in Chromium. The live tool fetches a public address and reads its HTML; the preview is on localhost, which
 * the tool refuses, so the steps hand the same engine the page's HTML after it has drawn, in each theme (D-73).
 *
 * The analyzer is another app's code with its own dependencies (jsdom, parse5). It is loaded only when that package
 * and its node_modules are beside this one (the monorepo after `npm ci` in accessibility-lens/); elsewhere (CI's job
 * for this app, the pisan-labs mirror) the steps are skipped and say why.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const LENS = path.resolve('..', 'accessibility-lens'); // Playwright runs from this app's folder
const ENGINE = path.join(LENS, 'server/src/engine/analyze.ts');

export interface LensIssue {
  ruleId: string;
  severity: 'minor' | 'moderate' | 'serious' | 'critical';
  title: string;
  snippet?: string;
}
export interface LensReport {
  issues: LensIssue[];
  summary: Record<LensIssue['severity'], number>;
  score: number;
}
type Analyze = (html: string, url: string, fetchedAt: string) => LensReport;

/** Why the analyzer cannot run here, or null when it can. */
export function lensMissing(): string | null {
  if (!fs.existsSync(ENGINE)) return 'accessibility-lens is not beside this app (a lone copy, such as the pisan-labs mirror)';
  const deps = ['jsdom', 'parse5'].every((d) => fs.existsSync(path.join(LENS, 'node_modules', d)) || fs.existsSync(path.join(LENS, 'server/node_modules', d)));
  return deps ? null : "accessibility-lens's dependencies are not installed (run npm ci in accessibility-lens/)";
}

export async function lens(): Promise<Analyze> {
  const mod = (await import(pathToFileURL(ENGINE).href)) as { analyzeHtml: Analyze };
  return mod.analyzeHtml;
}
