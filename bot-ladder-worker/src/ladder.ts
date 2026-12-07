/**
 * A ladder's round on the hub (AC-50 to AC-57, AC-88): start it with the runner key, plan it, play it one match at a
 * time (round.ts), record each result as it ends, rate it with `rating.ts`, and finish it.
 *
 * - `start_round_with_key` gives the round id and the entries; the plan (plan.ts) comes from them.
 * - Each match with a result is recorded at once with `record_match_with_key`, which is also the round's heartbeat
 *   (AC-55); a replay over 100 KB goes as the mark that says so, with its size (AC-88, CR-20), and the match keeps
 *   its result.
 * - A void match is not recorded (AC-46); a time rejection comes from round.ts.
 * - An entry that forfeited every match it played in the round is rejected with the reason (AC-52).
 * - The ratings: Elo over the round's results in the plan's order (D-102); the games of a rejected entry move no
 *   rating and no count (D-104). `finish_round_with_key` stores them and the counts in one transaction (AC-54).
 * - A round that stops (the lock was not had for 8 minutes, a recording refused) is not finished: it reads as failed
 *   after 10 minutes without a heartbeat, keeps its matches and changes no rating (AC-55).
 */
import { houseBot, rateRound, storedRating, type BotSpec, type RatedGame } from '../../bot-ladder/src/core/index.ts';
import { DbError, type Db, type FinishItem, type MatchRecord } from './db.ts';
import { ANCHORS, planRound, roundSize, type DueRow, type PlannedMatch, type RoundEntry } from './plan.ts';
import { runRound, type MatchEnd, type RoundMatch, type RoundOptions } from './round.ts';
import type { LoadAnswer } from './protocol.ts';
import type { Loader } from './runner.ts';
import { readDue } from './scheduler.ts';

export type RoundStatus = 'queued' | 'running' | 'done' | 'failed' | 'refused';

/** The ratings `finish_round_with_key` takes (0001: "A result is out of range" outside them refuses the whole round). */
export const RATING_MIN = 0;
export const RATING_MAX = 100_000;
/** A round whose last record is this old reads as failed in the database (AC-55), so it plays no more (TR4-4). */
export const ROUND_STALE_MS = 10 * 60_000;

/** A rating as stored, within the range the database takes (TR4-3): Elo has no floor. */
export function ratingToStore(r: number): number {
  return Math.min(RATING_MAX, Math.max(RATING_MIN, storedRating(r)));
}

/** What the admin's progress route reports (AC-53), and the hub keeps for each round it was asked for. */
export interface RoundProgress {
  /** The hub's id for the request (the route finds a round by it or by the round's own id). */
  id: string;
  ladderId: string;
  by: 'admin' | 'scheduler';
  status: RoundStatus;
  /** The database's round id, once `start_round_with_key` has given it. */
  roundId: string | null;
  done: number;
  total: number;
  note: string | null;
  /** Matches whose first play was void and that are still to be played again at the round's end (R4.2-4 (3)). */
  replays?: number;
}

export interface LadderRoundDeps {
  db: Db;
  key: string;
  play: RoundOptions['play'];
  /**
   * Loads one side's bot alone (R4.2-3, D-123): when side A of a match fails to load, whether side B would have
   * loaded decides between A's rated forfeit and no game. Without it, such a match is no game (D-111).
   */
  loads?: Loader;
  /**
   * Takes the hub's lock for one match, or answers false (the round stops). It is given the time of the round's last
   * heartbeat (its start, then each stored record), so that AC-87's 8 minutes count from it (S3-7, R4.1-7).
   */
  beforeMatch?: (lastHeartbeat: number) => Promise<boolean>;
  afterMatch?: RoundOptions['afterMatch'];
  /** The clock the heartbeat is read on (the lock's own); the wall clock when not given. */
  now?: () => number;
  log: (line: string) => void;
  /** Called once the round has its id, or has ended before it got one (the route answers then, AC-53). */
  onStarted?: () => void;
}

/** The reason an entry that forfeited every match of a round shows its owner (AC-52), at most 200 characters. */
export function forfeitReason(causes: ReadonlySet<string>): string {
  return `It forfeited every match of a round (${[...causes].sort().join(', ')}). Enter a new version to play again.`.slice(0, 200);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The entries as the database gave them, checked: an answer that is not this shape stops the round before a match. */
export function readEntries(list: unknown[]): RoundEntry[] {
  return list.map((v, i) => {
    const e = v as Record<string, unknown>;
    const num = (k: string) => {
      const n = Number(e[k]);
      if (!Number.isFinite(n)) throw new Error(`entry ${i}: ${k} is not a number`);
      return n;
    };
    if (!e || typeof e !== 'object' || typeof e.entry_id !== 'string' || !UUID.test(e.entry_id) || typeof e.version_id !== 'string' || !UUID.test(e.version_id)) throw new Error(`entry ${i}: no entry or version id`);
    if (!(e.house_key === null || typeof e.house_key === 'string') || !(e.source === null || typeof e.source === 'string')) throw new Error(`entry ${i}: house_key or source of the wrong kind`);
    return { entry_id: e.entry_id, version_id: e.version_id, rating: num('rating'), wins: num('wins'), draws: num('draws'), losses: num('losses'), rounds: num('rounds'), house_key: e.house_key, source: e.source };
  });
}

/** The bot an entry plays: a house bot by its key, a person's by its source (null when neither can be read). */
export function botOf(e: RoundEntry): BotSpec | null {
  if (e.house_key !== null) {
    const h = houseBot(e.house_key);
    return h ? { name: h.name, source: h.source, house: h.key } : null;
  }
  return e.source === null ? null : { name: `entry ${e.entry_id}`, source: e.source, house: null };
}

/** An entry of the pair that forfeited the match, and why. */
export interface Forfeited {
  who: 'x' | 'y';
  cause: string | null;
}

/**
 * The match's record: its `a` is the pair's `x` (the lower entry id), whichever side it played (D-102). A load error
 * (R4.2-3, D-123, amending D-111):
 * - side B did not load: side A had loaded, so it is B's forfeit, a rated game (D-102);
 * - side A did not load and side B loads alone (`bLoads`): A's forfeit, a rated game;
 * - both did not load: no game, a draw with `forfeit: 'both'`, both tallied as forfeits and neither rated;
 * - side A did not load and whether B loads is not known (no loader, or its load was stopped): no game, only A
 *   tallied (D-111).
 */
export function recordOf(roundId: string, p: PlannedMatch, end: Extract<MatchEnd, { kind: 'result' }>, bLoads?: LoadAnswer | null): { record: MatchRecord; xScore: 0 | 0.5 | 1; forfeited: Forfeited[]; noGame: boolean } {
  const toPair = (side: 'a' | 'b'): 'a' | 'b' => ((side === 'a') === p.xFirst ? 'a' : 'b');
  const base = { round: roundId, aVersion: p.x.version_id, bVersion: p.y.version_id, mapId: p.mapId, seed: p.seed, aSideFirst: p.xFirst };
  const o = end.outcome;
  if (o.kind === 'load-error') {
    const loser = toPair(o.side === 0 ? 'a' : 'b');
    const failed: Forfeited = { who: loser === 'a' ? 'x' : 'y', cause: `did not load: ${o.status}` };
    if (o.side === 0 && bLoads && !bLoads.ok) {
      const other: Forfeited = { who: failed.who === 'x' ? 'y' : 'x', cause: `did not load: ${bLoads.status}` };
      return { record: { ...base, winner: 'draw', ticks: 0, forfeit: 'both', replay: null }, xScore: 0.5, forfeited: [failed, other], noGame: true };
    }
    const record: MatchRecord = { ...base, winner: loser === 'a' ? 'b' : 'a', ticks: 0, forfeit: loser, replay: null };
    return { record, xScore: loser === 'a' ? 0 : 1, forfeited: [failed], noGame: o.side === 0 && !bLoads };
  }
  const r = o.replay.result;
  const winner = r.winner === 'draw' ? 'draw' : toPair(r.winner);
  const forfeit = r.forfeit === null || r.forfeit === 'both' ? r.forfeit : toPair(r.forfeit);
  const cause = r.forfeitReason === 'memory' ? 'out of memory' : r.forfeitReason === 'fuel' ? 'over its time budget' : forfeit !== null ? 'errors' : null;
  const forfeited: Forfeited[] = (forfeit === 'both' ? ['x', 'y'] : forfeit === 'a' ? ['x'] : forfeit === 'b' ? ['y'] : []).map((who) => ({ who: who as 'x' | 'y', cause }));
  return { record: { ...base, winner, ticks: r.ticks, forfeit, replay: o.replay }, xScore: winner === 'a' ? 1 : winner === 'b' ? 0 : 0.5, forfeited, noGame: false };
}

/** The size a ladder's round will have, from `due_ladders_with_key`'s count, for the round's `total` (D-105). */
export function expectedSize(row: DueRow | undefined): number {
  return row ? roundSize(row.non_house_entries + ANCHORS) : 0;
}

/**
 * Plays one ladder's round and updates `progress` as it goes. Never throws: a failure ends in `failed` or `refused`
 * with a note, and is logged.
 */
export async function runLadderRound(progress: RoundProgress, deps: LadderRoundDeps): Promise<void> {
  const { db, key, log } = deps;
  const now = deps.now ?? (() => Date.now());
  const fail = (status: 'failed' | 'refused', note: string) => {
    progress.status = status;
    progress.note = note.slice(0, 300);
    log(`bot-ladder: round of ${progress.ladderId} ${status}: ${note}`);
    deps.onStarted?.();
  };
  progress.status = 'running';
  let started: { round_id: string; entries: unknown[] };
  try {
    const due = readDue(await db.dueLadders(key));
    progress.total = expectedSize(due.find((d) => d.ladder_id === progress.ladderId));
    started = await db.startRound(key, progress.ladderId, progress.total);
  } catch (e) {
    if (e instanceof DbError && e.code === '55006') return fail('refused', 'A round is running for this ladder.');
    if (e instanceof DbError && e.code === 'P0002') return fail('refused', 'No such ladder.');
    return fail('failed', e instanceof Error ? e.message : String(e));
  }
  progress.roundId = started.round_id;
  // The round's heartbeat: set by start_round_with_key, and by each stored record (AC-55).
  let lastHeartbeat = now();
  deps.onStarted?.();
  // Nothing below may leave the round "running" on the hub: a throw ends it as failed (TR4-6 (3)).
  try {
    await playAndFinish();
  } catch (e) {
    fail('failed', `the round stopped on an error (${e instanceof Error ? e.message : String(e)})`);
  }

  async function playAndFinish(): Promise<void> {
    let entries: RoundEntry[];
    try {
      entries = readEntries(started.entries);
    } catch (e) {
      return fail('failed', `the round's entries could not be read (${e instanceof Error ? e.message : String(e)})`);
    }

    // An entry whose bot cannot be read plays no match and is rejected (the house keys are the ones 0001 seeds).
    const unreadable = entries.filter((e) => botOf(e) === null);
    const playing = entries.filter((e) => botOf(e) !== null);
    const plan = planRound(started.round_id, playing);
    progress.total = plan.length;
    const byId = new Map<string, number>();
    const matches: RoundMatch[] = plan.map((p, i) => {
      byId.set(String(i), i);
      const x = botOf(p.x) as BotSpec;
      const y = botOf(p.y) as BotSpec;
      return { id: String(i), entries: p.xFirst ? [p.x.entry_id, p.y.entry_id] : [p.y.entry_id, p.x.entry_id], match: { mapId: p.mapId, seed: p.seed, keepLogs: false, a: p.xFirst ? x : y, b: p.xFirst ? y : x } };
    });

    // What each entry did in the round: matches with a result, forfeits and their causes.
    const games: { i: number; game: RatedGame }[] = [];
    const played = new Map<string, number>();
    const forfeits = new Map<string, number>();
    const causes = new Map<string, Set<string>>();
    let refused: string | null = null;
    const onEnd = async (end: MatchEnd): Promise<boolean> => {
      if (toReplay.delete(end.id)) progress.replays = Math.max(0, (progress.replays ?? 0) - 1);
      if (end.kind !== 'result') {
        if (end.kind === 'failed') log(`bot-ladder: match ${end.id} of round ${started.round_id} failed (${end.message}); not recorded`);
        return true;
      }
      const i = byId.get(end.id) as number;
      const p = plan[i];
      const { record, xScore, forfeited, noGame } = recordOf(started.round_id, p, end, bLoads.get(end.id));
      bLoads.delete(end.id);
      // A record is tried twice (R4.1-5): it is idempotent, so a second answer of "duplicate" means the first was stored
      // and the game is counted. A round the database no longer reads as running (55006) records nothing more.
      let said: string | null = null;
      for (let attempt = 1; attempt <= 2 && said === null; attempt++) {
        try {
          said = await db.recordMatch(key, record);
        } catch (e) {
          if (e instanceof DbError && e.code === '55006') {
            refused = e.message;
            return false;
          }
          log(`bot-ladder: match ${end.id} of round ${started.round_id}: recording failed (${e instanceof Error ? e.message : String(e)})${attempt === 1 ? '; tried again' : '; not counted'}`);
        }
      }
      if (said === null || said === 'version gone') {
        if (said) log(`bot-ladder: match ${end.id} of round ${started.round_id}: ${said}`);
        return true;
      }
      if (said !== 'stored') log(`bot-ladder: match ${end.id} of round ${started.round_id}: ${said}`);
      // Only a new row moves the database's heartbeat; "duplicate" does not (R4.2-4 (2)).
      if (said === 'stored' || said === 'stored without replay') lastHeartbeat = now();
      // No game (D-123): the bots that failed to load are tallied as forfeits, and nothing else.
      if (!noGame) {
        games.push({ i, game: { a: p.x.entry_id, b: p.y.entry_id, score: xScore } });
        for (const who of [p.x.entry_id, p.y.entry_id]) played.set(who, (played.get(who) ?? 0) + 1);
      }
      for (const f of forfeited) {
        const who = f.who === 'x' ? p.x.entry_id : p.y.entry_id;
        if (noGame) played.set(who, (played.get(who) ?? 0) + 1);
        forfeits.set(who, (forfeits.get(who) ?? 0) + 1);
        if (f.cause) (causes.get(who) ?? causes.set(who, new Set()).get(who))!.add(f.cause);
      }
      return true;
    };
    const before = deps.beforeMatch;
    // When side A does not load, side B is loaded alone in the same play, under the lock (D-123).
    const bLoads = new Map<string, LoadAnswer | null>();
    const specOf = new Map(matches.map((m) => [m.match, m.id]));
    const loads = deps.loads;
    const play: RoundOptions['play'] = loads
      ? async (spec) => {
          const r = await deps.play(spec);
          if (r.kind === 'done' && r.outcome.kind === 'load-error' && r.outcome.side === 0) bLoads.set(specOf.get(spec) as string, await loads(spec, 1));
          return r;
        }
      : deps.play;
    // The matches voided once and still to be played again, counted in the round's matches left (R4.2-4 (3)).
    const toReplay = new Set<string>();
    progress.replays = 0;
    const onPlayed = (id: string, isVoid: boolean) => {
      progress.done++;
      if (isVoid) {
        toReplay.add(id);
        progress.replays = (progress.replays ?? 0) + 1;
      }
    };
    // Before each match: the lock (AC-87), then the round's age. A round whose last record is 10 minutes old is failed
    // in the database already, and a void play records nothing that would say so: it stops here (TR4-4).
    let stale = false;
    const beforeMatch = async (): Promise<boolean> => {
      if (before && !(await before(lastHeartbeat))) return false;
      if (now() - lastHeartbeat < ROUND_STALE_MS) return true;
      stale = true;
      // The lock was taken for a match that will not be played.
      if (before) deps.afterMatch?.();
      return false;
    };
    const out = await runRound(matches, { play, beforeMatch, afterMatch: deps.afterMatch, log, onEnd, onPlayed });
    if (out.stopped) {
      if (refused !== null) return fail('failed', `the database refused a match (${refused}); the round reads as failed after 10 minutes`);
      if (stale) return fail('failed', 'no match was recorded for 10 minutes, so the database reads the round as failed; it plays no more');
      return fail('failed', 'the heavy-job lock was not had for 8 minutes; the round reads as failed after 10 minutes');
    }

    // Rejections: by time (AC-46), by forfeiting every match it played (AC-52), and an entry with no bot to play.
    const rejected = new Map<string, string>(out.rejected);
    for (const [who, n] of played) if (!rejected.has(who) && forfeits.get(who) === n) rejected.set(who, forfeitReason(causes.get(who) ?? new Set(['errors'])));
    for (const e of unreadable) rejected.set(e.entry_id, 'Its bot could not be read for the round. Enter a new version to play again.');
    // The ratings and counts, over the games of entries not rejected, in the plan's order.
    const counted = games.filter((g) => !rejected.has(g.game.a) && !rejected.has(g.game.b)).sort((p, q) => p.i - q.i).map((g) => g.game);
    const ratings = rateRound(new Map(entries.map((e) => [e.entry_id, e.rating])), counted);
    const results: FinishItem[] = entries.map((e) => {
      const reason = rejected.get(e.entry_id);
      if (reason !== undefined) return { entry_id: e.entry_id, reject_reason: reason };
      let w = 0;
      let d = 0;
      let l = 0;
      for (const g of counted) {
        if (g.a !== e.entry_id && g.b !== e.entry_id) continue;
        const mine = g.a === e.entry_id ? g.score : 1 - g.score;
        if (mine === 1) w++;
        else if (mine === 0) l++;
        else d++;
      }
      return { entry_id: e.entry_id, rating: ratingToStore(ratings.get(e.entry_id) as number), wins: e.wins + w, draws: e.draws + d, losses: e.losses + l, rounds: e.rounds + 1 };
    });
    // Tried twice, as a record is (TR4-6 (1)). A refusal of the round (55006, not running) on the first try is final; on
    // the second it follows a first try whose answer was lost, which then stored the round (it is one transaction).
    for (let attempt = 1; ; attempt++) {
      try {
        await db.finishRound(key, started.round_id, results);
        break;
      } catch (e) {
        const refusedRound = e instanceof DbError && e.code === '55006';
        if (attempt === 2 && refusedRound) {
          log(`bot-ladder: round ${started.round_id}: finish_round_with_key answered "not running" on its second try; the first was stored`);
          break;
        }
        if (attempt === 2 || refusedRound || (e instanceof DbError && e.status >= 400 && e.status < 500)) return fail('failed', `finish_round_with_key refused the round (${e instanceof Error ? e.message : String(e)})`);
        log(`bot-ladder: round ${started.round_id}: finish_round_with_key failed (${e instanceof Error ? e.message : String(e)}); tried again`);
      }
    }
    progress.status = 'done';
    progress.note = rejected.size ? `${rejected.size} entr${rejected.size === 1 ? 'y' : 'ies'} rejected` : null;
    log(`bot-ladder: round ${started.round_id} of ${progress.ladderId} done: ${counted.length} matches rated, ${rejected.size} rejected`);
  }
}
