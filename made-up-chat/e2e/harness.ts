// The AC-1 harness (SPEC, "How AC-1 runs the sketch's code unchanged"): a test page on the app's origin that holds
// the seven element ids the sketch's render.js looks up and the 12 @font-face rules pointing at the app's font files,
// the sketch's code loaded unchanged as a classic script, and the app's renderer bundled beside it.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import type { Page } from '@playwright/test';

interface FaceRow {
  file: string;
  family: string;
  weight: string;
  style: string;
  unicodeRange: string;
}
export const FONT_ROWS = (JSON.parse(readFileSync('test/fixtures/fonts.json', 'utf8')) as { faces: (FaceRow & { sha256: string })[] }).faces;

const SKETCH = readFileSync('e2e/fixtures/sketch/render.js', 'utf8');

let bundled: string | null = null;
async function appBundle(): Promise<string> {
  if (!bundled) {
    const out = await build({ entryPoints: ['e2e/harness-entry.ts'], bundle: true, format: 'iife', write: false, target: 'es2022' });
    bundled = out.outputFiles[0].text;
  }
  return bundled;
}

const faces = FONT_ROWS.map(
  (f) =>
    `@font-face{font-family:${f.family};font-weight:${f.weight};font-style:${f.style};unicode-range:${f.unicodeRange};src:url(/fonts/${f.file}) format("woff2")}`,
).join('\n');

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>AC-1 harness</title><style>${faces}</style></head>
<body><div id="skins"></div><span id="ex"></span><div id="opts"></div><div id="msgs"></div><button id="add">Add</button>
<button id="dl">Save</button><canvas id="c"></canvas><canvas id="app"></canvas></body></html>`;

/** Opens the harness and waits until both renderers and all 12 faces are ready. */
export async function openHarness(page: Page): Promise<void> {
  await page.route('**/__ac1-harness', (route) => route.fulfill({ contentType: 'text/html', body: PAGE }));
  await page.goto('/__ac1-harness');
  await page.addScriptTag({ content: SKETCH });
  await page.addScriptTag({ content: await appBundle() });
  await page.evaluate(async () => {
    await Promise.all(
      ['400 17px CS', '600 17px CS', '400 17px CF', '600 17px CF', 'italic 400 17px CF', 'italic 600 17px CF'].map((f) => document.fonts.load(f, 'aş')),
    );
    const bad = [...document.fonts].filter((f) => f.status !== 'loaded');
    if (bad.length) throw new Error(`${bad.length} faces did not load`);
  });
}
