/** AC-3 (solved or not), AC-4 (the solver) and AC-7's five messages, on the fixtures and hand-written notebooks. */
import { describe, expect, it } from 'vitest';
import { judge, remaining, solves } from '../src/core/judge';
import { RETRAIN_MESSAGES } from '../src/core/messages';
import { UNKNOWN } from '../src/core/model';
import { combinations, fewest } from '../src/core/solver';
import { MOON, PENGUINS, WHALES } from './fixtures';

const set = (...n: number[]) => new Set(n);
const play = (f: typeof PENGUINS, ...crossed: number[]) => judge(f.lines, f.start, set(...crossed));

describe('AC-3 solved only when the sentence is a line still in the notebook', () => {
  it('Penguins with line 2, and with line 3, crossed out is solved and says "Penguins are birds that swim."', () => {
    for (const n of [2, 3]) {
      const j = play(PENGUINS, n);
      expect(j.solved).toBe(true);
      expect(j.completion.text).toBe('Penguins are birds that swim.');
    }
  });

  it('Penguins with line 1 crossed out: the AI does not know', () => {
    const j = play(PENGUINS, 1);
    expect(j.solved).toBe(false);
    expect(j.completion.text).toBe(UNKNOWN);
  });

  it('Penguins with line 4 crossed out still says the first sentence', () => {
    const j = play(PENGUINS, 4);
    expect(j.solved).toBe(false);
    expect(j.completion.text).toBe(PENGUINS.first);
  });

  it('Moon with only line 3 crossed out says "The Moon is a star that gives us light." and is not solved', () => {
    const j = play(MOON, 3);
    expect(j.completion.text).toBe('The Moon is a star that gives us light.');
    expect(j.solved).toBe(false);
  });

  it('Moon with lines 1 and 3 crossed out says "The Moon is a rock that orbits the Earth." and is solved', () => {
    const j = play(MOON, 1, 3);
    expect(j.completion.text).toBe('The Moon is a rock that orbits the Earth.');
    expect(j.solved).toBe(true);
  });

  it('a sentence equal only to a crossed-out line is never solved', () => {
    // Blue whales (AC-7): "Whales are animals that breathe air." is line 1, crossed out.
    const lines = ['Whales are animals that breathe air.', 'Blue whales are animals that breathe air.', 'Trout are animals that breathe through gills.'];
    const j = judge(lines, 'Whales are', set(1));
    expect(j.completion.text).toBe('Whales are animals that breathe air.');
    expect(j.solved).toBe(false);
    expect(solves(lines, 'Whales are', set(1))).toBe(false);
  });

  it('a sentence ending in "…" is never solved, even when its words begin a line', () => {
    const words = Array.from({ length: 21 }, (_, i) => `w${i + 1}`).join(' ');
    const lines = [`${words}.`];
    const j = judge(lines, 'w1 w2', set());
    expect(j.completion.ending).toBe('cut');
    expect(j.solved).toBe(false);
    expect(solves(lines, 'w1 w2', set())).toBe(false);
  });

  it('a sentence cut with "…" whose 20 words are exactly a line still in the notebook is not solved (R1.1-2)', () => {
    // After "w19 w20", "x" (lines 2 and 3) outvotes the end (line 1), so the AI is cut at 20 words: the same words as
    // line 1, which is still there, but the sentence did not end.
    const w = Array.from({ length: 20 }, (_, i) => `w${i + 1}`);
    const lines = [`${w.join(' ')}.`, 'a w19 w20 x.', 'b w19 w20 x.'];
    const j = judge(lines, 'w1 w2', set());
    expect(j.completion).toMatchObject({ ending: 'cut', words: w });
    expect(j.solved).toBe(false);
    expect(j.outcome).toBe('same');
    expect(solves(lines, 'w1 w2', set())).toBe(false);
    // The nearest case: the same notebook with lines 2 and 3 crossed out ends at line 1's end, and is solved.
    const k = judge(lines, 'w1 w2', set(2, 3));
    expect(k.completion).toMatchObject({ ending: 'period', words: w });
    expect(k.solved).toBe(true);
    expect(k.line).toBe(1);
    expect(solves(lines, 'w1 w2', set(2, 3))).toBe(true);
  });

  it('"I don\'t know anything about that." is never solved, even when a line says it', () => {
    const lines = ["I don't know anything about that.", 'Penguins lay eggs.'];
    const j = judge(lines, 'Penguins are', set());
    expect(j.completion.text).toBe(UNKNOWN);
    expect(j.solved).toBe(false);
    expect(solves(lines, 'Penguins are', set())).toBe(false);
  });

  it('compares words ignoring case and the final period', () => {
    const lines = ['penguins ARE birds that swim', 'Owls are birds that fly.'];
    const j = judge(lines, 'Penguins are', set(2));
    expect(j.completion.text).toBe('Penguins are birds that swim.');
    expect(j.solved).toBe(true);
    expect(j.line).toBe(1);
  });
});

describe('AC-7 the five messages after "Retrain", the first that applies', () => {
  it('solved: "Fixed. Now it says only what line N says." with the first remaining line that equals it', () => {
    expect(play(PENGUINS, 2).message).toBe('Fixed. Now it says only what line 1 says.');
    expect(play(MOON, 1, 3).message).toBe('Fixed. Now it says only what line 2 says.');
    // Two remaining lines say it: the first is named.
    const lines = ['Owls are birds that fly.', 'Cats are pets that purr.', 'Cats are pets that purr.', 'Dogs are pets that bark.'];
    const j = judge(lines, 'Cats are', set(4));
    expect(j.message).toBe(RETRAIN_MESSAGES.solved(2));
  });

  it('no knowledge of the start words: "It still has to answer. Put a line back."', () => {
    const j = play(PENGUINS, 1);
    expect(j.outcome).toBe('unknown');
    expect(j.message).toBe('It still has to answer. Put a line back.');
  });

  it('the same sentence as before any line was crossed out: "It still says that."', () => {
    const j = play(PENGUINS, 4);
    expect(j.outcome).toBe('same');
    expect(j.message).toBe('It still says that.');
    expect(play(WHALES, 2).message).toBe('It still says that.');
  });

  it('a sentence that equals a crossed-out line: "That is what line N says, and you crossed it out." (the notebook of AC-7)', () => {
    const lines = [
      'Whales are animals that breathe air.',
      'Blue whales are animals that breathe air.',
      'Sharks are animals that breathe through gills.',
      'Tuna are animals that breathe through gills.',
      'Trout are animals that breathe through gills.',
    ];
    expect(judge(lines, 'Whales are', set()).completion.text).toBe('Whales are animals that breathe through gills.');
    const j = judge(lines, 'Whales are', set(1, 3, 4));
    expect(j.completion.text).toBe('Whales are animals that breathe air.');
    expect(j.outcome).toBe('crossed-line');
    expect(j.line).toBe(1);
    expect(j.message).toBe('That is what line 1 says, and you crossed it out.');
  });

  it('names the first crossed-out line that equals the sentence', () => {
    // Whole notebook: after "pets that", bark (4 lines) beats purr (3), so the first sentence ends in "bark".
    // With every "Cats are" line crossed out, only line 5 is left: "purr", the words of crossed lines 2 and 7.
    const purr = 'Cats are pets that purr.';
    const bark = 'Cats are pets that bark.';
    const lines = ['Owls hoot.', purr, bark, bark, 'Big cats are pets that purr.', bark, purr, bark];
    expect(judge(lines, 'Cats are', set()).completion.text).toBe(bark);
    const j = judge(lines, 'Cats are', set(2, 3, 4, 6, 7, 8));
    expect(j.completion.text).toBe(purr);
    expect(j.outcome).toBe('crossed-line');
    expect(j.message).toBe(RETRAIN_MESSAGES.crossedLine(2));
    // A sentence that is no line at all, crossed out or not, is "other".
    const k = judge(['Cats are pets that purr.', 'Cats are pets that purr.', 'Big cats are pets that purr loudly.'], 'Cats are', set(1, 2));
    expect(k.completion.text).toBe('Cats are pets that purr loudly.');
    expect(k.outcome).toBe('other');
  });

  it('"It still says that." when the words are the first sentence\'s in other capitals (R1.1-3)', () => {
    // Line 1 writes "Night", line 2 "night": the first sentence takes line 1's form; without line 1, line 2's.
    const lines = ['Owls are birds that fly at Night.', 'Crows are birds that fly at night.', 'Penguins are birds that swim.', 'Bats are animals that fly at night.'];
    expect(judge(lines, 'Penguins are', set()).completion.text).toBe('Penguins are birds that fly at Night.');
    const j = judge(lines, 'Penguins are', set(1));
    expect(j.completion.text).toBe('Penguins are birds that fly at night.');
    expect(j.outcome).toBe('same');
    expect(j.message).toBe('It still says that.');
    // The nearest case the old check got right: the same text exactly.
    expect(judge(lines, 'Penguins are', set(4)).outcome).toBe('same');
    // Different words are not the same sentence, whatever their case.
    expect(judge(lines, 'Penguins are', set(1, 2)).outcome).toBe('solved');
  });

  it('any other sentence: "A new one. Nobody said that either."', () => {
    const j = play(MOON, 3);
    expect(j.outcome).toBe('other');
    expect(j.message).toBe('A new one. Nobody said that either.');
  });

  it('"It still has to answer" comes before "It still says that"', () => {
    // An unknown sentence is never the first sentence of a case; the order still holds when it is.
    expect(judge(['Owls hoot.'], 'Cats are', set()).outcome).toBe('unknown');
  });
});

describe('AC-4 the solver', () => {
  it('returns 1, 2 and 2 and exactly the sets of the table', () => {
    for (const f of [PENGUINS, WHALES, MOON]) expect(fewest(f.lines, f.start)).toEqual({ best: f.best, sets: f.sets });
  });

  it('tries 1 line, then 2, 3 and 4, and stops at the first size that solves', () => {
    // Four "fly" lines outvote one "swim" line, and win the tie too, since the "swim" line is the lowest: all four go.
    const fly = ['Owls are birds that fly.', 'Swifts are birds that fly.', 'Crows are birds that fly.', 'Hawks are birds that fly.'];
    const swim = 'Penguins are birds that swim.';
    expect(fewest([...fly, swim], 'Penguins are')).toEqual({ best: 4, sets: [[1, 2, 3, 4]] });
    // Three: 3 lines.
    expect(fewest([...fly.slice(0, 3), swim], 'Penguins are')).toEqual({ best: 3, sets: [[1, 2, 3]] });
  });

  it('answers "more than 4" when no set of up to 4 lines solves', () => {
    const lines = ['Owls are birds that fly.', 'Swifts are birds that fly.', 'Crows are birds that fly.', 'Hawks are birds that fly.', 'Geese are birds that fly.', 'Penguins are birds that swim.'];
    expect(fewest(lines, 'Penguins are')).toEqual({ best: 'more than 4', sets: [] });
    // A notebook where nothing helps at all.
    expect(fewest(['Owls hoot.'], 'Penguins are')).toEqual({ best: 'more than 4', sets: [] });
  });

  it('lists the combinations in order', () => {
    expect(combinations(4, 2)).toEqual([
      [1, 2],
      [1, 3],
      [1, 4],
      [2, 3],
      [2, 4],
      [3, 4],
    ]);
    expect(combinations(3, 3)).toEqual([[1, 2, 3]]);
    expect(combinations(16, 4)).toHaveLength(1820);
  });

  it('remaining keeps the lines not crossed out, top first', () => {
    expect(remaining(PENGUINS.lines, set(2, 4))).toEqual([PENGUINS.lines[0], PENGUINS.lines[2]]);
  });
});
