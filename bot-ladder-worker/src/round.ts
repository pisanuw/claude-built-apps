/**
 * A round's matches, one at a time (AC-45, AC-46). A void play is logged and played once more at the end of the
 * round; if it is void again, an entry becomes `rejected` ("stopped by the server's time limit") when:
 * - (i) its bot was running when the thread was killed, in one call of more than 5 s (S3-4), in the second play;
 * - (ii) its own calls took more than 12 s in the first play and again in the second (CR-10);
 * - (iii) in each of the two plays one tick or its load ran past the bound (CR-13), on its thread's CPU time (CR-17);
 * - (iv) (CR-19) in a play void at the backstop, its own calls used more than `sumCpuBoundMs` of its thread's CPU time;
 * - (CR-17, CR-19) the mixed case: in each of the two plays it was counted under (ii), (iii) or (iv), whichever held.
 * If none holds for either bot, the match stays void and logged, and no one is rejected. Time decides only this.
 */
import type { MatchOutcome } from '../../bot-ladder/src/core/index.ts';
import { TIME_LIMIT_REASON } from './limits.ts';
import type { MatchSpec } from './protocol.ts';
import type { Player, PlayResult } from './runner.ts';
import type { Side, Stop } from './watch.ts';

export interface RoundMatch {
  id: string;
  /** The two entries, side A and side B. */
  entries: [string, string];
  match: MatchSpec;
}

export interface RoundLog {
  (line: string): void;
}

export type MatchEnd =
  | { id: string; kind: 'result'; outcome: MatchOutcome; callMs: [number, number]; longestTickMs: [number, number]; longestTickCpuMs: [number, number] | null; callCpuMs: [number, number] | null; wallMs: number; plays: number }
  | { id: string; kind: 'void'; stops: Stop[] }
  | { id: string; kind: 'failed'; message: string };

export interface RoundOutcome {
  /**
   * Each match's final end, when the round has no `onEnd`. With an `onEnd` (a ladder's round, M4) the ends are handed
   * to it and not kept: each holds its replay and final state, and a round of 300 would hold them all until its end
   * (CR-21, D-119).
   */
  ends: MatchEnd[];
  /** Entries rejected in this round, each with its reason. */
  rejected: Map<string, string>;
  /** True when the round stopped before its end (the lock was not had for 8 minutes, AC-87). */
  stopped: boolean;
}

export interface RoundOptions {
  play: Player;
  /** Takes the hub's lock for one match, or answers false when it cannot (the round then stops). */
  beforeMatch?: () => Promise<boolean>;
  afterMatch?: () => void;
  log?: RoundLog;
  /**
   * Called with each match's final end, as it comes: a result or failure at once, a void only after its second play
   * (M4: the round records each result as it ends, which is the round's heartbeat, AC-55). Answering false stops the
   * round, which then reads as stopped.
   */
  onEnd?: (end: MatchEnd) => Promise<boolean | void>;
  /** Called when a match's first play has ended, whatever its end, and whether it was void (M4: the round's progress, AC-53). */
  onPlayed?: (id: string, isVoid: boolean) => void;
}

/**
 * Which entries of a match void twice are rejected, by the rules above: (i) in the second play; (ii), (iii) or (iv) in
 * each play, the same rule in both or (CR-17, CR-19) one in each.
 */
export function rejectedBy(first: Stop, second: Stop): [boolean, boolean] {
  const either = (stop: Stop, s: Side) => stop.counted[s].sum || stop.counted[s].bound || stop.counted[s].cpuSum;
  return ([0, 1] as const).map((s) => second.counted[s].single || (either(first, s) && either(second, s))) as [boolean, boolean];
}

function describe(stop: Stop): string {
  const who = stop.running === null ? 'between calls' : `side ${stop.running === 0 ? 'A' : 'B'} running`;
  const cpu = stop.runningCpuMs === null ? '' : `, ${Math.round(stop.runningCpuMs)} ms of CPU`;
  const sums = stop.cpuMs === null ? '' : `, ${Math.round(stop.cpuMs[0])} and ${Math.round(stop.cpuMs[1])} ms of CPU`;
  return `${stop.reason} after ${Math.round(stop.wallMs)} ms, ${who}${cpu}, calls ${Math.round(stop.callMs[0])} and ${Math.round(stop.callMs[1])} ms${sums} (bound on the ${stop.clock === 'cpu' ? 'thread\'s CPU time' : 'wall clock'})`;
}

export async function runRound(matches: RoundMatch[], opts: RoundOptions): Promise<RoundOutcome> {
  const log = opts.log ?? (() => {});
  const ends: MatchEnd[] = [];
  const rejected = new Map<string, string>();
  const voids: { m: RoundMatch; stop: Stop }[] = [];
  // R3b.F1-2 (D-93): which clock each play's time bound read, for the round's last log line.
  const clocks = { cpu: 0, wall: 0 };
  const playOne = async (m: RoundMatch): Promise<PlayResult | null> => {
    if (opts.beforeMatch && !(await opts.beforeMatch())) return null;
    try {
      const r = await opts.play(m.match);
      if (r.kind === 'done') clocks[r.clock]++;
      else if (r.kind === 'void') clocks[r.stop.clock]++;
      return r;
    } finally {
      opts.afterMatch?.();
    }
  };
  // Each final end is handed to onEnd, or kept when there is none (never both); false from onEnd stops the round.
  const end = async (e: MatchEnd): Promise<boolean> => {
    if (!opts.onEnd) {
      ends.push(e);
      return true;
    }
    return (await opts.onEnd(e)) !== false;
  };
  for (const m of matches) {
    const r = await playOne(m);
    if (r === null) return { ends, rejected, stopped: true };
    opts.onPlayed?.(m.id, r.kind === 'void');
    if (r.kind === 'void') {
      log(`bot-ladder: match ${m.id} void (${describe(r.stop)}); played again at the end of the round`);
      voids.push({ m, stop: r.stop });
    } else if (!(await end(endOf(m, r, 1)))) return { ends, rejected, stopped: true };
  }
  for (const { m, stop } of voids) {
    // An entry rejected earlier in this round plays no more (its matches stay void).
    if (m.entries.some((e) => rejected.has(e))) {
      if (!(await end({ id: m.id, kind: 'void', stops: [stop] }))) return { ends, rejected, stopped: true };
      continue;
    }
    const r = await playOne(m);
    if (r === null) return { ends, rejected, stopped: true };
    if (r.kind !== 'void') {
      if (!(await end(endOf(m, r, 2)))) return { ends, rejected, stopped: true };
      continue;
    }
    log(`bot-ladder: match ${m.id} void again (${describe(r.stop)})`);
    rejectedBy(stop, r.stop).forEach((rej, side) => {
      if (!rej) return;
      rejected.set(m.entries[side], TIME_LIMIT_REASON);
      log(`bot-ladder: entry ${m.entries[side]} rejected: ${TIME_LIMIT_REASON}`);
    });
    if (!(await end({ id: m.id, kind: 'void', stops: [stop, r.stop] }))) return { ends, rejected, stopped: true };
  }
  log(`bot-ladder: round of ${matches.length} matches played; the time bound read the thread's CPU time in ${clocks.cpu} plays and the wall clock in ${clocks.wall}`);
  return { ends, rejected, stopped: false };
}

function endOf(m: RoundMatch, r: Exclude<PlayResult, { kind: 'void' }>, plays: number): MatchEnd {
  if (r.kind === 'failed') return { id: m.id, kind: 'failed', message: r.message };
  return { id: m.id, kind: 'result', outcome: r.outcome, callMs: r.callMs, longestTickMs: r.longestTickMs, longestTickCpuMs: r.longestTickCpuMs, callCpuMs: r.callCpuMs, wallMs: r.wallMs, plays };
}
