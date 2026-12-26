/** The function `api` in milestone 1a (AC-38): /api/health under both prefixes, a JSON 404 for anything else. */
import { describe, expect, it } from 'vitest';
import { handle, routeOf } from '../src/server/api';
import { handler } from '../netlify/functions/api';

describe('src/server/api.ts', () => {
  it.each(['/api/health', '/.netlify/functions/api/health', '/api/health/', '/api/health?x=1'])('answers GET %s with {"status":"ok"}', (path) => {
    const r = handle({ method: 'GET', path });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ status: 'ok' });
    expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
  });

  it('answers HEAD with no body and other methods with 405', () => {
    expect(handle({ method: 'HEAD', path: '/api/health' })).toMatchObject({ status: 200, body: '' });
    const post = handle({ method: 'POST', path: '/api/health' });
    expect(post.status).toBe(405);
    expect(post.headers.allow).toBe('GET, HEAD');
  });

  it.each(['/api', '/api/', '/api/nothing', '/api/healthz', '/.netlify/functions/api', '/apihealth', '/api/answers'])('answers %s with a 404 in JSON', (path) => {
    const r = handle({ method: 'GET', path });
    expect(r.status).toBe(404);
    expect(JSON.parse(r.body)).toEqual({ error: 'not_found' });
  });

  it('reads the route under either prefix', () => {
    expect(routeOf('/api/health')).toBe('/health');
    expect(routeOf('/.netlify/functions/api/health')).toBe('/health');
    expect(routeOf('/apiary')).toBe('/apiary');
    expect(routeOf('/api')).toBe('/');
  });
});

describe('netlify/functions/api.ts', () => {
  it('turns an event into a request and the answer into Netlify’s shape, with no database call', async () => {
    expect(await handler({ path: '/api/health', httpMethod: 'GET' })).toEqual({
      statusCode: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
      body: '{"status":"ok"}',
    });
    expect((await handler({ rawUrl: 'https://line-break.hintwise.org/.netlify/functions/api/health', path: '/x', httpMethod: 'GET' })).statusCode).toBe(200);
    expect((await handler({ rawUrl: 'not a url', path: '/api/health' })).statusCode).toBe(200);
    expect((await handler({})).statusCode).toBe(404);
  });
});
