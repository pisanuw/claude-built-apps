import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import { clientAddress, rateLimit } from '../src/api/rateLimit.js';

function req(headers: Record<string, string | string[]> = {}, remoteAddress?: string): Request {
  return { headers, socket: remoteAddress ? { remoteAddress } : undefined } as unknown as Request;
}

function res(): Response & { statusCode?: number } {
  const r = {
    setHeader: vi.fn(),
    status: vi.fn(function (this: { statusCode?: number }, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(),
  };
  return r as unknown as Response & { statusCode?: number };
}

describe('clientAddress', () => {
  it('reads the first Netlify header value, else the socket, else "unknown"', () => {
    expect(clientAddress(req({ 'x-nf-client-connection-ip': ' 203.0.113.9 ' }), 'netlify')).toBe('203.0.113.9');
    expect(clientAddress(req({ 'x-nf-client-connection-ip': ['203.0.113.7', 'x'] }), 'netlify')).toBe('203.0.113.7');
    expect(clientAddress(req({ 'x-nf-client-connection-ip': ' ' }, '10.0.0.1'), 'netlify')).toBe('10.0.0.1');
    expect(clientAddress(req({ 'x-nf-client-connection-ip': '203.0.113.9' }, '10.0.0.2'), 'socket')).toBe('10.0.0.2');
    expect(clientAddress(req(), 'socket')).toBe('unknown');
  });
});

describe('rateLimit memory', () => {
  it('sweeps expired addresses, and starts again when all are live', () => {
    let now = 0;
    const limit = rateLimit({ limit: 1, windowMs: 1000, addressFrom: 'netlify', now: () => now, maxAddresses: 3 });
    const hit = (ip: string): number | undefined => {
      const r = res();
      const next = vi.fn();
      limit(req({ 'x-nf-client-connection-ip': ip }), r, next);
      return next.mock.calls.length ? 200 : r.statusCode;
    };
    for (const ip of ['a', 'b', 'c']) expect(hit(ip)).toBe(200);
    expect(hit('a')).toBe(429);
    expect(hit('d')).toBe(200);
    // All four expire: the sweep removes them, so 'a' is new again.
    now = 2000;
    expect(hit('e')).toBe(200);
    expect(hit('a')).toBe(200);
    expect(hit('a')).toBe(429);
    // Four live entries over a limit of three: the table starts again.
    for (const ip of ['f', 'g']) hit(ip);
    expect(hit('a')).toBe(200);
  });
});
