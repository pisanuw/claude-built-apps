/**
 * Netlify Function `api` (deploy/target.yml `netlify.functionsDir: netlify/functions`). The deploy runner rewrites
 * `/api/*` here and checks `/api/health` after each deploy. The logic is src/server/replies.ts, tested in
 * test/server.test.ts; this file only turns Netlify's event into a request and the answer into Netlify's shape. It
 * reads two settings from its environment (MADE_UP_CHAT_APP_KEY, TURNSTILE_SECRET_KEY); without them `/api/replies`
 * answers 503 (AC-28). It logs nothing.
 */
import { BODY_MAX, handle, type Env, type Req } from '../../src/server/replies';

export interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
}

/** Base64 of BODY_MAX bytes, and a little more: a longer encoded body is too large without decoding it. */
const BASE64_MAX = Math.ceil(BODY_MAX / 3) * 4 + 4;

export function requestOf(event: NetlifyEvent): Req {
  let path = event.path ?? '/';
  if (event.rawUrl) {
    try {
      path = new URL(event.rawUrl).pathname;
    } catch {
      // keep event.path
    }
  }
  let body = event.body ?? null;
  let tooLarge = false;
  if (body !== null && event.isBase64Encoded) {
    tooLarge = body.length > BASE64_MAX;
    body = tooLarge ? null : Buffer.from(body, 'base64').toString('utf8');
  }
  const ip = event.headers?.['x-nf-client-connection-ip'] ?? null;
  return { method: event.httpMethod ?? 'GET', path, body, ip, tooLarge };
}

export function makeHandler(env: Env, doFetch: typeof fetch) {
  return async (event: NetlifyEvent) => {
    const res = await handle(requestOf(event), env, { fetch: doFetch });
    return { statusCode: res.status, headers: res.headers, body: res.body };
  };
}

export const handler = (event: NetlifyEvent) =>
  makeHandler({ MADE_UP_CHAT_APP_KEY: process.env.MADE_UP_CHAT_APP_KEY, TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY }, (...a) => fetch(...a))(event);
