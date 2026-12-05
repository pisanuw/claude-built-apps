/**
 * A round's matches, one at a time (AC-45, AC-46). A void play is logged and played once more at the end of the
 * round; if it is void again, an entry becomes `rejected` ("stopped by the server's time limit") when:
 * - (i) its bot was running when the thread was killed, in one call of more than 5 s (S3-4), in the second play;
 * - (ii) its own calls took more than 12 s in the first play and again in the second (CR-10);
 * - (iii) in each of the two plays one tick or its load ran past the bound (CR-13).
 * If none holds for either bot, the match stays void and logged, and no one is rejected. Time decides only this.
 */
import type { MatchOutcome } from '../../bot-ladder/src/core/index.ts';
import { TIME_LIMIT_REASON } from './limits.ts';
import type { MatchSpec } from './protocol.ts';
import type { Player, PlayResult } from './runner.ts';
import type { Stop } from './watch.ts';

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
  | { id: string; kind: 'result'; outcome: MatchOutcome; callMs: [number, number]; longestTickMs: [number, number]; wallMs: number; plays: number }
  | { id: string; kind: 'void'; stops: Stop[] }
  | { id: string; kind: 'failed'; message: string };

export interface RoundOutcome {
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
}

/** Which entries of a match void twice are rejected, by the rules above. */
export function rejectedBy(first: Stop, second: Stop): [boolean, boolean] {
  return ([0, 1] as const).map((s) => second.counted[s].single || (first.counted[s].sum && second.counted[s].sum) || (first.counted[s].bound && second.counted[s].bound)) as [boolean, boolean];
}

function describe(stop: Stop): string {
  const who = stop.running === null ? 'between calls' : `side ${stop.running === 0 ? 'A' : 'B'} running`;
  return `${stop.reason} after ${Math.round(stop.wallMs)} ms, ${who}, calls ${Math.round(stop.callMs[0])} and ${Math.round(stop.callMs[1])} ms`;
}

export async function runRound(matches: RoundMatch[], opts: RoundOptions): Promise<RoundOutcome> {
  const log = opts.log ?? (() => {});
  const ends: MatchEnd[] = [];
  const rejected = new Map<string, string>();
  const voids: { m: RoundMatch; stop: Stop }[] = [];
  const playOne = async (m: RoundMatch): Promise<PlayResult | null> => {
    if (opts.beforeMatch && !(await opts.beforeMatch())) return null;
    try {
      return await opts.play(m.match);
    } finally {
      opts.afterMatch?.();
    }
  };
  for (const m of matches) {
    const r = await playOne(m);
    if (r === null) return { ends, rejected, stopped: true };
    if (r.kind === 'void') {
      log(`bot-ladder: match ${m.id} void (${describe(r.stop)}); played again at the end of the round`);
      voids.push({ m, stop: r.stop });
    } else ends.push(endOf(m, r, 1));
  }
  for (const { m, stop } of voids) {
    // An entry rejected earlier in this round plays no more (its matches stay void).
    if (m.entries.some((e) => rejected.has(e))) {
      ends.push({ id: m.id, kind: 'void', stops: [stop] });
      continue;
    }
    const r = await playOne(m);
    if (r === null) return { ends, rejected, stopped: true };
    if (r.kind !== 'void') {
      ends.push(endOf(m, r, 2));
      continue;
    }
    log(`bot-ladder: match ${m.id} void again (${describe(r.stop)})`);
    ends.push({ id: m.id, kind: 'void', stops: [stop, r.stop] });
    rejectedBy(stop, r.stop).forEach((rej, side) => {
      if (!rej) return;
      rejected.set(m.entries[side], TIME_LIMIT_REASON);
      log(`bot-ladder: entry ${m.entries[side]} rejected: ${TIME_LIMIT_REASON}`);
    });
  }
  return { ends, rejected, stopped: false };
}

function endOf(m: RoundMatch, r: Exclude<PlayResult, { kind: 'void' }>, plays: number): MatchEnd {
  if (r.kind === 'failed') return { id: m.id, kind: 'failed', message: r.message };
  return { id: m.id, kind: 'result', outcome: r.outcome, callMs: r.callMs, longestTickMs: r.longestTickMs, wallMs: r.wallMs, plays };
}
