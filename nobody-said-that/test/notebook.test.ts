/**
 * A visitor's notebook without a page: AC-24's normalising and rules, AC-25's "Things nobody said", AC-26's fewest
 * lines and "more than 4".
 */
import { describe, expect, it } from 'vitest';
import { caseById } from '../src/core/cases';
import { checkNotebook, lineProblem, normaliseLine, startOf, thingsNobodySaid } from '../src/core/notebook';
import { fewest } from '../src/core/solver';
import { PENGUINS } from './fixtures';

describe('AC-24 each line is normalised before the checks', () => {
  it('NFC (a decomposed "é" becomes one code point), trimmed, runs of spaces made one, ’ read as \'', () => {
    const decomposed = 'Cafe\u0301s  sell   coffee. ';
    expect([...decomposed].length).toBe(23);
    expect(normaliseLine(decomposed)).toBe('Caf\u00e9s sell coffee.');
    expect([...normaliseLine(decomposed)].length).toBe(18);
    expect(normaliseLine('  It\u2019s  late. ')).toBe("It's late.");
    // A tab is not a space: it stays, and the rules refuse it.
    expect(lineProblem(normaliseLine('Owls\thunt at night.'))).not.toBeNull();
  });

  it('counts a character as a code point: 80 pass, 81 do not, whatever their bytes', () => {
    const word = (n: number) => '\u{10400}'.repeat(n);
    expect(lineProblem(`${word(39)} ${word(40)}`)).toBeNull();
    expect(lineProblem(`${word(40)} ${word(40)}`)).toBe('it is longer than 80 characters.');
    expect(lineProblem(`${'a'.repeat(39)} ${'b'.repeat(39)}.`)).toBeNull();
  });
});

describe('AC-24 the rules', () => {
  it('a line is 2 to 12 words of letters, marks, digits, apostrophes, hyphens and spaces, with at most one final period', () => {
    for (const ok of ['Owls hunt.', 'Owls hunt', "It's twenty-four hours.", 'Water boils at 100 degrees.', 'İstanbul ığüşöç çok güzel.', 'Één twee drie', 'a b c d e f g h i j k l']) {
      expect(lineProblem(ok), ok).toBeNull();
    }
    expect(lineProblem('Owls')).toBe('it has 1 word; a line needs 2 to 12.');
    expect(lineProblem('a b c d e f g h i j k l m')).toBe('it has 13 words; a line needs 2 to 12.');
    for (const bad of ['Owls hunt, at night.', 'Owls hunt..', 'Owls. Hunt.', 'Owls hunt!', '<img src=x onerror=alert(1)>', 'Owls "hunt"', 'Owls/hunt now']) {
      expect(lineProblem(bad), bad).toBe('use only letters, digits, apostrophes, hyphens and spaces, with at most one period at the end.');
    }
  });

  it('accepts 3 to 16 lines, ignoring empty ones, each named by its line in the box', () => {
    expect(checkNotebook(PENGUINS.lines.join('\n'))).toEqual({ ok: true, lines: PENGUINS.lines, empty: false });
    expect(checkNotebook('\n\n' + PENGUINS.lines.join('\n\n') + '\n')).toEqual({ ok: true, lines: PENGUINS.lines, empty: false });
    expect(checkNotebook('Owls hunt.\r\nBats hunt.\rCats hunt.')).toEqual({ ok: true, lines: ['Owls hunt.', 'Bats hunt.', 'Cats hunt.'], empty: false });
    // An empty box: nothing to say yet.
    expect(checkNotebook('')).toEqual({ ok: false, problems: [], empty: true });
    expect(checkNotebook(' \n  \n')).toEqual({ ok: false, problems: [], empty: true });
    expect(checkNotebook('Owls hunt.\nBats hunt.')).toEqual({ ok: false, problems: ['Write 3 to 16 sentences, one a line. This has 2.'], empty: false });
    const seventeen = Array.from({ length: 17 }, (_, i) => `Line number ${i + 1}.`).join('\n');
    expect(checkNotebook(seventeen)).toEqual({ ok: false, problems: ['Write 3 to 16 sentences, one a line. This has 17.'], empty: false });
    const sixteen = Array.from({ length: 16 }, (_, i) => `Line number ${i + 1}.`).join('\n');
    expect(checkNotebook(sixteen).ok).toBe(true);
    // Line numbers are the box's: line 3 is empty, so the bad lines are 2 and 5.
    expect(checkNotebook('Owls hunt.\nOwls\n\nBats hunt.\nCats, dogs.')).toEqual({
      ok: false,
      problems: ['Line 2: it has 1 word; a line needs 2 to 12.', 'Line 5: use only letters, digits, apostrophes, hyphens and spaces, with at most one period at the end.'],
      empty: false,
    });
  });

  it('names the wrong count of lines first, before the lines that break a rule (D-53; R4.1-1)', () => {
    expect(checkNotebook('Owls hunt.\nOwls')).toEqual({
      ok: false,
      problems: ['Write 3 to 16 sentences, one a line. This has 2.', 'Line 2: it has 1 word; a line needs 2 to 12.'],
      empty: false,
    });
  });

  it('a decomposed "é" and a double space pass once normalised, and come out normalised', () => {
    const check = checkNotebook('Cafe\u0301s  sell coffee.\nCafe\u0301s sell tea.\nShops sell coffee.');
    expect(check).toEqual({ ok: true, lines: ['Caf\u00e9s sell coffee.', 'Caf\u00e9s sell tea.', 'Shops sell coffee.'], empty: false });
  });
});

describe('AC-25 "Things nobody said"', () => {
  it('for the Penguins lines, exactly "Penguins are birds that fly at night." then "Swifts are birds that fly at night."', () => {
    expect(thingsNobodySaid(PENGUINS.lines)).toEqual([
      { sentence: 'Penguins are birds that fly at night.', start: 'Penguins are' },
      { sentence: 'Swifts are birds that fly at night.', start: 'Swifts are' },
    ]);
  });

  it('asks for the first two words of each line in line order, lists each sentence once, and none that ends in "…"', () => {
    expect(startOf('Owls hunt.')).toBe('Owls hunt');
    expect(startOf('Penguins are birds that swim.')).toBe('Penguins are');
    // Lines 1 and 4 start alike (ignoring case) and give one entry, with the first line's start words; the sentences
    // of lines 2 and 3 are their own lines, so they are left out.
    expect(thingsNobodySaid(['Penguins are birds that swim.', 'Owls are birds that fly at night.', 'Swifts are birds that fly at night.', 'penguins are birds that eat fish.'])).toEqual([
      { sentence: 'Penguins are birds that fly at night.', start: 'Penguins are' },
    ]);
    // A loop is cut at 20 words with "…": not listed.
    expect(thingsNobodySaid(['one two three one two three', 'four five six.'])).toEqual([]);
  });

  it('with nothing to list, the page says "It only repeats your lines." (case lines that share no two words)', () => {
    expect(thingsNobodySaid(['Owls hunt at night.', 'Bats sleep by day.', 'Cats purr.'])).toEqual([]);
  });

  it('on every case of the book, its first sentence is among the things nobody said', () => {
    for (const id of ['01', '07', '13', '24']) {
      const c = caseById(id)!;
      expect(thingsNobodySaid(c.lines).map((u) => u.start), id).toContain(c.start);
    }
  });
});

describe('AC-26 the fewest lines for a chosen sentence', () => {
  it('Penguins: 1; and a notebook that needs more than 4 says so', () => {
    expect(fewest(PENGUINS.lines, 'Penguins are').best).toBe(1);
    // Six lines vote "fly" against the one true line above them: five must go, more than 4.
    const tangled = ['Penguins are birds that swim.', ...['Owls', 'Swifts', 'Geese', 'Crows', 'Eagles', 'Robins'].map((w) => `${w} are birds that fly.`)];
    expect(thingsNobodySaid(tangled)[0]).toEqual({ sentence: 'Penguins are birds that fly.', start: 'Penguins are' });
    expect(fewest(tangled, 'Penguins are').best).toBe('more than 4');
    // The nearest case: with five, four lines out make a tie the true line wins.
    expect(fewest(tangled.slice(0, 6), 'Penguins are').best).toBe(4);
  });
});
