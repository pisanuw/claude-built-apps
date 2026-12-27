/**
 * The walkthrough's stand-in for the Data API. The page is built with a fake address (CROWD_URL, playwright.config.ts)
 * and every request to it is answered here, per browser context, from counts kept in the test: nothing reaches the
 * network. `crowd.calls` records each call with the headers that matter for AC-28; `crowd.mode` makes the calls
 * fail or hang (AC-29); `crowd.counts` seeds a program's counts (AC-27).
 */
import { test as base, expect, type Route } from '@playwright/test';

export const CROWD_URL = 'http://crowd.wis.test';
export const CROWD_KEY = 'e2e-anon-key';

export interface CrowdCall {
  fn: string;
  body: Record<string, unknown>;
  apikey: string | undefined;
  authorization: string | undefined;
  cookie: string | undefined;
  profile: string | undefined;
}

export interface FakeCrowd {
  counts: Map<number, { stops: number; forever: number }>;
  calls: CrowdCall[];
  mode: 'answer' | 'fail' | 'hang';
  /** Milliseconds before a record_bet is counted and answered (a write slower than a read); 0 by default. */
  recordDelay: number;
}

export const test = base.extend<{ crowd: FakeCrowd }>({
  crowd: [
    async ({ context }, use) => {
      const crowd: FakeCrowd = { counts: new Map(), calls: [], mode: 'answer', recordDelay: 0 };
      await context.route(`${CROWD_URL}/**`, async (route: Route) => {
        const req = route.request();
        const fn = new URL(req.url()).pathname.replace('/rest/v1/rpc/', '');
        const body = JSON.parse(req.postData() ?? '{}') as { puzzle: number; side?: 'stops' | 'forever' };
        const h = await req.allHeaders();
        crowd.calls.push({ fn, body, apikey: h['apikey'], authorization: h['authorization'], cookie: h['cookie'], profile: h['content-profile'] });
        if (crowd.mode === 'hang') return; // never answered
        if (crowd.mode === 'fail') return route.fulfill({ status: 503, body: 'down' });
        if (fn === 'record_bet' && crowd.recordDelay) await new Promise((r) => setTimeout(r, crowd.recordDelay));
        const now = crowd.counts.get(body.puzzle) ?? { stops: 0, forever: 0 };
        const next = fn === 'record_bet' && body.side ? { ...now, [body.side]: now[body.side] + 1 } : now;
        crowd.counts.set(body.puzzle, next);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([next]) });
      });
      await use(crowd);
    },
    { auto: true },
  ],
});

export { expect };
