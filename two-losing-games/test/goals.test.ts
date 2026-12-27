/**
 * Milestone 2's pure parts: the strategy form (AC-19), the goal check (AC-22), every strategy form up to 20 letters
 * (AC-24), the list's rules (AC-20's 500 and repeats), the device store (AC-21) and the routes (AC-16).
 */
import { describe, expect, it } from 'vitest';
import { exactForPattern } from '../src/core/drift';
import { ABB_DRIFT, BEST_DRIFT, GOALS, goalsMet, noTwoBs, solvedBy } from '../src/core/goals';
import { addPattern, byDrift, cleanList, FULL_MESSAGE, MAX_LIST, removeForm } from '../src/core/list';
import { BAD_LINK, parseRoute, patternHash } from '../src/core/route';
import { allStrategyForms, firstRotation, isStrategyForm, shortestUnit, strategyForm } from '../src/core/strategy';
import { formatDrift } from '../src/core/verdict';
import { deviceListStore, LIST_KEY, NOT_KEPT_LINE } from '../src/lib/device-list';

/** A Storage in memory, optionally throwing on every call. */
function memoryStorage(opts: { throwOn?: 'all' | 'set' } = {}): Storage {
  const m = new Map<string, string>();
  const fail = () => {
    throw new Error('SecurityError');
  };
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => (opts.throwOn === 'all' ? fail() : (m.get(k) ?? null)),
    setItem: (k: string, v: string) => (opts.throwOn ? fail() : void m.set(k, v)),
    removeItem: (k: string) => (opts.throwOn === 'all' ? fail() : void m.delete(k)),
  } as Storage;
}

describe('AC-19 the strategy form', () => {
  it('BBA, BAB, ABBABB, BBABA and AAAA give ABB, ABB, ABB, ABABB and A', () => {
    expect(['BBA', 'BAB', 'ABBABB', 'BBABA', 'AAAA'].map(strategyForm)).toEqual(['ABB', 'ABB', 'ABB', 'ABABB', 'A']);
  });

  it('takes the shortest unit, then the first rotation; a form is its own form', () => {
    expect(shortestUnit('ABABAB')).toBe('AB');
    expect(shortestUnit('ABAABA')).toBe('ABA');
    expect(shortestUnit('ABBA')).toBe('ABBA');
    expect(firstRotation('BAAB')).toBe('AABB');
    expect(strategyForm('AABBABAABBAB')).toBe('AABBAB');
    expect(strategyForm('B')).toBe('B');
    expect([isStrategyForm('ABB'), isStrategyForm('BAB'), isStrategyForm('ABAB'), isStrategyForm('ABC')]).toEqual([true, false, false, false]);
    expect(() => strategyForm('ABC')).toThrow(/not a pattern/);
    expect(() => strategyForm('A'.repeat(21))).toThrow(/not a pattern/);
  });

  it('every pattern of up to 12 letters has a form that is a rotation of its unit, with the same exact drift', () => {
    for (let n = 1; n <= 12; n++) {
      for (let i = 0; i < 2 ** n; i += n > 8 ? 37 : 1) {
        const p = i.toString(2).padStart(n, '0').replace(/0/g, 'A').replace(/1/g, 'B');
        const f = strategyForm(p);
        expect(isStrategyForm(f)).toBe(true);
        expect(Math.abs(exactForPattern(f).drift - exactForPattern(p).drift), p).toBeLessThanOrEqual(1e-9);
      }
    }
  });
});

describe('AC-22 the goal check takes the strategy form', () => {
  it('each answer of the goals table meets its goal', () => {
    const answers: Record<string, string> = { G1: 'ABB', G2: 'AAB', G3: 'AABBAB', G4: 'AABAB', G5: 'ABABB', G6: 'ABABB' };
    for (const g of GOALS) expect(g.met(answers[g.id]), g.id).toBe(true);
  });

  it('AABBABAABBAB meets G3 by its form; ABAB meets none; AAABBB meets neither G1 nor G3; ABB meets only G1', () => {
    expect(goalsMet(strategyForm('AABBABAABBAB'))).toContain('G3');
    expect(goalsMet(strategyForm('ABAB'))).toEqual([]);
    expect(formatDrift(exactForPattern('AAABBB').drift)).toBe('+0.4');
    expect(goalsMet('AAABBB')).not.toContain('G1');
    expect(goalsMet('AAABBB')).not.toContain('G3');
    expect(goalsMet('ABB')).toEqual(['G1']);
  });

  it('the edges of each goal', () => {
    // G2: as many A as B does not count.
    expect(goalsMet('AABB')).toEqual(['G1']);
    expect(goalsMet('AAB')).toEqual(['G1', 'G2']);
    // G3: AABABB is the other six-letter form with three of each over +20; AAABBB is not.
    expect(goalsMet('AABABB')).toContain('G3');
    // G4: reading round the loop, ABB has two B's together; AABAB has none; B alone repeats B, B, ...
    expect(noTwoBs('ABB')).toBe(false);
    expect(noTwoBs('AABAB')).toBe(true);
    expect(noTwoBs('B')).toBe(false);
    expect(noTwoBs('A')).toBe(true);
    expect(goalsMet('A')).toEqual([]);
    expect(goalsMet('AABAB')).toContain('G4');
    // G5: ABABBABB is within 0.05 of ABB and does not beat it by more than 0.01.
    expect(Math.abs(exactForPattern('ABABBABB').drift - ABB_DRIFT)).toBeLessThan(0.05);
    expect(goalsMet('ABABBABB')).not.toContain('G5');
    // ABABB: G1, G5 and G6, not G4 (its B's meet).
    expect(goalsMet('ABABB')).toEqual(['G1', 'G5', 'G6']);
    expect(goalsMet('ABABBABABBABABBABB')).not.toContain('G6');
  });

  it('the hints and words are the spec\'s, and no hint contains a pattern', () => {
    expect(GOALS.map((g) => g.words)).toEqual([
      'Make your chips climb',
      'Use more A than B, and still climb',
      'Order matters: three A and three B in six letters, +20 or better',
      "Never two B's in a row, +20 or better",
      'Beat ABB',
      'The best there is: +65.2',
    ]);
    expect(GOALS.map((g) => g.hint)).toEqual([
      'Use both games: two turns of one for each turn of the other is a good start.',
      'Game A can take most of the turns, as long as game B still gets a regular one.',
      'Neither strict taking turns nor two solid blocks of three works. Try something in between.',
      'Game B cannot repeat here, so decide where game A takes two turns in a row.',
      'Longer can beat shorter. Try five letters, with game B taking a little more than half.',
      'The best mix is shorter than you might think: at most six letters.',
    ]);
    for (const g of GOALS) expect(g.hint, g.id).not.toMatch(/\b[AB]{2,20}\b/);
  });

  it('a goal is solved by the first form in the list that meets it, and only while one is there', () => {
    expect([...solvedBy(['A', 'ABB', 'AAB', 'ABABB']).entries()]).toEqual([
      ['G1', 'ABB'],
      ['G2', 'AAB'],
      ['G5', 'ABABB'],
      ['G6', 'ABABB'],
    ]);
    expect([...solvedBy(['AAB', 'ABB']).entries()]).toEqual([
      ['G1', 'AAB'],
      ['G2', 'AAB'],
    ]);
    expect(solvedBy(['A', 'B', 'AB']).size).toBe(0);
  });
});

describe('AC-24 the best of every strategy form up to 20 letters', () => {
  it('there are 111,013 forms; ABABB is the highest and no other is within 0.01 of it', () => {
    const forms = allStrategyForms(20);
    expect(forms).toHaveLength(111013);
    expect(new Set(forms).size).toBe(forms.length);
    let best = '';
    let bestDrift = -Infinity;
    let second = -Infinity;
    let positive = 0;
    for (const f of forms) {
      const d = exactForPattern(f).drift;
      if (d > 0) positive++;
      if (d > bestDrift) {
        second = bestDrift;
        bestDrift = d;
        best = f;
      } else if (d > second) second = d;
    }
    expect(best).toBe('ABABB');
    expect(bestDrift).toBe(BEST_DRIFT);
    expect(formatDrift(bestDrift)).toBe('+65.2');
    expect(bestDrift - second).toBeGreaterThan(0.01);
    // Section 10's count of forms with a positive drift.
    expect(positive).toBe(109634);
  }, 60_000);

  it('the forms are exactly the patterns that are their own form (checked up to 10 letters)', () => {
    const forms = new Set(allStrategyForms(10));
    let n = 0;
    for (let len = 1; len <= 10; len++)
      for (let i = 0; i < 2 ** len; i++) {
        const p = i.toString(2).padStart(len, '0').replace(/0/g, 'A').replace(/1/g, 'B');
        if (isStrategyForm(p)) {
          n++;
          expect(forms.has(p), p).toBe(true);
        }
      }
    expect(n).toBe(forms.size);
  });
});

describe('AC-20 the list rules', () => {
  it('keeps strategy forms once, in the order added, and refuses a 501st', () => {
    let r = addPattern([], 'ABB');
    expect(r).toEqual({ list: ['ABB'], outcome: 'added', form: 'ABB' });
    r = addPattern(r.list, 'BAB');
    expect(r).toEqual({ list: ['ABB'], outcome: 'known', form: 'ABB' });
    const full = allStrategyForms(12).slice(0, MAX_LIST);
    expect(addPattern(full, 'ABABBABABBBB')).toMatchObject({ outcome: 'full', list: full });
    expect(addPattern(full, full[7])).toMatchObject({ outcome: 'known' });
    expect(addPattern(removeForm(full, full[0]), 'ABABBABABBBB').outcome).toBe('added');
    expect(FULL_MESSAGE).toBe('Your list is full. Remove some to save more.');
  });

  it('sorts by exact drift, highest first, equal drifts alphabetically', () => {
    expect(byDrift(['A', 'ABB', 'B', 'ABABB', 'AAB'])).toEqual(['ABABB', 'ABB', 'AAB', 'B', 'A']);
    expect(byDrift(['AABB', 'AAB'])).toEqual(['AABB', 'AAB']);
  });

  it('cleans what storage gives back', () => {
    expect(cleanList(['BAB', 'ABB', 'X', 3, 'abb', 'A'.repeat(21), 'BBA', 'AA'])).toEqual(['ABB', 'A']);
    expect(cleanList('ABB')).toEqual([]);
    expect(cleanList(null)).toEqual([]);
    expect(cleanList(allStrategyForms(12).slice(0, 600))).toHaveLength(500);
  });
});

describe('AC-21 the device store', () => {
  it('keeps the list in localStorage under two-losing-games.patterns', () => {
    const s = memoryStorage();
    const store = deviceListStore(() => s);
    expect(store.persistent).toBe(true);
    expect(store.load()).toEqual([]);
    store.save(['ABB', 'A']);
    expect(s.getItem(LIST_KEY)).toBe('["ABB","A"]');
    expect(deviceListStore(() => s).load()).toEqual(['ABB', 'A']);
    store.save([]);
    expect(s.getItem(LIST_KEY)).toBeNull();
    expect(s.length).toBe(0);
  });

  it('a broken or foreign value reads as an empty or cleaned list', () => {
    const s = memoryStorage();
    s.setItem(LIST_KEY, '{not json');
    expect(deviceListStore(() => s).load()).toEqual([]);
    s.setItem(LIST_KEY, '["BAB","Q"]');
    expect(deviceListStore(() => s).load()).toEqual(['ABB']);
  });

  it('with storage throwing, or missing, keeps the list in page memory and says it is not kept', () => {
    for (const get of [() => memoryStorage({ throwOn: 'all' }), () => memoryStorage({ throwOn: 'set' }), () => null, (): Storage => {
      throw new Error('SecurityError');
    }]) {
      const store = deviceListStore(get);
      expect(store.persistent).toBe(false);
      store.save(['ABB']);
      expect(store.load()).toEqual(['ABB']);
    }
    expect(NOT_KEPT_LINE).toBe('This browser is not keeping your list; it goes when you close the page.');
  });

  it('a save that starts to throw later (storage full) falls back to memory', () => {
    let full = false;
    const s = memoryStorage();
    const flaky = { ...s, getItem: s.getItem, removeItem: s.removeItem, setItem: (k: string, v: string) => (full ? (() => { throw new Error('QuotaExceeded'); })() : s.setItem(k, v)) } as Storage;
    const store = deviceListStore(() => flaky);
    store.save(['A']);
    full = true;
    store.save(['A', 'B']);
    expect(store.persistent).toBe(false);
    expect(store.load()).toEqual(['A', 'B']);
  });
});

describe('AC-16 the routes', () => {
  it('reads home, about, a pattern with and without a seed, in either case', () => {
    expect(parseRoute('')).toEqual({ kind: 'home' });
    expect(parseRoute('#/')).toEqual({ kind: 'home' });
    expect(parseRoute('#/about')).toEqual({ kind: 'about' });
    expect(parseRoute('#/data')).toEqual({ kind: 'data' });
    expect(parseRoute('#/admin')).toEqual({ kind: 'admin' });
    expect(parseRoute('#/data/x')).toEqual({ kind: 'home' });
    expect(parseRoute('#/nowhere')).toEqual({ kind: 'home' });
    expect(parseRoute('#/p/ABB')).toEqual({ kind: 'pattern', pattern: 'ABB', seed: 1 });
    expect(parseRoute('#/p/abb')).toEqual({ kind: 'pattern', pattern: 'ABB', seed: 1 });
    expect(parseRoute('#/p/aBaBb/42')).toEqual({ kind: 'pattern', pattern: 'ABABB', seed: 42 });
    expect(parseRoute('#/p/ABB/999999')).toEqual({ kind: 'pattern', pattern: 'ABB', seed: 999999 });
    expect(parseRoute('#/p/ABB/1')).toEqual({ kind: 'pattern', pattern: 'ABB', seed: 1 });
  });

  it('another letter, over 20 letters, or a seed that is not a whole number from 1 to 999999 is a bad link', () => {
    for (const h of ['#/p/ABC', '#/p/', '#/p/A%20B', `#/p/${'A'.repeat(21)}`, '#/p/ABB/0', '#/p/ABB/1000000', '#/p/ABB/-3', '#/p/ABB/2.5', '#/p/ABB/07', '#/p/ABB/x', '#/p/ABB/', '#/p/ABB/1e3'])
      expect(parseRoute(h), h).toEqual({ kind: 'bad-link' });
    expect(BAD_LINK).toBe("That link's pattern is not valid.");
  });

  it('writes a run\'s address, leaving out seed 1', () => {
    expect(patternHash('ABB', 1)).toBe('#/p/ABB');
    expect(patternHash('ABB', 7)).toBe('#/p/ABB/7');
  });
});
