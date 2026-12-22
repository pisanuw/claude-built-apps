/**
 * Teams (AC-32): pure. 1 to 6 teams take turns in order; a team's total is the sum of its rounds' scores (AC-3's
 * score). The game ends after a chosen number of rounds for each team (1 to 5), or when a team has reached a chosen
 * score (5 to 50) at the end of a cycle in which every team has had the same number of turns. The highest total
 * wins; a tie names every tied team and may be played off with one more round for each of them, again until one
 * leads. A play-off's rounds are kept apart from the totals and decide only among the tied teams, so a negative
 * play-off round (a pass cost) never puts the winner below a team that was not in it (R2.1-2). Names are text: trimmed, cut to 20 characters, "Team <n>" when empty.
 */
import { LIMITS } from './limits';

export type GameEnd = { kind: 'rounds'; rounds: number } | { kind: 'score'; target: number };

export interface Team {
  readonly name: string;
  readonly rounds: readonly number[];
  /** The team's play-off rounds, kept out of its total. */
  readonly playoffRounds: readonly number[];
}

export interface Game {
  readonly teams: readonly Team[];
  readonly end: GameEnd;
  /** The teams still playing: all of them, or the tied ones in a play-off. */
  readonly playing: readonly number[];
  /** The position in `playing` of the team up next. */
  readonly turn: number;
  /** How many play-off rounds each tied team has had in the current play-off. */
  readonly playoff: number;
  /** True once a play-off has been asked for and not yet decided. */
  readonly inPlayoff: boolean;
}

export type GameResult = { winners: number[]; tie: boolean };

export const END_CHOICES = {
  rounds: [1, 2, 3, 4, 5],
  score: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50],
} as const;

/** A team's name as it is shown: trimmed, at most 20 characters (not halving a character), or "Team <n>". */
export function teamName(raw: string, index: number): string {
  const cut = Array.from(raw.trim()).slice(0, LIMITS.teamName).join('').trim();
  return cut === '' ? `Team ${index + 1}` : cut;
}

export function newGame(names: readonly string[], end: GameEnd): Game {
  const n = Math.min(LIMITS.teams.max, Math.max(LIMITS.teams.min, names.length));
  const teams = Array.from({ length: n }, (_, i) => ({ name: teamName(names[i] ?? '', i), rounds: [] as number[], playoffRounds: [] as number[] }));
  const clean: GameEnd =
    end.kind === 'rounds'
      ? { kind: 'rounds', rounds: Math.min(5, Math.max(1, Math.round(end.rounds))) }
      : { kind: 'score', target: Math.min(50, Math.max(5, Math.round(end.target))) };
  return { teams, end: clean, playing: teams.map((_, i) => i), turn: 0, playoff: 0, inPlayoff: false };
}

export const total = (t: Team) => t.rounds.reduce((a, b) => a + b, 0);
export const totals = (g: Game) => g.teams.map(total);
/** A team's points in the play-offs so far. */
export const playoffTotal = (t: Team) => t.playoffRounds.reduce((a, b) => a + b, 0);
/** True once any team has played a play-off round. */
export const hasPlayoff = (g: Game) => g.teams.some((t) => t.playoffRounds.length > 0);

/** The team up next, or null when the game is over (or waits for a play-off to be asked for). */
export function upNext(g: Game): number | null {
  return result(g) ? null : g.playing[g.turn];
}

/** Records the score of the round the team up next has just played. */
export function recordRound(g: Game, score: number): Game {
  const who = upNext(g);
  if (who === null) return g;
  const teams = g.teams.map((t, i) => (i !== who ? t : g.inPlayoff ? { ...t, playoffRounds: [...t.playoffRounds, score] } : { ...t, rounds: [...t.rounds, score] }));
  const turn = g.turn + 1;
  if (turn < g.playing.length) return { ...g, teams, turn };
  return { ...g, teams, turn: 0, playoff: g.inPlayoff ? g.playoff + 1 : g.playoff };
}

const best = (g: Game, among: readonly number[], points: (t: Team) => number = total): number[] => {
  const t = g.teams.map(points);
  const top = Math.max(...among.map((i) => t[i]));
  return among.filter((i) => t[i] === top);
};

/** The result once the game is over: the winner, or every tied team. Null while it goes on. */
export function result(g: Game): GameResult | null {
  if (g.turn !== 0) return null;
  if (g.inPlayoff) {
    if (g.playoff === 0) return null;
    // Tied on their totals, the teams in the play-off are decided by their play-off rounds alone.
    const w = best(g, g.playing, playoffTotal);
    return { winners: w, tie: w.length > 1 };
  }
  const played = g.teams[0].rounds.length;
  if (played === 0) return null;
  const over = g.end.kind === 'rounds' ? played >= g.end.rounds : totals(g).some((t) => t >= (g.end as { target: number }).target);
  if (!over) return null;
  const w = best(g, g.playing);
  return { winners: w, tie: w.length > 1 };
}

/** After a tie: one more round for each tied team, in their order. Does nothing unless the game ended in a tie. */
export function playOff(g: Game): Game {
  const r = result(g);
  if (!r || !r.tie) return g;
  return { ...g, playing: r.winners, turn: 0, playoff: 0, inPlayoff: true };
}

/** The same teams and the same end, every score back to nothing. */
export function restart(g: Game): Game {
  return newGame(
    g.teams.map((t) => t.name),
    g.end,
  );
}
