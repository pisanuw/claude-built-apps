// Renders scripts/social.html to public/social.png at 1200 x 630 (CR-12, AC-54), with Playwright's Chromium:
// `node scripts/make-social.mjs`. The picture is committed; the build only copies it.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
mkdirSync(here('../public'), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(`file://${here('./social.html')}`);
await page.evaluate('document.fonts.ready.then(() => null)');
await page.screenshot({ path: here('../public/social.png'), type: 'png' });
await browser.close();
