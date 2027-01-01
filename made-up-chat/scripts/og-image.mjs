// Draws the app's own 1200 by 630 link picture, public/og.png: the app's icon, its name and one line, in the open
// fonts the app ships. No look, logo or name of any other company (AC-17). Run: node scripts/og-image.mjs
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const font = (file) => `data:font/woff2;base64,${readFileSync(`public/fonts/${file}`).toString('base64')}`;
const html = `<!doctype html><html><head><style>
@font-face{font-family:CS;font-weight:600;src:url(${font('cs-600-normal-latin.woff2')}) format("woff2")}
@font-face{font-family:CS;font-weight:400;src:url(${font('cs-400-normal-latin.woff2')}) format("woff2")}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{background:#243B53;color:#fff;font-family:CS,sans-serif;display:grid;grid-template-columns:420px 1fr;align-items:center}
.art{display:flex;justify-content:center}
h1{font-size:96px;font-weight:600;margin:0 0 18px;letter-spacing:-1px}
p{font-size:40px;margin:0 0 14px;color:#F5B83D}
small{display:block;font-size:28px;color:#D5DEE8}
</style></head><body>
<div class="art"><svg width="320" height="320" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
<path d="M13 14h26a6 6 0 0 1 6 6v11a6 6 0 0 1-6 6H25l-8 7v-7h-4a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z" fill="#fff"/>
<path d="M31 29h20a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6h-2v6l-7-6H31a6 6 0 0 1-6-6V35a6 6 0 0 1 6-6z" fill="#F5B83D"/></svg></div>
<div><h1>Made-Up Chat</h1><p>Write both sides, save the picture.</p><small>Free, no account. What you type stays on your device unless you ask for AI replies.</small></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: 'public/og.png' });
await browser.close();
