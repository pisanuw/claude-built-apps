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
  /** Above this many addresses, expired entries are swept out. */
  maxAddresses?: number;
}

/**
 * 'netlify': the `x-nf-client-connection-ip` header, which Netlify sets to
 * the address of the connection that reached its edge, replacing any value a
 * visitor sent. 'socket': the TCP peer, for the standalone server; behind a
 * proxy that is the proxy's address. A header that a visitor can set freely
 * (X-Forwarded-For) is never read.
 */
export type AddressSource = 'netlify' | 'socket';

/** Scans allowed per address per window: generous for a person, or a class behind one address. */
export const SCAN_LIMIT = 30;
export const SCAN_WINDOW_MS = 60_000;

export function clientAddress(req: Request, from: AddressSource): string {
  if (from === 'netlify') {
    const header = req.headers['x-nf-client-connection-ip'];
    const value = Array.isArray(header) ? header[0] : header;
    if (value?.trim()) return value.trim();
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
  const windows = new Map<string, Window>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const t = now();
    if (windows.size > maxAddresses) {
      for (const [key, w] of windows) if (t - w.start >= options.windowMs) windows.delete(key);
      // Still too many live entries: start again rather than grow without end.
      if (windows.size > maxAddresses) windows.clear();
    }
    const key = clientAddress(req, options.addressFrom);
    let w = windows.get(key);
    if (!w || t - w.start >= options.windowMs) {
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
