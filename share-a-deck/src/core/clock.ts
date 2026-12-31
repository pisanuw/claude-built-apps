/**
 * The round's clock (AC-4). The time left is the limit minus the running time measured on a monotonic clock
 * (`performance.now` in the page, a fake in the tests), never a count of interval ticks, so a tick that fires late or
 * twice shows the same time. Paused time does not count. The end is reported exactly once.
 */
export type Now = () => number;

export class RoundTimer {
  private runMs = 0;
  private since: number | null = null;
  private done = false;

  constructor(
    readonly limitMs: number,
    private readonly now: Now,
  ) {}

  get running(): boolean {
    return this.since !== null;
  }

  get ended(): boolean {
    return this.done;
  }

  /** Starts, or resumes after a pause. Does nothing once ended. */
  start(): void {
    if (this.done || this.since !== null) return;
    this.since = this.now();
  }

  /** Stops the count; the time left stays as it is until `start` again. */
  pause(): void {
    if (this.since === null) return;
    this.runMs += Math.max(0, this.now() - this.since);
    this.since = null;
  }

  elapsedMs(): number {
    return this.runMs + (this.since === null ? 0 : Math.max(0, this.now() - this.since));
  }

  leftMs(): number {
    return Math.max(0, this.limitMs - this.elapsedMs());
  }

  /** Whole seconds left, rounded up, as the page shows them. */
  leftSeconds(): number {
    return Math.ceil(this.leftMs() / 1000);
  }

  /** Call on every tick: true exactly once, on the first tick at or after the limit. */
  checkEnd(): boolean {
    if (this.done || this.leftMs() > 0) return false;
    this.pause();
    this.done = true;
    return true;
  }

  /** Ends early (the deck ran out). */
  stop(): void {
    this.pause();
    this.done = true;
  }
}
