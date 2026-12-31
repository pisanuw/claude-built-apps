/**
 * Netlify Function `api` (deploy/target.yml `netlify.functionsDir: netlify/functions`). The deploy runner rewrites
 * `/api/*` here and checks `/api/health` after each deploy. The logic is src/server/api.ts, tested in
 * test/api.test.ts; this file only turns Netlify's event into a request and the answer into Netlify's shape.
 */
import { handle } from '../../src/server/api';
import { storeFromEnv } from '../../src/server/store';

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  httpMethod?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
  queryStringParameters?: Record<string, string | undefined> | null;
}

export const handler = async (event: NetlifyEvent) => {
  let path = event.path ?? '/';
  let query: string | undefined;
  if (event.rawUrl) {
    try {
      const u = new URL(event.rawUrl);
      path = u.pathname;
      query = u.search.slice(1);
    } catch {
      // keep event.path
    }
  }
  if (query === undefined && event.queryStringParameters) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(event.queryStringParameters)) if (v !== undefined) q.append(k, v);
    query = q.toString();
  }
  const body = event.body == null ? null : event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  // Headers are not passed on: the logic reads none (Authorization is ignored, AC-19).
  const res = await handle({ method: event.httpMethod ?? 'GET', path, query, body }, () => storeFromEnv(process.env));
  return { statusCode: res.status, headers: res.headers, body: res.body };
};
