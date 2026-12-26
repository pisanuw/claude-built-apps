/**
 * Netlify Function `api` (deploy/target.yml `netlify.functionsDir: netlify/functions`). The deploy runner rewrites
 * `/api/*` here and checks `/api/health` after each deploy. The logic is src/server/api.ts, tested in
 * test/api.test.ts; this file only turns Netlify's event into a request and the answer into Netlify's shape.
 */
import { handle } from '../../src/server/api';

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  httpMethod?: string;
}

export const handler = async (event: NetlifyEvent) => {
  let path = event.path ?? '/';
  if (event.rawUrl) {
    try {
      path = new URL(event.rawUrl).pathname;
    } catch {
      // keep event.path
    }
  }
  const res = handle({ method: event.httpMethod ?? 'GET', path });
  return { statusCode: res.status, headers: res.headers, body: res.body };
};
