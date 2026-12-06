/**
 * A ladder's round on the hub (AC-50 to AC-57, AC-88): start it with the runner key, plan it, play it one match at a
 * time (round.ts), record each result as it ends, rate it with `rating.ts`, and finish it.
 *
 * - `start_round_with_key` gives the round id and the entries; the plan (plan.ts) comes from them.
 * - Each match with a result is recorded at once with `record_match_with_key`, which is also the round's heartbeat
 *   (AC-55); a replay over 100 KB goes as none, and the match keeps its result (AC-88).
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

export type RoundStatus = 'queued' | 'running' | 'done' | 'failed' | 'refused';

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
}

export interface LadderRoundDeps {
  db: Db;
  key: string;
  play: RoundOptions['play'];
  beforeMatch?: RoundOptions['beforeMatch'];
  afterMatch?: RoundOptions['afterMatch'];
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

/** The match's record: its `a` is the pair's `x` (the lower entry id), whichever side it played (D-102). */
export function recordOf(roundId: string, p: PlannedMatch, end: Extract<MatchEnd, { kind: 'result' }>): { record: MatchRecord; xScore: 0 | 0.5 | 1; forfeited: ('x' | 'y')[]; cause: string | null } {
  const toPair = (side: 'a' | 'b'): 'a' | 'b' => ((side === 'a') === p.xFirst ? 'a' : 'b');
  const base = { round: roundId, aVersion: p.x.version_id, bVersion: p.y.version_id, mapId: p.mapId, seed: p.seed, aSideFirst: p.xFirst };
  const o = end.outcome;
  if (o.kind === 'load-error') {
    const loser = toPair(o.side === 0 ? 'a' : 'b');
    return { record: { ...base, winner: loser === 'a' ? 'b' : 'a', ticks: 0, forfeit: loser, replay: null }, xScore: loser === 'a' ? 0 : 1, forfeited: [loser === 'a' ? 'x' : 'y'], cause: `did not load: ${o.status}` };
  }
  const r = o.replay.result;
  const winner = r.winner === 'draw' ? 'draw' : toPair(r.winner);
  const forfeit = r.forfeit === null || r.forfeit === 'both' ? r.forfeit : toPair(r.forfeit);
  const forfeited: ('x' | 'y')[] = forfeit === 'both' ? ['x', 'y'] : forfeit === 'a' ? ['x'] : forfeit === 'b' ? ['y'] : [];
  const cause = r.forfeitReason === 'memory' ? 'out of memory' : r.forfeitReason === 'fuel' ? 'over its time budget' : null;
  return { record: { ...base, winner, ticks: r.ticks, forfeit, replay: o.replay }, xScore: winner === 'a' ? 1 : winner === 'b' ? 0 : 0.5, forfeited, cause };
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
  const fail = (status: 'failed' | 'refused', note: string) => {
    progress.status = status;
    progress.note = note.slice(0, 300);
    log(`bot-ladder: round of ${progress.ladderId} ${status}: ${note}`);
    deps.onStarted?.();
  };
  progress.status = 'running';
  let started: { round_id: string; entries: unknown[] };
  try {
    const due = (await db.dueLadders(key)) as DueRow[];
    progress.total = expectedSize(due.find((d) => d.ladder_id === progress.ladderId));
    started = await db.startRound(key, progress.ladderId, progress.total);
  } catch (e) {
    if (e instanceof DbError && e.code === '55006') return fail('refused', 'A round is running for this ladder.');
    if (e instanceof DbError && e.code === 'P0002') return fail('refused', 'No such ladder.');
    return fail('failed', e instanceof Error ? e.message : String(e));
  }
  progress.roundId = started.round_id;
  deps.onStarted?.();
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
    if (end.kind !== 'result') {
      if (end.kind === 'failed') log(`bot-ladder: match ${end.id} of round ${started.round_id} failed (${end.message}); not recorded`);
      return true;
    }
    const i = byId.get(end.id) as number;
    const p = plan[i];
    const { record, xScore, forfeited, cause } = recordOf(started.round_id, p, end);
    try {
      const said = await db.recordMatch(key, record);
      if (said !== 'stored') log(`bot-ladder: match ${end.id} of round ${started.round_id}: ${said}`);
      if (said === 'version gone') return true;
    } catch (e) {
      // A round the database no longer reads as running (failed, or finished) records nothing more.
      refused = e instanceof Error ? e.message : String(e);
      return !(e instanceof DbError && e.code === '55006');
    }
    games.push({ i, game: { a: p.x.entry_id, b: p.y.entry_id, score: xScore } });
    for (const who of [p.x.entry_id, p.y.entry_id]) played.set(who, (played.get(who) ?? 0) + 1);
    for (const f of forfeited) {
      const who = f === 'x' ? p.x.entry_id : p.y.entry_id;
      forfeits.set(who, (forfeits.get(who) ?? 0) + 1);
      if (cause) (causes.get(who) ?? causes.set(who, new Set()).get(who))!.add(cause);
    }
    return true;
  };
  const out = await runRound(matches, { play: deps.play, beforeMatch: deps.beforeMatch, afterMatch: deps.afterMatch, log, onEnd, onPlayed: () => void progress.done++ });
  if (out.stopped) return fail('failed', refused !== null ? `the database refused a match (${refused}); the round reads as failed after 10 minutes` : 'the heavy-job lock was not had for 8 minutes; the round reads as failed after 10 minutes');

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
    return { entry_id: e.entry_id, rating: storedRating(ratings.get(e.entry_id) as number), wins: e.wins + w, draws: e.draws + d, losses: e.losses + l, rounds: e.rounds + 1 };
  });
  try {
    await db.finishRound(key, started.round_id, results);
  } catch (e) {
    return fail('failed', `finish_round_with_key refused the round (${e instanceof Error ? e.message : String(e)})`);
  }
  progress.status = 'done';
  progress.note = rejected.size ? `${rejected.size} entr${rejected.size === 1 ? 'y' : 'ies'} rejected` : null;
  log(`bot-ladder: round ${started.round_id} of ${progress.ladderId} done: ${counted.length} matches rated, ${rejected.size} rejected`);
}
