/**
 * The mount's round queue (AC-45): one round runs at a time in the whole mount, so one match at a time; a round
 * asked for while another runs waits, at most 5 ladders, each once; a sixth is refused as full. The route's answer to
 * it (503 with `Retry-After`) and the admin's request and the scheduler sharing this queue are AC-101, M4 (CR-18).
 */
export const MAX_QUEUED = 5;
export const RETRY_AFTER_S = 600;

export type Asked = 'started' | 'queued' | 'already' | 'full';

export class RoundQueue {
  private running: string | null = null;
  private readonly waiting: { ladderId: string; run: () => Promise<void> }[] = [];
  private idle: Promise<void> = Promise.resolve();
  private settle: (() => void) | null = null;
  private readonly onError: (e: unknown) => void;

  constructor(onError: (e: unknown) => void = (e) => console.error('bot-ladder: a round failed', e)) {
    this.onError = onError;
  }

  /** Asks for a round of `ladderId`: run now, wait in the queue, already there (running or waiting), or refused. */
  ask(ladderId: string, run: () => Promise<void>): Asked {
    if (this.running === ladderId || this.waiting.some((w) => w.ladderId === ladderId)) return 'already';
    if (this.running === null) {
      this.start(ladderId, run);
      return 'started';
    }
    if (this.waiting.length >= MAX_QUEUED) return 'full';
    this.waiting.push({ ladderId, run });
    return 'queued';
  }

  /** The ladder whose round runs, and those waiting, in order. */
  state(): { running: string | null; waiting: string[] } {
    return { running: this.running, waiting: this.waiting.map((w) => w.ladderId) };
  }

  /** Resolves when nothing runs or waits. */
  drained(): Promise<void> {
    return this.idle;
  }

  private start(ladderId: string, run: () => Promise<void>): void {
    if (this.running === null && this.settle === null) this.idle = new Promise((r) => (this.settle = r));
    this.running = ladderId;
    void (async () => {
      try {
        await run();
      } catch (e) {
        this.onError(e);
      }
      this.running = null;
      const next = this.waiting.shift();
      if (next) this.start(next.ladderId, next.run);
      else {
        const s = this.settle;
        this.settle = null;
        s?.();
      }
    })();
  }
}
