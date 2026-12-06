/**
 * A stand-in player for the ladder's tests (M4): it decides each match from the two bots without playing it, so a
 * round of 36 or 60 matches takes milliseconds. A house bot's strength is fixed (Scout and counter 3, Turtler 2,
 * Rusher 1); a test bot says what it does in a comment: `// strength N`, `// forfeit fuel`, `// forfeit memory`,
 * `// load error`, `// no load on <map>` or `// no load as b` (it fails to load on that map, or as side B, only, as a
 * bot that throws in onStart),
 * `// big replay` (a replay over 100 KB, AC-88) or `// over the bound` (a tick past AC-46 (iii)'s
 * bound in every play: void, then rejected). The higher strength wins; equal strengths draw.
 */
import type { BotSpec, MatchOutcome } from '../../bot-ladder/src/core/index.ts';
import type { MatchSpec } from '../src/protocol.ts';
import type { Loader, Player, PlayResult } from '../src/runner.ts';
import { stubPlay, ticks } from './stub.ts';

const HOUSE: Record<string, number> = { rusher: 1, turtler: 2, scout: 3 };

export const strength = (b: BotSpec): number => (b.house ? (HOUSE[b.house] ?? 0) : Number(/\/\/ strength (\d+)/.exec(b.source)?.[1] ?? 0));
const says = (b: BotSpec, what: string) => b.source.includes(`// ${what}`);

/** Whether the bot fails to load on the map (as the core would find it). */
export const failsToLoad = (b: BotSpec, mapId: string, side: 0 | 1): boolean => says(b, 'load error') || says(b, `no load on ${mapId}`) || (side === 1 && says(b, 'no load as b'));

/** The stand-in's loader: one side's bot alone, by the same rule as the matches. */
export const fakeLoads: Loader = async (m, side) => (failsToLoad(side === 0 ? m.a : m.b, m.mapId, side) ? { ok: false, status: 'syntax' } : { ok: true });

export function fakeOutcome(m: MatchSpec): MatchOutcome {
  for (const [side, b] of [[0, m.a], [1, m.b]] as const) if (failsToLoad(b, m.mapId, side)) return { kind: 'load-error', side, status: 'syntax', error: { message: 'SyntaxError', line: 1 } } as MatchOutcome;
  const f = [m.a, m.b].map((b) => (says(b, 'forfeit fuel') ? 'fuel' : says(b, 'forfeit memory') ? 'memory' : null));
  let winner: 'a' | 'b' | 'draw';
  let forfeit: 'a' | 'b' | 'both' | null = null;
  let reason: 'base' | 'forfeit' = 'base';
  if (f[0] && f[1]) [winner, forfeit, reason] = ['draw', 'both', 'forfeit'];
  else if (f[0]) [winner, forfeit, reason] = ['b', 'a', 'forfeit'];
  else if (f[1]) [winner, forfeit, reason] = ['a', 'b', 'forfeit'];
  else {
    const [sa, sb] = [strength(m.a), strength(m.b)];
    winner = sa > sb ? 'a' : sb > sa ? 'b' : 'draw';
  }
  const big = says(m.a, 'big replay') || says(m.b, 'big replay');
  const replay = {
    v: 1,
    mapId: m.mapId,
    seed: m.seed,
    a: { name: m.a.name, house: m.a.house, sha256: 'a' },
    b: { name: m.b.name, house: m.b.house, sha256: 'b' },
    rulesSha256: 'r',
    ticks: big ? Array.from({ length: 3000 }, (_, t) => [t, [['move', 1000, 1, 1]], [['move', 361360, 1, 1]]]) : [[0, [], []]],
    result: { winner, reason, ticks: 500, forfeit, forfeitReason: forfeit ? (f[0] ?? f[1]) : null, value: null, overBudget: [0, 0], errors: [0, 0], finalStateHash: 'h' },
  };
  return { kind: 'replay', replay, final: null } as unknown as MatchOutcome;
}

/** The player: a play stopped at the bound when a bot says so, else the decided outcome. Counts its plays. */
export function fakePlayer(): Player & { plays: MatchSpec[] } {
  const plays: MatchSpec[] = [];
  const p = (async (m: MatchSpec): Promise<PlayResult> => {
    plays.push(m);
    const over = [m.a, m.b].findIndex((b) => says(b, 'over the bound'));
    if (over >= 0) {
      const calls = ticks(3, 1, 1);
      calls.push([over as 0 | 1, 'tick', 400]);
      return stubPlay(calls);
    }
    const r = stubPlay(ticks(3, 1, 1));
    return r.kind === 'done' ? { ...r, outcome: fakeOutcome(m) } : r;
  }) as Player & { plays: MatchSpec[] };
  p.plays = plays;
  return p;
}
