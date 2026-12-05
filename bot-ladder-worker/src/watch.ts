/**
 * The host's watch over one play (AC-46): it hears when each bot call starts and ends, and says when the play must
 * stop. The rules are a pure function of the call times, so tests drive it with a clock of their own (stub plays,
 * as AC-46 asks) and the runner with the real one.
 *
 * - (iii) CR-13: a tick that has run past `tickBoundMs`, or a load past `loadBoundMs`, stops the play at once; the
 *   bot whose call was running is the only one counted for (iii).
 * - The backstop: the play stops at `backstopMs`.
 * - When it stops, for each bot: (i) its call was running and had run more than `singleCallMs`; (ii) its own calls,
 *   summed over the play (the running one too), took more than `sumMs`.
 */
import type { TimeRules } from './limits.ts';

export type Side = 0 | 1;
export type CallKind = 'load' | 'tick';

export interface Counted {
  /** (i): the running bot, in one call longer than `singleCallMs`. */
  single: boolean;
  /** (ii): its calls summed over the play took longer than `sumMs`. */
  sum: boolean;
  /** (iii): its tick or load ran past the bound. */
  bound: boolean;
}

export interface Stop {
  reason: 'backstop' | 'tick-bound' | 'load-bound';
  /** The bot whose call was running, or null between calls. */
  running: Side | null;
  counted: [Counted, Counted];
  /** Each bot's own call time, summed, in ms. */
  callMs: [number, number];
  /** How long the running call had run when the play stopped (0 between calls). */
  runningMs: number;
  wallMs: number;
}

export class Watch {
  private started = 0;
  private running: Side | null = null;
  private kind: CallKind = 'tick';
  private callStart = 0;
  private readonly sums: [number, number] = [0, 0];
  /** The longest call of each bot, in ms (AC-59 records the largest tick). */
  readonly longest: [number, number] = [0, 0];
  private readonly rules: TimeRules;

  constructor(rules: TimeRules) {
    this.rules = rules;
  }

  start(now: number): void {
    this.started = now;
  }

  callStarted(side: Side, kind: CallKind, now: number): void {
    this.running = side;
    this.kind = kind;
    this.callStart = now;
  }

  callEnded(side: Side, now: number): void {
    const ms = now - this.callStart;
    this.sums[side] += ms;
    if (this.kind === 'tick' && ms > this.longest[side]) this.longest[side] = ms;
    this.running = null;
  }

  /**
   * The state as the thread's shared clock shows it (the runner's way; a stub play calls `callStarted` and
   * `callEnded` instead): the running call, if any, and the finished calls' sums and longest ticks.
   */
  observe(running: Side | null, kind: CallKind, callStart: number, sums: [number, number], longest: [number, number]): void {
    this.running = running;
    this.kind = kind;
    this.callStart = callStart;
    this.sums[0] = sums[0];
    this.sums[1] = sums[1];
    this.longest[0] = longest[0];
    this.longest[1] = longest[1];
  }

  /** Each bot's call time so far, with the running call's time up to `now`. */
  callMs(now: number): [number, number] {
    const out: [number, number] = [this.sums[0], this.sums[1]];
    if (this.running !== null) out[this.running] += now - this.callStart;
    return out;
  }

  /** When the play must stop at `now`, why and who is counted; otherwise null. */
  check(now: number): Stop | null {
    const r = this.rules;
    const elapsed = this.running === null ? 0 : now - this.callStart;
    let reason: Stop['reason'] | null = null;
    if (this.running !== null && this.kind === 'tick' && elapsed > r.tickBoundMs) reason = 'tick-bound';
    else if (this.running !== null && this.kind === 'load' && elapsed > r.loadBoundMs) reason = 'load-bound';
    else if (now - this.started >= r.backstopMs) reason = 'backstop';
    if (reason === null) return null;
    const callMs = this.callMs(now);
    const counted = ([0, 1] as const).map((side) => ({
      single: this.running === side && elapsed > r.singleCallMs,
      sum: callMs[side] > r.sumMs,
      bound: reason !== 'backstop' && this.running === side,
    })) as [Counted, Counted];
    return { reason, running: this.running, counted, callMs, runningMs: elapsed, wallMs: now - this.started };
  }

  /**
   * The earliest time after `now` at which `check` could stop the play if nothing else happens: the bound of the
   * running call, or the backstop. A stub play advances its clock to it.
   */
  nextDeadline(now: number): number {
    const backstop = this.started + this.rules.backstopMs;
    if (this.running === null) return backstop;
    const bound = this.callStart + (this.kind === 'tick' ? this.rules.tickBoundMs : this.rules.loadBoundMs) + 1e-6;
    return Math.max(now, Math.min(backstop, bound));
  }
}
