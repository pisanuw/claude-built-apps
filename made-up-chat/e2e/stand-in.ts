// A stand-in for api.anthropic.com. Every request is answered here, by the route handler itself: never route.fetch(),
// which would send it from outside the browser (shared knowledge, 2026-12-17). The config also maps the live hosts to
// a closed local port, so a request that slipped past this handler would fail.
import type { BrowserContext, Page, Route } from '@playwright/test';

export const TEST_KEY = 'sk-ant-test-not-a-real-key-0000';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-expose-headers': '*',
};

/** A Messages API answer with one text block. */
export const message = (text: string, stop = 'end_turn', content?: unknown[]) => ({
  id: 'msg_stand_in',
  type: 'message',
  role: 'assistant',
  model: 'claude-haiku-5-5',
  content: content ?? [{ type: 'text', text }],
  stop_reason: stop,
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
});
export const replies = (...r: string[]) => message(JSON.stringify({ replies: r }));
export const apiError = (status: number, type: string, msg: string) => ({ status, json: { type: 'error', error: { type, message: msg } } });

export type Answer = { status?: number; json: unknown } | 'lost';
export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

/** Answers every request to api.anthropic.com; `answer` is given the call's number, from 1. */
export async function standIn(target: Page | BrowserContext, answer: (n: number) => Answer | Promise<Answer>): Promise<Call[]> {
  const calls: Call[] = [];
  await target.route('https://api.anthropic.com/**', async (route: Route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    calls.push({ url: req.url(), method: req.method(), headers: await req.allHeaders(), body: req.postData() ?? '' });
    const a = await answer(calls.length);
    try {
      if (a === 'lost') await route.abort('internetdisconnected');
      // No retry by the library for an answer it would retry (429, 5xx): each case is one answer.
      else await route.fulfill({ status: a.status ?? 200, headers: { ...CORS, 'content-type': 'application/json', 'x-should-retry': 'false' }, body: JSON.stringify(a.json) });
    } catch {
      // The page cancelled the request first ("Cancel").
    }
  });
  return calls;
}
