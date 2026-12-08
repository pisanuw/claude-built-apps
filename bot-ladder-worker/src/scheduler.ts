/**
 * The scheduler (AC-57, AC-86): a timer inside the mount that looks at every ladder now and then and queues a round
 * for each that is due, within the day's budget, in the budget's order (plan.ts). It asks through the same queue as
 * the admin's route (AC-101), so a ladder queued by one is not queued again by the other. Every round runs on the
 * hub's runner key; with no key it does nothing and says so once.
 */
import { LIMITS } from '../../bot-ladder/src/core/index.ts';
import type { Db } from './db.ts';
import { ANCHORS, chooseLadders, roundSize, type DueRow } from './plan.ts';

export const SCHEDULE_FIRST_MS = 5 * 60_000;
export const SCHEDULE_EVERY_MS = 15 * 60_000;

export type AskAnswer = 'started' | 'queued' | 'already' | 'full' | 'unavailable';

export interface SchedulerOptions {
  db: Db | null;
  key: string | null;
  now: () => number;
  /** Asks the mount's queue for a round of a ladder, as the scheduler (the admin's route asks the same queue). */
  ask: (ladderId: string, size: number) => AskAnswer;
  /**
   * The rounds queued or running on the hub, with the matches each has still to play (they count against the day's
   * budget, R4.1-1); null for a round whose size is not known yet (an admin's, queued), counted at its ladder's size.
   */
  pending: () => { ladderId: string; left: number | null }[];
  /** The ladders whose round is queued or running on the hub now: neither asked again nor counted twice. */
  busy: () => ReadonlySet<string>;
  log: (line: string) => void;
  budget?: number;
  /**
   * The plays the hub itself started in this UTC day, first plays and the replays of voids (TR4-1, TR4-4). The day's
   * spending is the larger of it and the database's count of match rows, which a person can lower by deleting a
   * class ladder or a bot (their matches go by cascade).
   */
  playedToday?: () => number;
}

/** The hub's own count of the plays it starts, by UTC day (TR4-1): kept in memory, so it starts again at a restart. */
export class PlayCount {
  private day = -1;
  private n = 0;
  private readonly now: () => number;
  constructor(now: () => number) {
    this.now = now;
  }
  private roll(): void {
    const day = Math.floor(this.now() / 86_400_000);
    if (day !== this.day) {
      this.day = day;
      this.n = 0;
    }
  }
  add(): void {
    this.roll();
    this.n++;
  }
  today(): number {
    this.roll();
    return this.n;
  }
}

const DUE_KINDS = new Set(['public', 'class']);

/** The rows of `due_ladders_with_key`, checked; a row of another shape is left out. */
export function readDue(list: unknown[]): DueRow[] {
  const out: DueRow[] = [];
  for (const v of list) {
    const r = v as Record<string, unknown>;
    if (!r || typeof r !== 'object' || typeof r.ladder_id !== 'string' || !DUE_KINDS.has(r.kind as string)) continue;
    const time = (k: string) => (typeof r[k] === 'string' && Number.isFinite(Date.parse(r[k] as string)) ? (r[k] as string) : null);
    const status = r.last_round_status;
    out.push({
      ladder_id: r.ladder_id,
      kind: r.kind as DueRow['kind'],
      non_house_entries: Number(r.non_house_entries) || 0,
      last_change: time('last_change'),
      last_round: time('last_round'),
      day_matches: Number(r.day_matches) || 0,
      last_round_status: status === 'running' || status === 'done' || status === 'failed' ? status : null,
    });
  }
  return out;
}

export class Scheduler {
  private readonly o: SchedulerOptions;
  private said = new Set<string>();
  private running = false;

  constructor(o: SchedulerOptions) {
    this.o = o;
  }

  private once(line: string): void {
    if (this.said.has(line)) return;
    this.said.add(line);
    this.o.log(line);
  }

  /** One look at the ladders; returns the ladders it asked for and the queue's answers. */
  async tick(): Promise<{ ladderId: string; answer: AskAnswer }[]> {
    const { db, key } = this.o;
    if (!key || !db) {
      this.once('bot-ladder: the scheduler has no runner key (BOT_LADDER_RUNNER_KEY) or no database; it runs no round');
      return [];
    }
    if (this.running) return [];
    this.running = true;
    try {
      let rows: DueRow[];
      try {
        rows = readDue(await db.dueLadders(key));
      } catch (e) {
        // Until the owner presses "Authorize the runner", the key is refused: said once, not every look.
        this.once(`bot-ladder: the scheduler could not read the ladders (${e instanceof Error ? e.message : String(e)})`);
        return [];
      }
      const busy = this.o.busy();
      // Today's spending: every ladder's rows (the busy ones' too), or the hub's own count of its plays when that is
      // larger (TR4-1: rows go with a deleted ladder or bot); plus what the queued and running rounds have still to play.
      const rowsSpent = rows.reduce((n, r) => n + Math.max(0, r.day_matches), 0);
      const spent = Math.max(rowsSpent, this.o.playedToday?.() ?? 0);
      const sizeOf = (ladderId: string) => {
        const r = rows.find((x) => x.ladder_id === ladderId);
        return r ? roundSize(r.non_house_entries + ANCHORS) : LIMITS.ladder.roundMatchCap;
      };
      const pending = this.o.pending().reduce((n, p) => n + (p.left ?? sizeOf(p.ladderId)), 0);
      const budget = (this.o.budget ?? LIMITS.ladder.dailyMatchBudget) - pending;
      const asked: { ladderId: string; answer: AskAnswer }[] = [];
      for (const { ladderId, size } of chooseLadders(rows.filter((r) => !busy.has(r.ladder_id)), this.o.now(), budget, LIMITS.ladder.roundMatchCap, spent)) {
        const answer = this.o.ask(ladderId, size);
        asked.push({ ladderId, answer });
        if (answer === 'full' || answer === 'unavailable') break;
      }
      return asked;
    } finally {
      this.running = false;
    }
  }
}
