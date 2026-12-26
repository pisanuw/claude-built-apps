/**
 * Milestone 2's engine: AC-18 (each call's costs, from the sort itself), AC-20 (the claims of AC-19 and AC-9 over
 * 100,000 seeded shuffles) and the link format of AC-21 and AC-22 (src/core/link.ts).
 */
import { describe, expect, it } from 'vitest';
import { mulberry32, organPipe, reversedCards, shuffled, sortedCards } from '../src/core/arrangements';
import { runAdversary } from '../src/core/adversary';
import { cardsFromLink, LINK_MAX, linkHash } from '../src/core/link';
import { countComparisons, quicksort, workings } from '../src/core/sort';

describe('AC-18 where the comparisons go (the engine)', () => {
  it('sorted cards give 12 calls; the first chooses for 2 and splits for 19, 9 smaller and 10 larger', () => {
    const calls = workings(sortedCards());
    expect(calls).toHaveLength(12);
    expect(calls[0]).toMatchObject({ depth: 0, choosing: 2, splitting: 19, smaller: 9, larger: 10, pivot: 9, candidates: [0, 9, 19] });
    expect(calls[0].items).toEqual(sortedCards());
  });

  it('for 1,000 seeded random arrangements the rows add up to the count, with the bounds AC-18 names', () => {
    const r = mulberry32(1);
    for (let k = 0; k < 1000; k++) {
      const a = shuffled(20, r);
      const calls = workings(a);
      expect(calls.reduce((t, c) => t + c.choosing + c.splitting, 0)).toBe(countComparisons(a));
      let previousDepth = -1;
      for (const c of calls) {
        const L = c.items.length;
        expect(L).toBeGreaterThanOrEqual(2);
        expect(c.choosing).toBeLessThanOrEqual(3);
        expect(c.splitting).toBe(L - 1);
        expect(c.smaller + c.larger).toBe(L - 1);
        if (L >= 3) {
          expect(c.choosing).toBeGreaterThanOrEqual(2);
          expect(c.smaller).toBeLessThanOrEqual(L - 2);
          expect(c.larger).toBeLessThanOrEqual(L - 2);
          expect(c.candidates.map((i) => c.items[i])).toEqual([c.items[0], c.items[Math.floor((L - 1) / 2)], c.items[L - 1]]);
          expect(c.candidates).toContain(c.pivot);
        } else {
          expect(c.choosing).toBe(0);
          expect(c.candidates).toEqual([]);
          expect(c.pivot).toBe(1);
        }
        // Pre-order: a call is at most one deeper than the call before it.
        expect(c.depth).toBeLessThanOrEqual(previousDepth + 1);
        previousDepth = c.depth;
      }
    }
  });

  it('each call holds the cards of the side it sorts, in the order the split left them', () => {
    const calls = workings(organPipe(20));
    expect(calls).toHaveLength(10);
    expect(calls.map((c) => c.depth)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // The pivot of the first call is 2; the larger side keeps the order of the cards it got.
    expect(calls[0].items[calls[0].pivot]).toBe(2);
    expect(calls[1].items).toEqual(organPipe(20).filter((v) => v > 2));
    expect(calls.reduce((t, c) => t + c.choosing + c.splitting, 0)).toBe(127);
  });

  it('hearing the calls changes neither the result nor the count (the adversary included)', () => {
    const heard: number[] = [];
    expect(quicksort(reversedCards(), (a, b) => a < b, (c) => heard.push(c.depth))).toEqual(sortedCards());
    expect(heard.length).toBeGreaterThan(0);
    expect(workings(runAdversary(20).arrangement).reduce((t, c) => t + c.choosing + c.splitting, 0)).toBe(118);
  });
});

describe('AC-20 the claims of AC-19 and AC-9 over 100,000 seeded shuffles', () => {
  it('mean 79.5 to 81.5; 0.8 % to 1.3 % reach 95; none reaches 118', () => {
    const r = mulberry32(1);
    let total = 0;
    let at95 = 0;
    let at118 = 0;
    const N = 100_000;
    for (let k = 0; k < N; k++) {
      const c = countComparisons(shuffled(20, r));
      total += c;
      if (c >= 95) at95++;
      if (c >= 118) at118++;
    }
    const mean = total / N;
    expect(mean).toBeGreaterThanOrEqual(79.5);
    expect(mean).toBeLessThanOrEqual(81.5);
    expect(at95 / N).toBeGreaterThanOrEqual(0.008);
    expect(at95 / N).toBeLessThanOrEqual(0.013);
    expect(at118).toBe(0);
  }, 60_000);
});

describe('the link format (AC-21, AC-22)', () => {
  const adversary = runAdversary(20).arrangement;

  it('writes the 20 numbers joined by dots after #/c/, and reads them back', () => {
    expect(linkHash(adversary)).toBe('#/c/1.4.6.8.10.12.14.16.18.2.3.5.7.9.11.13.15.17.20.19');
    expect(cardsFromLink(linkHash(adversary).slice(4))).toEqual(adversary);
    expect(cardsFromLink(sortedCards().join('.'))).toEqual(sortedCards());
  });

  it('the longest good link is exactly the cap; one character more is refused before it is split', () => {
    const longest = sortedCards().join('.');
    expect(longest).toHaveLength(LINK_MAX);
    expect(cardsFromLink(longest)).not.toBeNull();
    expect(cardsFromLink(`${longest}.`)).toBeNull();
    expect(cardsFromLink(`0${longest}`)).toBeNull();
    const split = String.prototype.split;
    let splits = 0;
    String.prototype.split = function (this: string, ...args: Parameters<typeof split>) {
      splits++;
      return split.apply(this, args);
    } as typeof split;
    try {
      expect(cardsFromLink('1.'.repeat(1_000_000))).toBeNull();
    } finally {
      String.prototype.split = split;
    }
    expect(splits).toBe(0);
  });

  const bad = [
    ['19 numbers', sortedCards(19).join('.')],
    ['21 numbers', sortedCards(21).join('.')],
    ['a repeat', [...sortedCards(19), 19].join('.')],
    ['a 0', [...sortedCards(19), 0].join('.')],
    ['a 21', [21, ...sortedCards().slice(1)].join('.')],
    ['a leading zero', ['01', ...sortedCards().slice(1)].join('.')],
    ['a sign', ['+1', ...sortedCards().slice(1)].join('.')],
    ['a space', [' 1', ...sortedCards().slice(1)].join('.')],
    ['an exponent', ['1e1', ...sortedCards().slice(1)].join('.')],
    ['commas', sortedCards().join(',')],
    ['an empty part', ['', ...sortedCards().slice(1)].join('.')],
    ['nothing', ''],
    ['markup', '<img src=x onerror=alert(1)>'],
  ];
  it.each(bad)('refuses %s', (_, text) => {
    expect(cardsFromLink(text)).toBeNull();
  });
});
