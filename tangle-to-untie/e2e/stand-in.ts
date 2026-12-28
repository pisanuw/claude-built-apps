/**
 * auth.hintwise.org for the live build's Playwright steps (milestone 4): every request the page makes there is answered
 * by test/hub.ts (the sign-in pieces, and the Data API over migration 0001 in PGlite), each as the person its token
 * names, so the grants, row level security and the unique key decide. Turnstile's script is answered empty.
 */
import type { BrowserContext, Page } from '@playwright/test';
import { CORS, Hub, sessionFor, STORAGE_KEY, type Person } from '../test/hub';

export async function serve(target: Page | BrowserContext, hub: Hub): Promise<void> {
  await target.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await target.route('https://auth.hintwise.org/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const r = await hub.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
    return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
  });
}

/** Stores `who`'s session as the sign-in library does, after a first load (knowledge 2026-12-12: not addInitScript). */
export async function storeSession(page: Page, who: Person): Promise<void> {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(sessionFor(who))] as const);
}

/** Keeps a line of the real puzzle as the page keeps a game (AC-27). */
export async function keepLine(page: Page, replay: string): Promise<void> {
  await page.evaluate((r) => localStorage.setItem('tangle.current.v1', JSON.stringify({ puzzle: 'goeritz', replay: r, hints: 0, turn: 0 })), replay);
}
