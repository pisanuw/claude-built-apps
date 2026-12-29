/** AC-46: the list parser. */
import { describe, expect, it } from 'vitest';
import { cardKey, cleanItem, droppedNotes, parseList as parseRaw, PASTE_MAX_CHARS, splitItems, stripDoubleQuotes } from '../src/core/parse';

/** The parse with the cards' texts only, for the cases without clues. */
const parseList = (text: string) => {
  const p = parseRaw(text);
  return { ...p, cards: p.cards.map((c) => c.t) };
};

describe('AC-46 the list parser', () => {
  it('cleans lines with bullets, numbers, quotation marks and extra spaces, and drops empty and repeated items', () => {
    const text = ['- Cat', '* Dog', '• Horse', '· Cow', '. Sheep', '1. Goat', '2) Pig', '(3) Duck', '"Hen"', '“Fox”', "'Owl'", '‘Bee’', '   Big    Frog  ', '', '-', '3.', '""', 'cat', 'DOG', 'Gôat', 'goat'].join('\n');
    const p = parseList(text);
    expect(p.cards).toEqual(['Cat', 'Dog', 'Horse', 'Cow', 'Sheep', 'Goat', 'Pig', 'Duck', 'Hen', 'Fox', 'Owl', 'Bee', 'Big Frog']);
    expect(p.dropped).toEqual({ repeated: 4, empty: 3, tooLong: 0, cluesTooLong: 0, beyondLimit: 0 });
    expect(droppedNotes(p.dropped)).toEqual(['4 repeated', '3 empty']);
  });

  it('keeps the first spelling of a repeat (case and accents ignored)', () => {
    expect(parseList('Éclair\neclair\nECLAIR\nÉclair').cards).toEqual(['Éclair']);
    expect(parseList('eclair, Éclair').cards).toEqual(['eclair']);
    expect(cardKey('  Crème   Brûlée ')).toBe('creme brulee');
  });

  it('reads one line with commas or semicolons as a list, and a single word as one card', () => {
    expect(parseList('red, green, blue').cards).toEqual(['red', 'green', 'blue']);
    expect(parseList('red; green; blue').cards).toEqual(['red', 'green', 'blue']);
    expect(parseList('red\tgreen\tblue').cards).toEqual(['red', 'green', 'blue']);
    expect(parseList('red, green,, blue,').dropped.empty).toBe(1);
    expect(parseList('elephant').cards).toEqual(['elephant']);
    expect(parseList('  elephant  \n\n').cards).toEqual(['elephant']);
    expect(parseList('').cards).toEqual([]);
  });

  it('keeps commas inside lines of a list of lines, unless the lines end with commas (a comma list wrapped over lines)', () => {
    expect(parseList('Divorced, beheaded, died\nRoot beer\nSpic and span').cards).toEqual(['Divorced, beheaded, died', 'Root beer', 'Spic and span']);
    expect(parseList('apple, banana, cherry,\ngrape, kiwi').cards).toEqual(['apple', 'banana', 'cherry', 'grape', 'kiwi']);
    expect(parseList('one; two\nthree').cards).toEqual(['one', 'two', 'three']);
    expect(splitItems('a\r\nb\rc')).toEqual([{ t: 'a' }, { t: 'b' }, { t: 'c' }]);
  });

  it('does not take a number that is part of the card for a marker', () => {
    expect(parseList('1.5 litres\n3.14\n1984\n2) 2 cats').cards).toEqual(['1.5 litres', '3.14', '1984', '2 cats']);
    expect(cleanItem('- -')).toBe('-');
    expect(cleanItem("'teachers'")).toBe('teachers');
    expect(cleanItem("teachers'")).toBe("teachers'");
  });

  it('drops a card over 40 characters and counts it; 40 is kept, by code points', () => {
    const forty = 'a'.repeat(40);
    const p = parseList([forty, 'b'.repeat(41), '🦊'.repeat(40), '🦊'.repeat(41), 'c'.repeat(100), 'd'.repeat(50)].join('\n'));
    expect(p.cards).toEqual([forty, '🦊'.repeat(40)]);
    expect(droppedNotes(p.dropped)).toEqual(['4 too long (over 40 characters)']);
  });

  it('keeps at most 200 and says how many were beyond', () => {
    const p = parseList(Array.from({ length: 212 }, (_, i) => `word ${i}`).join('\n'));
    expect(p.cards).toHaveLength(200);
    expect(p.cards[199]).toBe('word 199');
    expect(droppedNotes(p.dropped)).toEqual(['12 beyond the 200 limit']);
    // Repeats, empty and long items are counted as such, not as beyond the limit.
    const q = parseList([...Array.from({ length: 200 }, (_, i) => `w${i}`), 'w1', '', '-', 'x'.repeat(41), 'new'].join(','));
    expect(q.dropped).toEqual({ repeated: 1, empty: 2, tooLong: 1, cluesTooLong: 0, beyondLimit: 1 });
    expect(droppedNotes(q.dropped)).toEqual(['1 repeated', '2 empty', '1 too long (over 40 characters)', '1 beyond the 200 limit']);
  });

  it('reads at most 100,000 characters of a paste', () => {
    const head = 'Cat\n';
    const filler = ' '.repeat(PASTE_MAX_CHARS - head.length);
    expect(parseList(`${head}${filler}Dog`).cards).toEqual(['Cat']);
    expect(parseList(`${head}${' '.repeat(PASTE_MAX_CHARS - head.length - 4)}\nDog`).cards).toEqual(['Cat', 'Dog']);
  });

  it('TR-sad-1: takes out the direction controls that reorder what is drawn', () => {
    expect(parseList('\u202Etihs\n\u202Dabc\u202C\n\u2067xyz\u2069').cards).toEqual(['tihs', 'abc', 'xyz']);
    expect(parseList('\u202E').dropped.empty).toBe(1);
  });
});

describe('AC-46 (CR-4) a second column is the card’s clue', () => {
  it('in a text of several lines, a tab ends the card and the next column is its clue; no clue becomes a card', () => {
    expect(parseRaw('Cat\tA pet that purrs\nDog\tA pet that barks').cards).toEqual([
      { t: 'Cat', h: 'A pet that purrs' },
      { t: 'Dog', h: 'A pet that barks' },
    ]);
    // Further columns are ignored; commas and semicolons in the clue stay; a line without a tab has no clue.
    expect(parseRaw('Owl\tHoots, at night; flies\textra\tmore\nHen').cards).toEqual([{ t: 'Owl', h: 'Hoots, at night; flies' }, { t: 'Hen' }]);
    // A card with a comma beside a tab stays whole.
    expect(parseRaw('Bread, butter and jam\tA snack,\nTea').cards).toEqual([{ t: 'Bread, butter and jam', h: 'A snack,' }, { t: 'Tea' }]);
  });

  it('the clue is cleaned like a card; one of 60 characters is kept and a longer one dropped with its card kept, in a count of its own', () => {
    const p = parseRaw(['- Cat\t  "A   pet"  ', `Dog\t${'d'.repeat(60)}`, `Cow\t${'c'.repeat(61)}`, `Pig\t${'🐷'.repeat(61)}`, 'Hen\t   '].join('\n'));
    expect(p.cards).toEqual([{ t: 'Cat', h: 'A pet' }, { t: 'Dog', h: 'd'.repeat(60) }, { t: 'Cow' }, { t: 'Pig' }, { t: 'Hen' }]);
    expect(p.dropped.cluesTooLong).toBe(2);
    expect(droppedNotes(p.dropped)).toEqual(['2 clues too long (over 60 characters)']);
    expect(droppedNotes({ repeated: 0, empty: 0, tooLong: 0, cluesTooLong: 1, beyondLimit: 0 })).toEqual(['1 clue too long (over 60 characters)']);
  });

  it('a bullet or number alone before the tab is a marker, not an empty item; so is a blank column (R4.2-1, D-100)', () => {
    const p = parseRaw('1.\tHorse\n•\tCow\n2)\tGoat\tLikes to climb\n\tOwl');
    expect(p.cards).toEqual([{ t: 'Horse' }, { t: 'Cow' }, { t: 'Goat', h: 'Likes to climb' }, { t: 'Owl' }]);
    expect(p.dropped).toEqual({ repeated: 0, empty: 0, tooLong: 0, cluesTooLong: 0, beyondLimit: 0 });
  });

  it('R4.2-1 (D-100): an indented line keeps its card; a sheet whose data starts in column B keeps its clues', () => {
    const none = { repeated: 0, empty: 0, tooLong: 0, cluesTooLong: 0, beyondLimit: 0 };
    expect(parseRaw('\tcat\n\tdog\n\tbird')).toEqual({ cards: [{ t: 'cat' }, { t: 'dog' }, { t: 'bird' }], dropped: none });
    expect(parseRaw('Animals\n\tcat\n\tdog')).toEqual({ cards: [{ t: 'Animals' }, { t: 'cat' }, { t: 'dog' }], dropped: none });
    expect(parseRaw('\t•\tcat\n\t•\tdog')).toEqual({ cards: [{ t: 'cat' }, { t: 'dog' }], dropped: none });
    expect(parseRaw('\tCat\tA pet\n\t\tDog\tBarks').cards).toEqual([{ t: 'Cat', h: 'A pet' }, { t: 'Dog', h: 'Barks' }]);
    // A line of a card and an empty clue column keeps its card; a line of only tabs and spaces is no item.
    expect(parseRaw('Cat\t\nDog\n\t \t\n')).toEqual({ cards: [{ t: 'Cat' }, { t: 'Dog' }], dropped: none });
    // One row alone is a text of one line, read as before (AC-46): two cards. The label says "two or more rows" (D-102).
    expect(parseRaw('Elephant\tbig grey animal\n').cards).toEqual([{ t: 'Elephant' }, { t: 'big grey animal' }]);
  });

  it('R4.F1-1: in a sheet whose rows have a card in the first column, a blank card cell is empty and its clue is no card', () => {
    const one = { repeated: 0, empty: 1, tooLong: 0, cluesTooLong: 0, beyondLimit: 0 };
    expect(parseRaw('Word\tClue\nCat\tA pet that purrs\n\tBarks at the postman')).toEqual({ cards: [{ t: 'Word', h: 'Clue' }, { t: 'Cat', h: 'A pet that purrs' }], dropped: one });
    expect(parseRaw('Cat\tA pet\n\tA pet that barks\tx')).toEqual({ cards: [{ t: 'Cat', h: 'A pet' }], dropped: one });
    // The nearest case: a paste whose every tab line starts blank or with a marker is indented, and keeps its cards.
    expect(parseRaw('\tcat\n\tdog\n1.\tbird').cards).toEqual([{ t: 'cat' }, { t: 'dog' }, { t: 'bird' }]);
    // Another form: a marker before the card is still skipped in a sheet with cards in the first column; CRLF lines.
    expect(parseRaw('Cat\tA pet\r\n•\tCow\tMoos\r\n \tGhost clue\r\n')).toEqual({ cards: [{ t: 'Cat', h: 'A pet' }, { t: 'Cow', h: 'Moos' }], dropped: one });
  });

  it('R6.1-1: a numbered or bulleted sheet is a sheet: its blank card cell is empty and its clue is no card', () => {
    const one = { repeated: 0, empty: 1, tooLong: 0, cluesTooLong: 0, beyondLimit: 0 };
    expect(parseRaw('1.\tCat\tA pet that purrs\n2.\t\tBarks at the postman\n3.\tCow\tMoos')).toEqual({ cards: [{ t: 'Cat', h: 'A pet that purrs' }, { t: 'Cow', h: 'Moos' }], dropped: one });
    expect(parseRaw('•\tCat\tA pet that purrs\n•\t\tBarks at the postman\n•\tCow\tMoos')).toEqual({ cards: [{ t: 'Cat', h: 'A pet that purrs' }, { t: 'Cow', h: 'Moos' }], dropped: one });
    expect(parseRaw('1)\tCat\tA pet\n2)\t\tBarks')).toEqual({ cards: [{ t: 'Cat', h: 'A pet' }], dropped: one });
    // No card with a clue after its markers: an indented or numbered list, whose blank columns are still skipped.
    expect(parseRaw('\tcat\tA pet\n\tdog\n1.\t\tbird')).toEqual({ cards: [{ t: 'cat', h: 'A pet' }, { t: 'dog' }, { t: 'bird' }], dropped: { ...one, empty: 0 } });
    expect(parseRaw('1.\tbird\n2.\tfish').cards).toEqual([{ t: 'bird' }, { t: 'fish' }]);
    // R6.F1-2 (P3): a numbered line without a clue is no sheet row, so it makes no card column: fish is indented.
    expect(parseRaw('1.\tbird\n•\t\tfish')).toEqual({ cards: [{ t: 'bird' }, { t: 'fish' }], dropped: { ...one, empty: 0 } });
  });

  it('a repeated card with another clue is still a repeat; a text of one line keeps reading tabs as separators', () => {
    expect(parseRaw('Cat\tPurrs\ncat\tMeows').cards).toEqual([{ t: 'Cat', h: 'Purrs' }]);
    expect(parseRaw('red\tgreen').cards).toEqual([{ t: 'red' }, { t: 'green' }]);
    // A clue that ends with a comma does not turn the other lines' commas into separators.
    expect(parseRaw('Cat\tPurrs,\nBread, butter and jam').cards).toEqual([{ t: 'Cat', h: 'Purrs,' }, { t: 'Bread, butter and jam' }]);
  });
});

describe('R4.1-4 the cleaning is linear', () => {
  it('a long run of quotation marks inside an item: four times the length takes about four times the work, not sixteen', () => {
    expect(stripDoubleQuotes('""a"b""')).toBe('a"b');
    expect(stripDoubleQuotes('""""')).toBe('');
    const time = (n: number) => {
      const text = `x${'"'.repeat(n)}y`;
      let best = Infinity;
      for (let k = 0; k < 5; k++) {
        const t0 = performance.now();
        parseRaw(text);
        best = Math.min(best, performance.now() - t0);
      }
      return best;
    };
    time(1000);
    const small = Math.max(time(20_000), 0.05);
    const large = time(80_000);
    // Quadratic work would be about 16 times; linear about 4. The bound leaves room for timer noise.
    expect(large / small).toBeLessThan(10);
  });
});
