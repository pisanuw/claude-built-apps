import { KEEP_MS, MAX_ENTRIES, MemoryActivityStore, type Activity, type ActivityStore } from './store.js';
import { DIGEST_LINES, sendDigest, type Emailer } from './email.js';

/**
 * mult-streak-edge's idle digest on Netlify (owner, 7 December 2026, question 4,
 * option 1). A Netlify function keeps no disk and no process between requests,
 * so the players live in a Netlify Blobs store shared by the two functions:
 *
 * - The request path (netlify/functions/api.mjs) records an answer as one blind
 *   write of one small key, `a/<minute>/<id>`, holding the time and the streak:
 *   no read, no other key, the same work whatever the store holds. A request
 *   that is not an answer writes nothing, so a visitor who never answered is
 *   never stored. A request never sends.
 * - The scheduled function (netlify/functions/digest.mjs, every 15 minutes)
 *   lists the keys, keeps the newest key of each player, at most MAX_ENTRIES
 *   players (the longest idle go first) and none past KEEP_MS, and sends the
 *   digest with the hub's own `sendDigest`: the same rules, the same wording.
 *
 * Why not the hub's store as shards: the API function runs in Netlify's Lambda
 * compatibility mode (serverless-http), where Netlify Blobs offers eventual
 * consistency only (`connectLambda` sets no uncached URL), so a read-change-write
 * of a shared blob could read a stale copy. Keys that a request only ever
 * writes need no read. The minute in the key name lets the sweep tell who is
 * idle from the listing alone; it reads values only for the lines it prints.
 *
 * The sweep counts time in whole minutes (`at`, the minute the run started):
 * Netlify starts a scheduled run a few seconds after its minute, and the hub's
 * rule, at most one digest in 15 minutes from the last attempt, would otherwise
 * skip every other run. Two runs at once send one digest: the one that writes
 * the digest record first (a conditional write) sends, the other sends nothing.
 */

/** The Netlify Blobs store both functions open (site-wide, so it outlives a deploy). */
export const STORE_NAME = 'mult-streak-activity';
/** The digest record: `{ lastDigestAt, sentThrough }`. */
export const DIGEST_KEY = 'digest';
export const MINUTE = 60_000;

const PREFIX = 'a/';
const DIGITS = 10;
/** Keys hold the minute counted down from here, so a listing in key order starts with the newest. */
const TOP = 10 ** DIGITS - 1;
/** An id as the game makes it (crypto.randomUUID); anything else is not stored. */
const ID = /^[A-Za-z0-9-]{1,64}$/;
const KEY = /^a\/(\d{10})\/([A-Za-z0-9-]{1,64})$/;

/** What one scheduled run may do at most, so it stays far inside Netlify's 30 seconds. */
export interface SweepLimits {
  /** Pages of the listing (Netlify returns up to 1,000 keys a page). */
  listPages: number;
  /** Keys deleted in one run; the rest wait for the next. */
  deletes: number;
  /** Requests to the store at once. */
  concurrency: number;
}

export const LIMITS: SweepLimits = { listPages: 30, deletes: 1_000, concurrency: 16 };

/** How long a request waits for its write before it answers anyway. */
export const SETTLE_MS = 2_000;

/** The part of a Netlify Blobs store (`@netlify/blobs` Store) used here, so tests run on a fake. */
export interface BlobStore {
  setJSON(key: string, value: unknown, options?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean; etag?: string }>;
  getWithMetadata(key: string, options: { type: 'json' }): Promise<{ data: unknown; etag?: string } | null>;
  list(options: { prefix: string; paginate: true }): AsyncIterable<{ blobs: { key: string; etag?: string }[] }>;
  delete(key: string): Promise<void>;
}

/** The key of a player's activity in the minute of `at`. */
export function activityKey(id: string, at: number): string {
  const minute = Math.floor(at / MINUTE);
  return `${PREFIX}${String(TOP - minute).padStart(DIGITS, '0')}/${id}`;
}

interface Entry {
  key: string;
  id: string;
  minute: number;
}

function parseKey(key: string): Entry | null {
  const m = KEY.exec(key);
  return m ? { key, id: m[2], minute: TOP - Number(m[1]) } : null;
}

/** The last millisecond of a minute: the latest a key of that minute can have been written. */
function minuteEnd(minute: number): number {
  return minute * MINUTE + MINUTE - 1;
}

/** An error's name for a log line, never its message (it can carry a URL). */
function kind(err: unknown): string {
  try {
    return err instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(err.name) ? err.name : typeof err;
  } catch {
    return 'unknown';
  }
}

/** A log that cannot throw. */
function safeLog(log: ((msg: string) => void) | undefined): (msg: string) => void {
  return (msg) => {
    try {
      log?.(msg);
    } catch {
      /* nothing more to do */
    }
  };
}

/**
 * The request side's store (netlify/functions/api.mjs): `touch` with `answered`
 * starts the one write for that answer, and the handler waits for it with
 * `settle()` before it answers (Netlify may freeze the function once it has
 * answered). Everything else is the digest's (runDigest), so the rest of the
 * interface is empty here. With no store (email off), nothing is recorded.
 */
export class BlobsActivityStore implements ActivityStore {
  private pending: Promise<void>[] = [];
  private readonly log: (msg: string) => void;
  private readonly settleMs: number;

  constructor(
    private readonly blobs: (() => BlobStore) | null,
    opts: { log?: (msg: string) => void; settleMs?: number } = {},
  ) {
    this.log = safeLog(opts.log);
    this.settleMs = opts.settleMs ?? SETTLE_MS;
  }

  touch(id: string, streak: number, now: number, answered = false): void {
    if (!this.blobs || !answered || !ID.test(id) || !Number.isFinite(now)) return;
    this.pending.push(this.write(this.blobs, activityKey(id, now), { lastActivity: now, streak }));
  }

  private async write(blobs: () => BlobStore, key: string, value: { lastActivity: number; streak: number }): Promise<void> {
    try {
      await blobs().setJSON(key, value);
    } catch (err) {
      // Best effort: the game goes on, and the player's next answer is recorded.
      this.log(`an answer was not recorded (${kind(err)})`);
    }
  }

  /** Waits for this request's writes, at most `settleMs`. It does not reject. */
  async settle(): Promise<void> {
    const pending = this.pending;
    this.pending = [];
    if (pending.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.settleMs);
      timer.unref?.();
    });
    await Promise.race([Promise.all(pending), limit]);
    clearTimeout(timer);
  }

  idleUnnotified(): Activity[] {
    return [];
  }

  markEmailed(): void {}

  lastDigestAt(): number | null {
    return null;
  }

  setLastDigestAt(): void {}

  flush(): void {}

  all(): Activity[] {
    return [];
  }
}

/** The players one run sees, in the order the hub's store keeps them, and what it marks emailed. */
class DigestSnapshot extends MemoryActivityStore {
  readonly emailed: string[] = [];

  constructor(players: Activity[], last: number | null) {
    super();
    for (const a of players) this.put(a);
    this.lastDigest = last;
  }

  override markEmailed(id: string, lastActivity?: number): void {
    const a = this.map.get(id);
    if (a && (lastActivity === undefined || a.lastActivity === lastActivity)) this.emailed.push(id);
    super.markEmailed(id, lastActivity);
  }
}

interface DigestRecord {
  /** The record's ETag, or null when there is no record yet. */
  etag: string | null;
  exists: boolean;
  lastDigestAt: number | null;
  /** After a digest that was sent: every player whose newest key is of this minute or before was in it. */
  sentThrough: number | null;
}

function finite(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
}

async function readRecord(blobs: BlobStore): Promise<DigestRecord> {
  const got = await blobs.getWithMetadata(DIGEST_KEY, { type: 'json' });
  if (!got) return { etag: null, exists: false, lastDigestAt: null, sentThrough: null };
  const data = (typeof got.data === 'object' && got.data !== null ? got.data : {}) as Record<string, unknown>;
  let etag = got.etag ?? null;
  // Netlify answers a read with the ETag; a store that does not (Netlify's local dev server) lists it.
  if (etag === null) {
    for await (const page of blobs.list({ prefix: DIGEST_KEY, paginate: true })) {
      etag = page.blobs.find((b) => b.key === DIGEST_KEY)?.etag ?? etag;
    }
  }
  return { etag, exists: true, lastDigestAt: finite(data.lastDigestAt), sentThrough: finite(data.sentThrough) };
}

/** Runs `fn` on each item, at most `limit` at a time; resolves when all have settled. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}

export interface StorePlan {
  /** The newest key of each player kept, the newest first; at most MAX_ENTRIES. */
  current: Entry[];
  /** Keys to delete: a player's older keys, keys past the day, players over the cap, players already sent. */
  drop: string[];
}

/** What the listing says, before any value is read. */
export function planStore(keys: string[], at: number, sentThrough: number | null, keepMs = KEEP_MS, maxEntries = MAX_ENTRIES): StorePlan {
  const entries = keys.map(parseKey).filter((e): e is Entry => e !== null);
  entries.sort((a, b) => b.minute - a.minute || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const seen = new Set<string>();
  const current: Entry[] = [];
  const drop: string[] = [];
  for (const e of entries) {
    const stale = seen.has(e.id);
    seen.add(e.id);
    if (stale || at - minuteEnd(e.minute) > keepMs || (sentThrough !== null && e.minute <= sentThrough) || current.length >= maxEntries) {
      drop.push(e.key);
    } else {
      current.push(e);
    }
  }
  return { current, drop };
}

export interface DigestDeps {
  blobs: BlobStore;
  emailer: Emailer;
  idleMs: number;
  now: number;
  log?: (msg: string) => void;
  limits?: Partial<SweepLimits>;
}

/** Emailer that first claims the digest in the store; when another run has claimed it, it sends nothing. */
class ClaimingEmailer implements Emailer {
  readonly enabled: boolean;
  lost = false;
  etag: string | null = null;

  constructor(
    private readonly inner: Emailer,
    private readonly claim: () => Promise<string | null>,
  ) {
    this.enabled = inner.enabled;
  }

  async send(subject: string, text: string): Promise<void> {
    const etag = await this.claim();
    if (etag === null) {
      this.lost = true;
      throw new Error('another run claimed this digest');
    }
    this.etag = etag;
    await this.inner.send(subject, text);
  }
}

/**
 * One scheduled run: reads the store and sends the digest with the hub's
 * `sendDigest` (at most one every 15 minutes, only players who answered, at
 * most 20 lines, then how many more). A digest that was sent drops its players
 * (its record's `sentThrough`, then their keys); a send that fails keeps them
 * for the next digest, 15 minutes on. Then it deletes what the store no longer
 * needs, at most `limits.deletes` keys. It does not reject. Returns the number
 * of players in the digest it sent.
 */
export async function runDigest(deps: DigestDeps): Promise<number> {
  const log = safeLog(deps.log);
  const limits = { ...LIMITS, ...deps.limits };
  try {
    if (!deps.emailer.enabled) return 0;
    if (!Number.isFinite(deps.idleMs) || deps.idleMs < 0) {
      log('idle digest: IDLE_MINUTES is not a number of minutes; nothing sent');
      return 0;
    }
    const { blobs, idleMs } = deps;
    const at = Math.floor(deps.now / MINUTE) * MINUTE;
    const record = await readRecord(blobs);

    const keys: string[] = [];
    let complete = true;
    let pages = 0;
    for await (const page of blobs.list({ prefix: PREFIX, paginate: true })) {
      if (pages === limits.listPages) {
        complete = false;
        break;
      }
      pages++;
      for (const b of page.blobs) keys.push(b.key);
    }
    const plan = planStore(keys, at, record.sentThrough);

    // Idle for sure: written no later than idleMs before `at` (the newest key of the minute is the player's last).
    const idleThrough = Math.floor((at - idleMs + 1) / MINUTE) - 1;
    const idle = plan.current.filter((e) => e.minute <= idleThrough).sort((a, b) => a.minute - b.minute || (a.key < b.key ? -1 : 1));
    // The lines show the longest idle (to the minute: within one minute, by key), so only they are read; the
    // others count by their key alone. A value that is not the game's is dropped, and the next player read instead.
    const exact = new Map<string, { lastActivity: number; streak: number }>();
    const corrupt = new Set<string>();
    let reads = 0;
    for (let i = 0; i < idle.length && exact.size < DIGEST_LINES; ) {
      const batch = idle.slice(i, i + DIGEST_LINES - exact.size);
      i += batch.length;
      reads += batch.length;
      if (reads > 2 * DIGEST_LINES) {
        log('idle digest: too many players could not be read; nothing sent');
        return 0;
      }
      const got = await Promise.all(batch.map((e) => blobs.getWithMetadata(e.key, { type: 'json' })));
      for (const [j, e] of batch.entries()) {
        const g = got[j];
        if (!g) {
          log('idle digest: the store changed during the run; the next run sends');
          return 0;
        }
        const v = (typeof g.data === 'object' && g.data !== null ? g.data : {}) as Record<string, unknown>;
        const lastActivity = finite(v.lastActivity);
        const streak = finite(v.streak);
        if (lastActivity !== null && streak !== null && Math.floor(lastActivity / MINUTE) === e.minute) {
          exact.set(e.key, { lastActivity, streak });
        } else {
          corrupt.add(e.key);
        }
      }
    }
    const players = plan.current
      .filter((e) => !corrupt.has(e.key))
      .map((e) => {
        const v = exact.get(e.key);
        // A key not read counts as written at the end of its minute, so it is idle only if idle for sure.
        const a: Activity = { id: e.id, lastActivity: v ? v.lastActivity : minuteEnd(e.minute), streak: v ? v.streak : 0, emailed: false, answered: true };
        return { a, read: v !== undefined };
      })
      .sort((x, y) => x.a.lastActivity - y.a.lastActivity || Number(y.read) - Number(x.read))
      .map((x) => x.a);
    const snapshot = new DigestSnapshot(players, record.lastDigestAt);
    const keyOf = new Map(plan.current.map((e) => [e.id, e.key]));

    const emailer = new ClaimingEmailer(deps.emailer, async () => {
      // Without the record's ETag no write can be sure to be the only one: send nothing (the players stay).
      if (record.exists && record.etag === null) throw new Error('the digest record has no ETag');
      const value = { lastDigestAt: at, sentThrough: record.sentThrough };
      const res = await blobs.setJSON(DIGEST_KEY, value, record.etag !== null ? { onlyIfMatch: record.etag } : { onlyIfNew: true });
      return res.modified ? (res.etag ?? '') : null;
    });
    const sent = await sendDigest(snapshot, emailer, idleMs, at, (m) => {
      if (!emailer.lost) log(m);
    });
    if (emailer.lost) log('idle digest: another run sent this one');

    const remove: string[] = [];
    if (sent > 0) {
      // Once this is written, the players just sent are in no later digest, whether or not their keys go below.
      try {
        const value = { lastDigestAt: at, sentThrough: complete ? idleThrough : record.sentThrough };
        const res = await blobs.setJSON(DIGEST_KEY, value, emailer.etag ? { onlyIfMatch: emailer.etag } : {});
        if (!res.modified) log('idle digest: the record changed after the send; it was not written');
      } catch (err) {
        log(`idle digest: the record after the send was not written (${kind(err)})`);
      }
      for (const id of snapshot.emailed) {
        const key = keyOf.get(id);
        if (key) remove.push(key);
      }
    }
    remove.push(...corrupt, ...plan.drop);
    let failed = 0;
    await pool(remove.slice(0, limits.deletes), limits.concurrency, async (key) => {
      try {
        await blobs.delete(key);
      } catch {
        failed++;
      }
    });
    if (failed > 0) log(`idle digest: ${failed} key(s) not deleted; the next run tries again`);
    return sent;
  } catch (err) {
    log(`idle digest: the run failed (${kind(err)})`);
    return 0;
  }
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
