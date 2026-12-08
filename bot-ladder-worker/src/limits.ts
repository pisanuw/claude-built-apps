/**
 * The hub's wall-clock rules (AC-46, CR-10, CR-13), host only: outside `rulesSha256`, since time decides only a
 * void or a rejection and never a result or a replay (AC-42). Beside `bot-ladder/src/core/limits.json`, as AC-46
 * asks, and read from there for `fuelAtLoad`.
 */
import { RULE_LIMITS } from '../../bot-ladder/src/core/index.ts';

export interface TimeRules {
  /** The match's backstop: the worker thread is terminated and the match is void (AC-46). */
  backstopMs: number;
  /** (i), S3-4: the bot running when the worker was killed, in one call longer than this, is counted. */
  singleCallMs: number;
  /** (ii), CR-10: a bot whose own calls summed over the play took longer than this is counted. */
  sumMs: number;
  /**
   * (iii), CR-13 and CR-17: one tick of `onTick` that has used more than this of its own thread's CPU time ends the
   * play at once, and the bot is counted (cpu.ts, D-92).
   */
  tickBoundMs: number;
  /** (iii): a load (the source's evaluation and `onStart`) over this CPU time, the same. */
  loadBoundMs: number;
  /**
   * (iii)'s fallback (CR-17), used only for a play whose thread's CPU time cannot be read while a call runs: the
   * wall clock, raised above what one pause of the 0.5 CPU quota (a period of 100 ms) adds to a legal tick.
   */
  wallTickBoundMs: number;
  wallLoadBoundMs: number;
  /**
   * (iv), CR-19 (D-94): in a play void at the backstop, a bot whose own calls used more than this of its thread's CPU
   * time is counted. Set from the hub's image at 0.5 CPU, between the most a legal bot used in a play and the least
   * each bot of R3b.3-1's pairs used (DECISIONS.md D-94).
   */
  sumCpuBoundMs: number;
  /** (iv)'s fallback where the CPU time cannot be read: the bot's own calls summed on the wall clock (CR-19 (c)). */
  sumWallBoundMs: number;
  /** How often the host reads the thread's clock while a play runs. */
  pollMs: number;
}

/** `tickBoundMs`, CPU time: far above a legal tick (4 ms of CPU or less; AC-59 keeps the largest at 25 ms). */
export const TICK_BOUND_MS = 100;
/** (iv), CR-19: see TimeRules.sumCpuBoundMs and D-94 for the measurements. */
export const SUM_CPU_BOUND_MS = 3_500;
/** The wall-clock fallback: more than two periods of the quota (CR-17's example). */
export const WALL_TICK_BOUND_MS = 250;

export const TIME_RULES: TimeRules = {
  backstopMs: 20_000,
  singleCallMs: 5_000,
  sumMs: 12_000,
  tickBoundMs: TICK_BOUND_MS,
  loadBoundMs: TICK_BOUND_MS * RULE_LIMITS.fuelAtLoad,
  wallTickBoundMs: WALL_TICK_BOUND_MS,
  wallLoadBoundMs: WALL_TICK_BOUND_MS * RULE_LIMITS.fuelAtLoad,
  sumCpuBoundMs: SUM_CPU_BOUND_MS,
  sumWallBoundMs: 8_000,
  pollMs: 5,
};

/** The reason a rejected entry shows (AC-46). */
export const TIME_LIMIT_REASON = "stopped by the server's time limit";
