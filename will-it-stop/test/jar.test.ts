// @vitest-environment jsdom
/** The jar's picture counts: one counter for each of the number, never over the rim, and the program's words unchanged. */
import { describe, expect, it } from 'vitest';
import { counterSpots, jarPicture, jarWords, sizeFor } from '../src/ui/jar';

describe('the jar', () => {
  it('holds exactly as many counters as its number, for every start from 0 to 99, all under the rim and apart', () => {
    for (let n = 0; n <= 99; n++) {
      const size = sizeFor([n]);
      const { spots, over } = counterSpots(BigInt(n), size);
      expect(over, String(n)).toBe(false);
      expect(spots.length).toBe(n);
      expect(jarPicture(BigInt(n), size).querySelectorAll('.counter').length).toBe(n);
      for (const [x, y] of spots) {
        expect(y - size.r, String(n)).toBeGreaterThan(20);
        expect(x - size.r).toBeGreaterThan(7);
        expect(x + size.r).toBeLessThan(93);
      }
      spots.forEach(([x, y], i) => spots.slice(i + 1).forEach(([u, v]) => expect(Math.hypot(x - u, y - v)).toBeGreaterThanOrEqual(2 * size.r)));
    }
  });

  it('heaps over the rim when the number is more than it holds, however long, and keeps one size for a program', () => {
    const size = sizeFor([27, 0]);
    expect(sizeFor([0, 28])).not.toBe(size);
    const a = counterSpots(28n, size);
    expect(a.over).toBe(true);
    expect(counterSpots(10n ** 30n, size)).toEqual(a);
  });

  it('an empty jar shows its first row in outline and no counter; a jar with one counter has no outline', () => {
    for (const size of [sizeFor([0]), sizeFor([75])]) {
      const empty = jarPicture(0n, size);
      expect(empty.querySelectorAll('.counter').length).toBe(0);
      expect(empty.querySelectorAll('.counter-none').length).toBe(size.wide);
      expect(jarPicture(1n, size).querySelector('.counter-none')).toBeNull();
    }
  });

  it('a jar that is too full has its heap over the rim; a full one is closed by it', () => {
    const order = (n: bigint) => [...jarPicture(n, sizeFor([27])).children].map((e) => e.getAttribute('class'));
    expect(order(28n).indexOf('jar-rim')).toBeLessThan(order(28n).indexOf('counter'));
    expect(order(27n).indexOf('jar-rim')).toBeGreaterThan(order(27n).lastIndexOf('counter'));
  });

  it('marks the jars in a sentence and keeps its words', () => {
    const li = document.createElement('li');
    li.append(...jarWords('Otherwise: pour all of blue into red, double gold.'));
    expect(li.textContent).toBe('Otherwise: pour all of blue into red, double gold.');
    expect([...li.querySelectorAll('.jar-word')].map((w) => [w.textContent, w.className])).toEqual([
      ['blue', 'jar-word jar-word-blue'],
      ['red', 'jar-word jar-word-red'],
      ['gold', 'jar-word jar-word-gold'],
    ]);
    expect(jarWords('Ask the referee: will I stop?')).toEqual(['Ask the referee: will I stop?']);
  });
});
