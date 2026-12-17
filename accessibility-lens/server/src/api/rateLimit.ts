import { isIP } from 'node:net';
import type { Request, Response, NextFunction, RequestHandler } from 'express';

/**
 * A per-address limit on scans: at most `limit` requests per address in each
 * window of `windowMs`.
 *
 * The counts live in this process's memory. On Netlify each warm function
 * instance keeps its own counts, and a new instance starts from zero, so this
 * is best effort: it stops one address sending scan after scan to the same
 * instance, not a spread of requests over many instances. What bounds the
 * cost of any single scan is the page limits in engine/limits.ts.
 */
export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  /** Where the client's address comes from (see clientAddress). */
  addressFrom: AddressSource;
  /** Clock, for tests. */
  now?: () => number;
  /** The most addresses kept; past it the oldest window is dropped. */
  maxAddresses?: number;
}

/**
 * 'netlify': the `x-nf-client-connection-ip` header, which Netlify sets to
 * the address of the connection that reached its edge, replacing any value a
 * visitor sent; the limit rests on that. 'socket': the TCP peer, for the
 * standalone server; behind a proxy that is the proxy's address, so every
 * visitor shares one count. A header that a visitor can set freely
 * (X-Forwarded-For) is never read.
 */
export type AddressSource = 'netlify' | 'socket';

/** Scans allowed per address per window: generous for a person, or a class behind one address. */
export const SCAN_LIMIT = 30;
export const SCAN_WINDOW_MS = 60_000;

/** The eight 16-bit groups of an IPv6 address, or null when it is not one. */
function ipv6Groups(address: string): number[] | null {
  if (isIP(address) !== 6) return null;
  let text = address.toLowerCase();
  // A trailing IPv4 part (::ffff:192.0.2.1) becomes two groups.
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    text = `${text.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.includes('::') ? text.split('::') : [text, undefined];
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const fill = tail === undefined ? [] : Array(8 - left.length - right.length).fill('0');
  return [...left, ...fill, ...right].map((g) => Number.parseInt(g, 16));
}

/**
 * The key an address is counted under. An IPv4 address (also written as an
 * IPv4-mapped IPv6 address) is itself. An IPv6 address counts by its first 64
 * bits: one connection is usually given at least a /64, and many get a /56 or
 * a /48, so a visitor may still hold many keys. Grouping by /64 is the choice
 * made here, the usual compromise between that and counting unrelated
 * neighbours together. Spellings of one address give one key. Anything else
 * (a bracketed address, an address with a port) is kept as given, cut short.
 */
export function addressKey(address: string): string {
  const trimmed = address.trim().replace(/%.*$/, '');
  if (isIP(trimmed) === 4) return trimmed;
  const groups = ipv6Groups(trimmed);
  if (!groups) return trimmed.slice(0, 64);
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.');
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`;
}

/** The client's address, before it is made a key. */
export function clientAddress(req: Request, from: AddressSource): string {
  if (from === 'netlify') {
    const header = req.headers['x-nf-client-connection-ip'];
    const value = Array.isArray(header) ? header[header.length - 1] : header;
    // One address is expected. Should a list ever arrive, the last entry is
    // the one the nearest proxy (Netlify) added.
    const last = value?.split(',').pop()?.trim();
    if (last) return last;
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

interface Window {
  start: number;
  count: number;
}

export function rateLimit(options: RateLimitOptions): RequestHandler {
  const now = options.now ?? Date.now;
  const maxAddresses = options.maxAddresses ?? 10_000;
  // Kept in the order each window started, oldest first.
  const windows = new Map<string, Window>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const t = now();
    const key = addressKey(clientAddress(req, options.addressFrom));
    let w = windows.get(key);
    if (!w || t - w.start >= options.windowMs) {
      windows.delete(key);
      // Full: drop the window that started first. It is the nearest to its
      // end, so its address loses the least; refusing new addresses instead
      // would turn away people who have not scanned at all.
      if (windows.size >= maxAddresses) windows.delete(windows.keys().next().value as string);
      w = { start: t, count: 0 };
      windows.set(key, w);
    }
    w.count++;
    if (w.count <= options.limit) {
      next();
      return;
    }
    const retryAfter = Math.max(1, Math.ceil((w.start + options.windowMs - t) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: `Too many scans from your address. Please wait ${retryAfter} second${retryAfter === 1 ? '' : 's'} and try again.`,
    });
  };
}
