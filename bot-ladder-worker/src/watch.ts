/**
 * The host's watch over one play (AC-46): it hears when each bot call starts and ends, and says when the play must
 * stop. The rules are a pure function of the call times, so tests drive it with clocks of their own (stub plays,
 * as AC-46 asks) and the runner with the real ones.
 *
 * - (iii) CR-13, CR-17: a tick that has used more than `tickBoundMs` of its thread's CPU time, or a load more than
 *   `loadBoundMs`, stops the play at once; the bot whose call was running is the only one counted for (iii). Where
 *   the thread's CPU time cannot be read, the bound is on the wall clock at `wallTickBoundMs` and `wallLoadBoundMs`
 *   (`useClock('wall')`, D-92).
 * - The backstop: the play stops at `backstopMs` of wall time.
 * - When it stops, for each bot: (i) its call was running and had run more than `singleCallMs` of wall time; (ii)
 *   its own calls, summed over the play (the running one too), took more than `sumMs` of wall time.
 */
import type { TimeRules } from './limits.ts';

export type Side = 0 | 1;
export type CallKind = 'load' | 'tick';
/** What (iii)'s bound is read on: the thread's CPU time (CR-17), or the wall clock as the fallback. */
export type BoundClock = 'cpu' | 'wall';

export interface Counted {
  /** (i): the running bot, in one call longer than `singleCallMs`. */
  single: boolean;
  /** (ii): its calls summed over the play took longer than `sumMs`. */
  sum: boolean;
  /** (iii): its tick or load ran past the bound. */
  bound: boolean;
  /** (iv), CR-19: at the backstop, its own calls had used more than `sumCpuBoundMs` of its thread's CPU time (`sumWallBoundMs` of wall time on the fallback). */
  cpuSum: boolean;
}

export interface Stop {
  reason: 'backstop' | 'tick-bound' | 'load-bound';
  /** The bot whose call was running, or null between calls. */
  running: Side | null;
  counted: [Counted, Counted];
  /** Each bot's own call time, summed, in ms of wall time. */
  callMs: [number, number];
  /** How long the running call had run when the play stopped, wall time (0 between calls). */
  runningMs: number;
  /** The running call's CPU time when the play stopped (null on the wall clock, or when it could not be read). */
  runningCpuMs: number | null;
  /** What (iii)'s bound was read on in this play. */
  clock: BoundClock;
  /** Each bot's own calls in its thread's CPU time, the running one too when it could be read (null on the wall clock). */
  cpuMs: [number, number] | null;
  wallMs: number;
}

export class Watch {
  private started = 0;
  private running: Side | null = null;
  private kind: CallKind = 'tick';
  private callStart = 0;
  private cpuStart = 0;
  private clock: BoundClock = 'cpu';
  private readonly sums: [number, number] = [0, 0];
  private readonly cpuSums: [number, number] = [0, 0];
  /** The longest tick of each bot, in ms of wall time (AC-59 records it beside the CPU time, for information). */
  readonly longest: [number, number] = [0, 0];
  /** The longest tick of each bot, in ms of its thread's CPU time (AC-59, AC-99 (g), CR-17). */
  readonly longestCpu: [number, number] = [0, 0];
  private readonly rules: TimeRules;

  constructor(rules: TimeRules) {
    this.rules = rules;
  }

  start(now: number): void {
    this.started = now;
  }

  /** Each bot's own calls so far in its thread's CPU time (CR-19), finished calls only. */
  get cpuCallMs(): [number, number] {
    return [this.cpuSums[0], this.cpuSums[1]];
  }

  /** The clock (iii)'s bound is read on for this play (the runner sets 'wall' when the CPU time cannot be read). */
  useClock(clock: BoundClock): void {
    this.clock = clock;
  }

  get boundClock(): BoundClock {
    return this.clock;
  }

  callStarted(side: Side, kind: CallKind, now: number, cpu: number): void {
    this.running = side;
    this.kind = kind;
    this.callStart = now;
    this.cpuStart = cpu;
  }

  callEnded(side: Side, now: number, cpu: number): void {
    const ms = now - this.callStart;
    this.sums[side] += ms;
    const cpuMs = cpu - this.cpuStart;
    if (cpuMs >= 0) this.cpuSums[side] += cpuMs;
    if (this.kind === 'tick') {
      if (ms > this.longest[side]) this.longest[side] = ms;
      if (cpuMs > this.longestCpu[side]) this.longestCpu[side] = cpuMs;
    }
    this.running = null;
  }

  /**
   * The state as the thread's shared clock shows it (the runner's way; a stub play calls `callStarted` and
   * `callEnded` instead): the running call, if any, and the finished calls' sums and longest ticks.
   */
  observe(running: Side | null, kind: CallKind, callStart: number, sums: [number, number], longest: [number, number], cpuStart: number, longestCpu: [number, number], cpuSums: [number, number] = [0, 0]): void {
    this.cpuSums[0] = cpuSums[0];
    this.cpuSums[1] = cpuSums[1];
    this.running = running;
    this.kind = kind;
    this.callStart = callStart;
    this.cpuStart = cpuStart;
    this.sums[0] = sums[0];
    this.sums[1] = sums[1];
    this.longest[0] = longest[0];
    this.longest[1] = longest[1];
    this.longestCpu[0] = longestCpu[0];
    this.longestCpu[1] = longestCpu[1];
  }

  /** Each bot's call time so far, with the running call's time up to `now`. */
  callMs(now: number): [number, number] {
    const out: [number, number] = [this.sums[0], this.sums[1]];
    if (this.running !== null) out[this.running] += now - this.callStart;
    return out;
  }

  private bounds(): [number, number] {
    const r = this.rules;
    return this.clock === 'cpu' ? [r.tickBoundMs, r.loadBoundMs] : [r.wallTickBoundMs, r.wallLoadBoundMs];
  }

  /**
   * When the play must stop at `now`, why and who is counted; otherwise null. `cpu` is the running thread's CPU time
   * now, or null when it could not be read: then (iii) is not checked at this poll (the backstop still is).
   */
  check(now: number, cpu: number | null): Stop | null {
    const r = this.rules;
    const elapsed = this.running === null ? 0 : now - this.callStart;
    const cpuMs = this.running === null || this.clock === 'wall' || cpu === null ? null : cpu - this.cpuStart;
    const boundMs = this.clock === 'wall' ? elapsed : (cpuMs ?? 0);
    const [tickBound, loadBound] = this.bounds();
    let reason: Stop['reason'] | null = null;
    if (this.running !== null && this.kind === 'tick' && boundMs > tickBound) reason = 'tick-bound';
    else if (this.running !== null && this.kind === 'load' && boundMs > loadBound) reason = 'load-bound';
    else if (now - this.started >= r.backstopMs) reason = 'backstop';
    if (reason === null) return null;
    const callMs = this.callMs(now);
    // CR-19 (D-94): each bot's own CPU time, with the running call's when the host could read it.
    const cpuOf = this.clock === 'cpu' ? (([0, 1] as const).map((side) => this.cpuSums[side] + (this.running === side && cpuMs !== null && cpuMs > 0 ? cpuMs : 0)) as [number, number]) : null;
    const counted = ([0, 1] as const).map((side) => ({
      single: this.running === side && elapsed > r.singleCallMs,
      sum: callMs[side] > r.sumMs,
      bound: reason !== 'backstop' && this.running === side,
      cpuSum: reason === 'backstop' && (cpuOf === null ? callMs[side] > r.sumWallBoundMs : cpuOf[side] > r.sumCpuBoundMs),
    })) as [Counted, Counted];
    return { reason, running: this.running, counted, callMs, runningMs: elapsed, runningCpuMs: cpuMs, clock: this.clock, cpuMs: cpuOf, wallMs: now - this.started };
  }

  /**
   * The earliest wall time after `now` at which `check` could stop the play if nothing else happens: the bound of
   * the running call, or the backstop. A stub play advances its clock to it; `cpuRate` is the CPU ms the running call
   * uses in each ms of wall time (1 when it is never paused; 0 when it waits, so only the backstop can stop it).
   */
  nextDeadline(now: number, cpuRate = 1): number {
    const backstop = this.started + this.rules.backstopMs;
    if (this.running === null) return backstop;
    const [tickBound, loadBound] = this.bounds();
    const b = (this.kind === 'tick' ? tickBound : loadBound) + 1e-6;
    const bound = this.clock === 'wall' ? this.callStart + b : cpuRate > 0 ? this.callStart + b / cpuRate : Infinity;
    return Math.max(now, Math.min(backstop, bound));
  }
}
