/**
 * The hub's heavy-job lock, as a round takes it (AC-87). The lock (`HeavyJobs` in backend-hub/src/hub.ts) does not
 * queue: a Tagging Doctor `POST` is answered busy, with `Retry-After: 60`, while it is held, and Heard-As Check's
 * self-test retries after 5 seconds. So a round takes it for one match at a time, and before each match waits until:
 * - 2 minutes have passed since the hub started (a capture's self-test runs then);
 * - 6 seconds have passed since its last match ended (longer than the self-test's retry of 5 seconds);
 * - 65 seconds have passed since Tagging Doctor was last answered busy (its `Retry-After` of 60, and 5 more).
 * When it cannot get the lock for 8 minutes, the round stops; AC-55 reads it as failed.
 */
export interface HeavyLockLike {
  acquire(owner: string): Promise<{ ok: true; release: () => void } | { ok: false; reason: string }>;
  holder(): string | null;
  /** When Tagging Doctor was last answered busy (ms since the epoch), or null. */
  checkerBusyAt?(): number | null;
  /** When the hub started (ms since the epoch). */
  readonly startedAt?: number;
}

export const LOCK_OWNER = 'bot-ladder';
export const AFTER_START_MS = 120_000;
export const AFTER_MATCH_MS = 6_000;
export const AFTER_BUSY_MS = 65_000;
export const GIVE_UP_MS = 8 * 60_000;
export const RETRY_MS = 1_000;

export interface Clock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export const REAL_CLOCK: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export class MatchLock {
  private release: (() => void) | null = null;
  private lastEnd: number | null = null;
  private readonly lock: HeavyLockLike;
  private readonly clock: Clock;

  constructor(lock: HeavyLockLike, clock: Clock = REAL_CLOCK) {
    this.lock = lock;
    this.clock = clock;
  }

  /** The earliest time a match may start, by the three waits. */
  notBefore(): number {
    const starts = [
      (this.lock.startedAt ?? 0) + AFTER_START_MS,
      this.lastEnd === null ? 0 : this.lastEnd + AFTER_MATCH_MS,
    ];
    const busy = this.lock.checkerBusyAt?.() ?? null;
    if (busy !== null) starts.push(busy + AFTER_BUSY_MS);
    return Math.max(...starts);
  }

  /**
   * Takes the lock for one match; false after 8 minutes without it, counted from `from` when given (the round's last
   * heartbeat, S3-7, R4.1-7), otherwise from now. The runner's own rests pending at the call (after the hub's start,
   * after the last match, after a busy answer) are always waited out and the lock asked for at least once: it gives
   * up only when the lock was refused, or its rests moved on, past the deadline (R4.2-2, D-122).
   */
  async take(from?: number): Promise<boolean> {
    const deadline = Math.max((from ?? this.clock.now()) + GIVE_UP_MS, this.notBefore());
    for (;;) {
      const now = this.clock.now();
      const wait = this.notBefore() - now;
      if (wait <= 0) {
        const got = await this.lock.acquire(LOCK_OWNER);
        // A busy answer to Tagging Doctor may have come while the lock was asked for: wait again if so.
        if (got.ok && this.notBefore() <= this.clock.now()) {
          this.release = got.release;
          return true;
        }
        if (got.ok) got.release();
      }
      const left = deadline - this.clock.now();
      if (left <= 0) return false;
      await this.clock.sleep(Math.min(Math.max(wait, RETRY_MS), left));
    }
  }

  /** Frees the lock after a match; the next match waits 6 seconds from now. */
  free(): void {
    this.release?.();
    this.release = null;
    this.lastEnd = this.clock.now();
  }
}
