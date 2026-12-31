/** AC-3: the round engine, over 200 seeds and decks of 5 to 200 cards, with a random mix of answers and time limits. */
import { describe, expect, it } from 'vitest';
import { seeded, shuffle, browserRng } from '../src/core/random';
import { answer, currentCard, newRound, score, timeUp, unseen, type Round } from '../src/core/round';

describe('AC-3 the round engine', () => {
  it('never shows a card twice, accounts for every card, ends once, and scores correct minus the pass cost', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = seeded(seed * 7919);
      const n = 5 + Math.floor(rng() * 196);
      const deck = Array.from({ length: n }, (_, i) => `card ${i}`);
      const passCost = (seed % 2) as 0 | 1;
      // A time limit as a number of answers that fit before the time runs out: sometimes more than the deck.
      const limit = Math.floor(rng() * (n + 20));
      let r: Round = newRound(deck, seeded(seed), { passCost });
      const shown: string[] = [];
      let steps = 0;
      while (!r.ended) {
        if (steps === limit) {
          r = timeUp(r);
          break;
        }
        const c = currentCard(r)!;
        shown.push(c);
        r = answer(r, rng() < 0.6 ? 'correct' : 'pass');
        steps++;
      }
      expect(new Set(shown).size, `seed ${seed}`).toBe(shown.length);
      for (const c of shown) expect(deck).toContain(c);
      const all = [...r.correct, ...r.passed, ...unseen(r)];
      expect(all.length).toBe(n);
      expect(new Set(all)).toEqual(new Set(deck));
      expect(r.ended).toBe(limit < n ? 'time' : 'deck');
      expect(shown.length).toBe(Math.min(limit, n));
      expect(score(r)).toBe(r.correct.length - passCost * r.passed.length);
      // After the end nothing changes.
      expect(answer(r, 'correct')).toBe(r);
      expect(timeUp(r)).toBe(r);
      expect(currentCard(r)).toBeNull();
    }
  });

  it('ends on the last answer when the deck runs out first, and at the time limit when that is first', () => {
    let r = newRound(['a', 'b'], seeded(1));
    r = answer(r, 'correct');
    expect(r.ended).toBeNull();
    r = answer(r, 'pass');
    expect(r.ended).toBe('deck');
    let t = newRound(['a', 'b', 'c'], seeded(2));
    t = answer(t, 'correct');
    t = timeUp(t);
    expect(t.ended).toBe('time');
    expect(unseen(t).length).toBe(2);
    expect(newRound([], seeded(3)).ended).toBe('deck');
  });

  it('shuffles with the random source it is given: the same seed deals the same order, another seed another', () => {
    const deck = Array.from({ length: 30 }, (_, i) => String(i));
    expect(newRound(deck, seeded(5)).order).toEqual(newRound(deck, seeded(5)).order);
    expect(newRound(deck, seeded(5)).order).not.toEqual(newRound(deck, seeded(6)).order);
    expect(shuffle([1, 2, 3], seeded(1)).sort()).toEqual([1, 2, 3]);
  });

  it('the browser source takes its seed from crypto, and falls back to Math.random without it', () => {
    const r = browserRng({ getRandomValues: <T extends ArrayBufferView | null>(a: T) => { (a as unknown as Uint32Array)[0] = 42; return a; } });
    expect(r()).toBe(seeded(42)());
    expect(browserRng(null)).toBe(Math.random);
  });
});
