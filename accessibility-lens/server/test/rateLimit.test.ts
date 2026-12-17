import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import { addressKey, clientAddress, rateLimit } from '../src/api/rateLimit.js';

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
  it('reads the Netlify header (its last entry), else the socket, else "unknown"', () => {
    expect(clientAddress(req({ 'x-nf-client-connection-ip': ' 203.0.113.9 ' }), 'netlify')).toBe('203.0.113.9');
    expect(clientAddress(req({ 'x-nf-client-connection-ip': ['x', '203.0.113.7'] }), 'netlify')).toBe('203.0.113.7');
    expect(clientAddress(req({ 'x-nf-client-connection-ip': '198.51.100.1, 203.0.113.8' }), 'netlify')).toBe('203.0.113.8');
    expect(clientAddress(req({ 'x-nf-client-connection-ip': ' ' }, '10.0.0.1'), 'netlify')).toBe('10.0.0.1');
    expect(clientAddress(req({ 'x-nf-client-connection-ip': '203.0.113.9' }, '10.0.0.2'), 'socket')).toBe('10.0.0.2');
    expect(clientAddress(req(), 'socket')).toBe('unknown');
  });
});

describe('addressKey', () => {
  it('keeps an IPv4 address, also when written as IPv4-mapped IPv6', () => {
    expect(addressKey('203.0.113.9')).toBe('203.0.113.9');
    expect(addressKey('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(addressKey('::FFFF:cb00:7109')).toBe('203.0.113.9');
  });

  it('counts an IPv6 address by its /64, whatever its spelling', () => {
    const key = '2001:db8:1:2::/64';
    expect(addressKey('2001:db8:1:2::1')).toBe(key);
    expect(addressKey('2001:0DB8:0001:0002:ffff:eeee:dddd:cccc')).toBe(key);
    expect(addressKey('2001:db8:1:2:0:0:0:1')).toBe(key);
    expect(addressKey('2001:db8:1:2::1%eth0')).toBe(key);
    expect(addressKey('::ffff:192.0.2.1%eth0')).toBe('192.0.2.1');
    expect(addressKey('2001:db8:1:3::1')).not.toBe(key);
    expect(addressKey('::1')).toBe('0:0:0:0::/64');
    expect(addressKey('fe80::')).toBe('fe80:0:0:0::/64');
  });

  it('keeps anything else as given, cut short', () => {
    expect(addressKey('unknown')).toBe('unknown');
    expect(addressKey('x'.repeat(200))).toHaveLength(64);
  });
});

describe('rateLimit memory', () => {
  const setup = (maxAddresses: number) => {
    let now = 0;
    const limit = rateLimit({ limit: 1, windowMs: 1000, addressFrom: 'netlify', now: () => now, maxAddresses });
    const hit = (ip: string): number | undefined => {
      const r = res();
      const next = vi.fn();
      limit(req({ 'x-nf-client-connection-ip': ip }), r, next);
      return next.mock.calls.length ? 200 : r.statusCode;
    };
    return { hit, tick: (ms: number) => (now += ms) };
  };

  it('past the bound, drops only the oldest window and keeps the others', () => {
    const { hit, tick } = setup(3);
    for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) {
      expect(hit(ip)).toBe(200);
      tick(10);
    }
    expect(hit('198.51.100.4')).toBe(200); // drops .1, the oldest
    expect(hit('198.51.100.2')).toBe(429);
    expect(hit('198.51.100.3')).toBe(429);
    expect(hit('198.51.100.4')).toBe(429);
    expect(hit('198.51.100.1')).toBe(200); // started again; drops .2
    expect(hit('198.51.100.3')).toBe(429);
  });

  it('a new window moves an address to the back of the line', () => {
    const { hit, tick } = setup(4);
    hit('198.51.100.1');
    tick(600);
    hit('198.51.100.2');
    tick(400);
    expect(hit('198.51.100.1')).toBe(200); // a new window for .1, behind .2
    hit('198.51.100.3');
    hit('198.51.100.4');
    expect(hit('198.51.100.5')).toBe(200); // full: drops .2, now the oldest
    expect(hit('198.51.100.1')).toBe(429);
    expect(hit('198.51.100.2')).toBe(200);
  });

  it('counts the hosts of one IPv6 /64 together', () => {
    const { hit } = setup(100);
    expect(hit('2001:db8:1:2::1')).toBe(200);
    expect(hit('2001:db8:1:2::2')).toBe(429);
    expect(hit('2001:db8:1:2:0:0:0:1')).toBe(429);
    expect(hit('2001:db8:1:3::1')).toBe(200);
  });
});
