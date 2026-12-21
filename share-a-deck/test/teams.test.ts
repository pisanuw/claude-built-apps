/** AC-32: the teams engine, pure. */
import { describe, expect, it } from 'vitest';
import { newGame, playOff, recordRound, restart, result, teamName, totals, upNext, type Game } from '../src/core/teams';

/** Plays rounds with the given scores, checking that the teams take turns in order. */
function play(g: Game, scores: number[]): Game {
  for (const s of scores) {
    expect(upNext(g)).not.toBeNull();
    g = recordRound(g, s);
  }
  return g;
}

describe('AC-32 teams', () => {
  it('1 to 6 teams take turns in order; a total is the sum of its rounds; the game ends after the chosen rounds each', () => {
    for (let n = 1; n <= 6; n++) {
      for (let rounds = 1; rounds <= 5; rounds++) {
        let g = newGame(Array.from({ length: n }, (_, i) => `T${i}`), { kind: 'rounds', rounds });
        const order: number[] = [];
        let k = 0;
        while (upNext(g) !== null) {
          order.push(upNext(g)!);
          // Team i scores i + 1 in its first round, then (i + 1) * 2, ... so the last team leads (unless there is one).
          g = recordRound(g, (upNext(g)! + 1) * (Math.floor(k / n) + 1));
          k++;
          expect(k).toBeLessThanOrEqual(n * rounds);
        }
        expect(order).toEqual(Array.from({ length: n * rounds }, (_, i) => i % n));
        const tri = (rounds * (rounds + 1)) / 2;
        expect(totals(g)).toEqual(Array.from({ length: n }, (_, i) => (i + 1) * tri));
        expect(g.teams.every((t) => t.rounds.length === rounds)).toBe(true);
        expect(result(g)).toEqual({ winners: [n - 1], tie: false });
      }
    }
  });

  it('a round’s score is AC-3’s: a pass cost makes a negative round count against the total', () => {
    const g = play(newGame(['A', 'B'], { kind: 'rounds', rounds: 2 }), [3, -1, -2, 1]);
    expect(totals(g)).toEqual([1, 0]);
    expect(result(g)).toEqual({ winners: [0], tie: false });
  });

  it('first to a score: the game ends only at the end of a cycle in which every team had the same number of turns', () => {
    let g = newGame(['A', 'B', 'C'], { kind: 'score', target: 5 });
    g = recordRound(g, 6);
    // A has reached 5, but B and C have not had their turn.
    expect(result(g)).toBeNull();
    expect(upNext(g)).toBe(1);
    g = play(g, [2, 7]);
    expect(result(g)).toEqual({ winners: [2], tie: false });
    expect(upNext(g)).toBeNull();
    // Nobody reaches it in the first cycle: it goes on.
    g = play(newGame(['A', 'B'], { kind: 'score', target: 10 }), [4, 4, 3, 7]);
    expect(totals(g)).toEqual([7, 11]);
    expect(result(g)).toEqual({ winners: [1], tie: false });
  });

  it('the targets and round counts are kept within 5 to 50 and 1 to 5; the teams within 1 to 6', () => {
    expect(newGame(['A'], { kind: 'score', target: 2 }).end).toEqual({ kind: 'score', target: 5 });
    expect(newGame(['A'], { kind: 'score', target: 99 }).end).toEqual({ kind: 'score', target: 50 });
    expect(newGame(['A'], { kind: 'rounds', rounds: 0 }).end).toEqual({ kind: 'rounds', rounds: 1 });
    expect(newGame(['A'], { kind: 'rounds', rounds: 9 }).end).toEqual({ kind: 'rounds', rounds: 5 });
    expect(newGame([], { kind: 'rounds', rounds: 1 }).teams.map((t) => t.name)).toEqual(['Team 1']);
    expect(newGame(Array(9).fill(''), { kind: 'rounds', rounds: 1 }).teams).toHaveLength(6);
  });

  it('a tie names every tied team and offers one more round for them, again until one leads', () => {
    let g = play(newGame(['A', 'B', 'C'], { kind: 'rounds', rounds: 1 }), [3, 1, 3]);
    expect(result(g)).toEqual({ winners: [0, 2], tie: true });
    g = playOff(g);
    expect(result(g)).toBeNull();
    expect(upNext(g)).toBe(0);
    g = recordRound(g, 2);
    expect(upNext(g)).toBe(2);
    g = recordRound(g, 2);
    // Still tied: offered again.
    expect(result(g)).toEqual({ winners: [0, 2], tie: true });
    g = play(playOff(g), [0, 1]);
    expect(result(g)).toEqual({ winners: [2], tie: false });
    expect(totals(g)).toEqual([5, 1, 6]);
    // B never played the play-off rounds.
    expect(g.teams[1].rounds).toHaveLength(1);
    // A three-way tie plays off all three; playOff on a game with a winner changes nothing.
    const three = play(newGame(['A', 'B', 'C'], { kind: 'rounds', rounds: 1 }), [2, 2, 2]);
    expect(result(three)).toEqual({ winners: [0, 1, 2], tie: true });
    expect(playOff(g)).toBe(g);
    expect(recordRound(g, 5)).toBe(g);
  });

  it('a name is trimmed to 20 characters, defaults to "Team <n>", and is kept as text', () => {
    expect(teamName('  Red  ', 0)).toBe('Red');
    expect(teamName('', 1)).toBe('Team 2');
    expect(teamName('   ', 2)).toBe('Team 3');
    expect(teamName('The Very Long Team Name Here', 0)).toBe('The Very Long Team N');
    expect(Array.from(teamName('🦊'.repeat(25), 0))).toHaveLength(20);
    expect(teamName('<b>Bold</b>', 0)).toBe('<b>Bold</b>');
    const g = newGame(['Red', 'Blue', ''], { kind: 'rounds', rounds: 2 });
    expect(g.teams.map((t) => t.name)).toEqual(['Red', 'Blue', 'Team 3']);
  });

  it('restart keeps the teams and the end, and clears the scores', () => {
    const g = play(newGame(['Red', 'Blue'], { kind: 'score', target: 5 }), [5, 1]);
    expect(result(g)).not.toBeNull();
    const again = restart(g);
    expect(again.teams.map((t) => t.name)).toEqual(['Red', 'Blue']);
    expect(again.end).toEqual(g.end);
    expect(totals(again)).toEqual([0, 0]);
    expect(upNext(again)).toBe(0);
  });
});
