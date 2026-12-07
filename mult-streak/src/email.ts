import type { ActivityStore, Activity } from './store.js';

/**
 * Email sending behind an interface so the app runs with no credentials (noop)
 * and tests never hit the network. The real provider uses Resend's HTTP API.
 */
export interface Emailer {
  readonly enabled: boolean;
  send(subject: string, text: string): Promise<void>;
}

/** No-op emailer used when RESEND_API / ADMIN_EMAIL are not configured. */
export class NoopEmailer implements Emailer {
  readonly enabled = false;
  async send(): Promise<void> {
    /* intentionally does nothing */
  }
}

export interface ResendOptions {
  apiKey: string;
  from: string;
  to: string;
  fetchImpl?: typeof fetch;
}

export class ResendEmailer implements Emailer {
  readonly enabled = true;
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly opts: ResendOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async send(subject: string, text: string): Promise<void> {
    const res = await this.fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.opts.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ from: this.opts.from, to: [this.opts.to], subject, text }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Resend API HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
  }
}

/** At most one digest in this time, whatever the traffic. */
export const DIGEST_EVERY_MS = 15 * 60 * 1000;
/** The players a digest lists one by one; beyond them it says how many more. */
export const DIGEST_LINES = 20;

/** One player's line: the short id, the streak, the minutes idle and when last active. */
function describe(a: Activity, now: number): string {
  const mins = Math.round((now - a.lastActivity) / 60000);
  const shortId = a.id.slice(0, 8);
  const note =
    a.streak >= 10
      ? `reached a winning streak of ${a.streak} and is now locked out for 24 hours`
      : `their streak when they stopped was ${a.streak}`;
  return `Anonymous player ${shortId}: ${note}; idle for about ${mins} minute(s); last active ${new Date(a.lastActivity).toISOString()}.`;
}

/** The digest's subject and text: the count first, then at most DIGEST_LINES players, then how many more. */
export function digestText(players: Activity[], now: number): { subject: string; text: string } {
  const n = players.length;
  const who = `${n} player${n === 1 ? '' : 's'}`;
  const lines = [
    `${who} stopped answering multiplication problems since the last digest.`,
    '',
    ...players.slice(0, DIGEST_LINES).map((a) => describe(a, now)),
    ...(n > DIGEST_LINES ? [`and ${n - DIGEST_LINES} more`] : []),
  ];
  return { subject: `${who} stopped playing`, text: lines.join('\n') };
}

/**
 * The idle digest, the only email the app sends. It is sent from one place, the
 * background sweep (startDigests, once a minute; on Netlify, mult-streak-edge's
 * scheduled function, through src/blobs.ts there); a request never sends. It
 * goes at most once every DIGEST_EVERY_MS, counted from the last attempt (or
 * the process's start, startDigests), which the store keeps and writes to its
 * file as soon as the send ends. It lists the players who answered at least
 * one problem and have been idle for `idleMs`; a visitor who only loaded the
 * page is never in one. A digest that was sent drops its players, so a player
 * is in at most one, except one who played again while it was being sent, who
 * stays for the next; a send that fails keeps them all for the next digest. It
 * does not reject. Returns the number of players in the digest it sent.
 */
export async function sendDigest(
  store: ActivityStore,
  emailer: Emailer,
  idleMs: number,
  now: number,
  log: (msg: string) => void = () => {},
): Promise<number> {
  try {
    if (!emailer.enabled) return 0;
    const last = store.lastDigestAt();
    if (last !== null && now >= last && now - last < DIGEST_EVERY_MS) return 0;
    const players = store.idleUnnotified(idleMs, now).filter((a) => a.answered);
    if (players.length === 0) return 0;
    // The interval starts before the send, so a sweep that runs while this one waits on the provider sends nothing.
    store.setLastDigestAt(now);
    const { subject, text } = digestText(players, now);
    try {
      await emailer.send(subject, text);
    } catch (err) {
      store.flush();
      log(`idle digest of ${players.length} player(s) failed: ${String(err).slice(0, 160)}`);
      return 0;
    }
    for (const a of players) store.markEmailed(a.id, a.lastActivity);
    // At once, not in the store's few seconds: a restart then neither sends these players again nor sends early.
    store.flush();
    return players.length;
  } catch (err) {
    try {
      log(`idle digest failed: ${String(err).slice(0, 160)}`);
    } catch {
      /* nothing more to do */
    }
    return 0;
  }
}

/**
 * Arms the background sweep, the one place that sends the digest: once every
 * `everyMs` (a minute), unref'd, and only when email is on. The start counts as
 * a digest: the first one goes DIGEST_EVERY_MS after it at the earliest, so
 * "at most one every 15 minutes" also holds across a restart or a deploy, which
 * on the hub starts with no file. Returns the timer, or null.
 */
export function startDigests(
  store: ActivityStore,
  emailer: Emailer,
  idleMs: number,
  log: (msg: string) => void = () => {},
  opts: { everyMs?: number; now?: () => number } = {},
): ReturnType<typeof setInterval> | null {
  if (!emailer.enabled) return null;
  const now = opts.now ?? Date.now;
  store.setLastDigestAt(now());
  const timer = setInterval(() => void sendDigest(store, emailer, idleMs, now(), log), opts.everyMs ?? 60_000);
  timer.unref?.();
  return timer;
}
