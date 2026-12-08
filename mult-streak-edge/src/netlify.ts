import type { Config } from './config.js';
import { DIGEST_EVERY_MS } from './email.js';
import { NoopEmailer, ResendEmailer, type Emailer } from './email.js';
import { digestSlot, kind, runDigest, STORE_NAME, type BlobStore } from './blobs.js';

/**
 * The wiring of mult-streak-edge's two Netlify functions, kept here so it is
 * tested (the .mjs files only open the store and call in). Both give the Blobs
 * client a `fetch` that fails fast (`boundedFetch`): the client retries a
 * failed request five times with five seconds' sleep between, which would hold
 * an answer, or pass a scheduled run's 30 seconds.
 */

/** One request to the store on the request path; shorter than the wait for it (blobs.ts, SETTLE_MS). */
export const WRITE_MS = 400;
/** One request to the store in the digest. */
export const STORE_REQUEST_MS = 3_000;
/** No store request starts this long after the digest's start (Netlify stops a scheduled run at 30 s). */
export const STORE_UNTIL_MS = 26_000;
/** The email's request (Resend). */
export const SEND_TIMEOUT_MS = 10_000;

/**
 * A `fetch` for the Blobs client: each request ends within `timeoutMs` (and
 * none starts at or after `until`), and a failure, a timeout, a 429 or a 5xx
 * comes back as a 408, which the client does not retry and reports as an
 * error. Other answers (200, 404, 409, 412) pass unchanged.
 */
export function boundedFetch(base: typeof fetch, opts: { timeoutMs: number; until?: number; clock?: () => number }): typeof fetch {
  const clock = opts.clock ?? Date.now;
  const failed = () => new Response(null, { status: 408, statusText: 'store request failed or timed out' });
  return async (input, init) => {
    const left = Math.min(opts.timeoutMs, (opts.until ?? Number.POSITIVE_INFINITY) - clock());
    if (left <= 0) return failed();
    try {
      const res = await base(input, { ...init, signal: AbortSignal.timeout(left) });
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel().catch(() => {});
        return failed();
      }
      return res;
    } catch {
      return failed();
    }
  };
}

/** Resend's Idempotency-Key for the digest of `now`'s quarter hour: the provider sends one email per key. */
export function idempotencyKey(now: number): string {
  return `mult-streak-edge-digest/${digestSlot(now) / DIGEST_EVERY_MS}`;
}

/**
 * The digest's emailer: Resend with a time limit, and the slot's
 * Idempotency-Key, so two runs of one slot that both got past the store's
 * claim still send one email (Resend keeps a key 24 hours; the same key with
 * another body is a 409, a failed send that keeps its players). Off without
 * RESEND_API and ADMIN_EMAIL.
 */
export function digestEmailer(settings: Config, now: number, base: typeof fetch = fetch): Emailer {
  if (!settings.resendApiKey || !settings.adminEmail) return new NoopEmailer();
  const key = idempotencyKey(now);
  return new ResendEmailer({
    apiKey: settings.resendApiKey,
    from: settings.fromEmail,
    to: settings.adminEmail,
    fetchImpl: (url, init) =>
      base(url, {
        ...init,
        headers: { ...(init?.headers as Record<string, string> | undefined), 'Idempotency-Key': key },
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      }),
  });
}

/**
 * The consistency for the scheduled function's store: strong when Netlify gave
 * the function an uncached URL (functions in the modern format do), else
 * eventual, which still sends at most one digest (its conditional write is
 * checked by the store) but may miss what changed in the last minute.
 */
export function blobsConsistency(context: unknown = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext ?? process.env.NETLIFY_BLOBS_CONTEXT): 'strong' | 'eventual' {
  try {
    if (typeof context !== 'string' || !context) return 'eventual';
    const data = JSON.parse(Buffer.from(context, 'base64').toString('utf8')) as { uncachedEdgeURL?: unknown };
    return typeof data.uncachedEdgeURL === 'string' && data.uncachedEdgeURL ? 'strong' : 'eventual';
  } catch {
    return 'eventual';
  }
}

export interface ScheduledDeps {
  loadConfig: () => Config;
  /** Opens the store with this consistency and fetch (`getStore` from @netlify/blobs). */
  openStore: (options: { name: string; consistency: 'strong' | 'eventual'; fetch: typeof fetch }) => BlobStore;
  fetch?: typeof fetch;
  clock?: () => number;
  log?: (msg: string) => void;
}

/** One scheduled run (netlify/functions/digest.mjs). It does not reject; it logs an error's name only. */
export async function scheduledDigest(deps: ScheduledDeps): Promise<number> {
  const clock = deps.clock ?? Date.now;
  const log = (m: string) => {
    try {
      (deps.log ?? ((x: string) => console.warn('[digest]', x)))(m);
    } catch {
      /* nothing more to do */
    }
  };
  try {
    const started = clock();
    const base = deps.fetch ?? fetch;
    const settings = deps.loadConfig();
    const emailer = digestEmailer(settings, started, base);
    if (!emailer.enabled) return 0;
    const blobs = deps.openStore({
      name: STORE_NAME,
      consistency: blobsConsistency(),
      fetch: boundedFetch(base, { timeoutMs: STORE_REQUEST_MS, until: started + STORE_UNTIL_MS, clock }),
    });
    const sent = await runDigest({ blobs, emailer, idleMs: settings.idleMinutes * 60_000, now: started, log, clock });
    if (sent > 0) log(`sent a digest of ${sent} player(s)`);
    return sent;
  } catch (err) {
    log(`the run could not start (${kind(err)})`);
    return 0;
  }
}
