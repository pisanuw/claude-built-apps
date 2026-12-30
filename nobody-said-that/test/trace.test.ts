/**
 * The engine's record of each pick (milestone 2): what the word panel (AC-14) and the receipt (AC-16) read. Also
 * R1.2-1, the "same ending" half of D-26.
 */
import { describe, expect, it } from 'vitest';
import { judge } from '../src/core/judge';
import { generate, MAX_WORDS, numbered, trace, UNKNOWN } from '../src/core/model';
import { MOON, PENGUINS, WHALES } from './fixtures';

const words = (t: ReturnType<typeof trace>) =>
  t.steps.map((s) => ({ after: s.context.join(' '), took: s.chosen.word, tie: s.tie, cut: s.cut, counts: s.candidates.map((c) => [c.word, c.count, c.lines]) }));

describe('trace: one step for each word after the start words, and one for the end', () => {
  it('Penguins: every candidate with its count and lines, most frequent first; "fly" 2 times, "swim" 1 time', () => {
    const t = trace(numbered(PENGUINS.lines), PENGUINS.start);
    expect(t.completion).toEqual(generate(PENGUINS.lines, PENGUINS.start));
    expect(words(t)).toEqual([
      { after: 'Penguins are', took: 'birds', tie: false, cut: false, counts: [['birds', 1, [1]]] },
      { after: 'are birds', took: 'that', tie: false, cut: false, counts: [['that', 3, [1, 2, 3]]] },
      { after: 'birds that', took: 'fly', tie: false, cut: false, counts: [['fly', 2, [2, 3]], ['swim', 1, [1]]] },
      { after: 'that fly', took: 'at', tie: true, cut: false, counts: [['at', 1, [2]], ['for', 1, [3]]] },
      { after: 'fly at', took: 'night', tie: false, cut: false, counts: [['night', 1, [2]]] },
      { after: 'at night', took: null, tie: false, cut: false, counts: [[null, 1, [2]]] },
    ]);
  });

  it('keeps the notebook\'s own line numbers when lines are crossed out', () => {
    const t = trace(numbered(PENGUINS.lines, new Set([2])), PENGUINS.start);
    expect(t.completion.text).toBe('Penguins are birds that swim.');
    expect(words(t)[2]).toEqual({ after: 'birds that', took: 'swim', tie: true, cut: false, counts: [['swim', 1, [1]], ['fly', 1, [3]]] });
  });

  it('the end of the sentence is a candidate with its lines; a word met twice in one line lists the line once', () => {
    const t = trace(numbered(MOON.lines), MOON.start);
    const last = t.steps[t.steps.length - 1];
    expect(last.context).toEqual(['the', 'Sun']);
    expect(last.candidates.map((c) => [c.word, c.count, c.lines])).toEqual([
      [null, 2, [3, 4]],
      ['is', 1, [1]],
    ]);
    const twice = trace(numbered(['It is a red ball and it is a big ball.']), 'It is');
    expect(twice.steps[0].candidates).toEqual([{ word: 'a', count: 2, lines: [1] }]);
    expect(twice.steps[1].tie).toBe(true);
  });

  it('a cut sentence ends with a cut step: the top candidate is not written', () => {
    const t = trace(numbered(['one two one two one two three.']), 'one two');
    expect(t.completion.ending).toBe('cut');
    expect(t.completion.words).toHaveLength(MAX_WORDS);
    expect(t.steps).toHaveLength(MAX_WORDS - 2 + 1);
    const last = t.steps[t.steps.length - 1];
    expect(last.cut).toBe(true);
    expect(last.chosen.word).toBe('one');
    expect(t.steps.slice(0, -1).every((s) => !s.cut)).toBe(true);
  });

  it('exactly 20 words then the end: the last step is the end, not a cut', () => {
    const w = Array.from({ length: 20 }, (_, i) => `w${i + 1}`);
    const t = trace(numbered([`${w.join(' ')}.`]), 'w1 w2');
    expect(t.steps[t.steps.length - 1]).toMatchObject({ cut: false, chosen: { word: null } });
  });

  it('knows nothing: no steps', () => {
    expect(trace(numbered(PENGUINS.lines, new Set([1])), PENGUINS.start)).toEqual({
      completion: { text: UNKNOWN, words: [], ending: 'unknown' },
      steps: [],
    });
  });

  it('with a memory longer than the sentence, the context is the words since the start of a line', () => {
    const t = trace(numbered(PENGUINS.lines), PENGUINS.start, 4);
    expect(t.steps[0].context).toEqual(['Penguins', 'are']);
    expect(t.steps[2].context).toEqual(['Penguins', 'are', 'birds', 'that']);
    expect(t.completion.text).toBe('Penguins are birds that swim.');
  });

  it('AC-16 for Penguins: birds line 1; that lines 1, 2, 3; fly lines 2, 3; at line 2; night line 2', () => {
    const t = trace(numbered(PENGUINS.lines), PENGUINS.start);
    const receipt = t.steps.filter((s) => s.chosen.word !== null).map((s) => [s.chosen.word, s.chosen.lines]);
    expect(receipt).toEqual([
      ['birds', [1]],
      ['that', [1, 2, 3]],
      ['fly', [2, 3]],
      ['at', [2]],
      ['night', [2]],
    ]);
    // Whales: "through" from lines 2, 3 and 4.
    const w = trace(numbered(WHALES.lines), WHALES.start);
    expect(w.steps.find((s) => s.chosen.word === 'through')!.chosen.lines).toEqual([2, 3, 4]);
  });
});

describe('R1.2-1 "the same sentence" also needs the same ending (D-26)', () => {
  it('the same 20 words, cut after a retrain where the first sentence ended, are a new sentence, not "It still says that."', () => {
    const w = Array.from({ length: 20 }, (_, i) => `w${i + 1}`);
    const lines = [`${w.join(' ')}.`, 'a w19 w20.', 'b w19 w20 x.', 'c w19 w20 x.'];
    // Whole notebook: after "w19 w20" the end (lines 1, 2) ties x (lines 3, 4); line 1 is higher, so it ends there.
    expect(judge(lines, 'w1 w2', new Set()).completion.ending).toBe('period');
    // Line 2 out: x outvotes the end, so the sentence is cut at the same 20 words.
    const j = judge(lines, 'w1 w2', new Set([2]));
    expect(j.completion).toMatchObject({ ending: 'cut', words: w });
    expect(j.outcome).toBe('other');
    expect(j.message).toBe('A new one. Nobody said that either.');
    // The nearest case: with line 3 or 4 out the end still wins, so the same words end with a period: line 1, solved.
    expect(judge(lines, 'w1 w2', new Set([3])).outcome).toBe('solved');
    expect(judge(lines, 'w1 w2', new Set([4])).outcome).toBe('solved');
  });

  // Not tested: the crossed-line check placed before "It still says that.". AC-19 (cases) and AC-29 (links) refuse a
  // first sentence that equals a line, so the order of the two checks decides nothing the app can reach (review m1 r2).
});
