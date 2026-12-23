/** AC-46: the list parser. */
import { describe, expect, it } from 'vitest';
import { cardKey, cleanItem, droppedNotes, parseList, PASTE_MAX_CHARS, splitItems } from '../src/core/parse';

describe('AC-46 the list parser', () => {
  it('cleans lines with bullets, numbers, quotation marks and extra spaces, and drops empty and repeated items', () => {
    const text = ['- Cat', '* Dog', '• Horse', '· Cow', '. Sheep', '1. Goat', '2) Pig', '(3) Duck', '"Hen"', '“Fox”', "'Owl'", '‘Bee’', '   Big    Frog  ', '', '-', '3.', '""', 'cat', 'DOG', 'Gôat', 'goat'].join('\n');
    const p = parseList(text);
    expect(p.cards).toEqual(['Cat', 'Dog', 'Horse', 'Cow', 'Sheep', 'Goat', 'Pig', 'Duck', 'Hen', 'Fox', 'Owl', 'Bee', 'Big Frog']);
    expect(p.dropped).toEqual({ repeated: 4, empty: 3, tooLong: 0, beyondLimit: 0 });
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
    expect(splitItems('a\r\nb\rc')).toEqual(['a', 'b', 'c']);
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
    expect(q.dropped).toEqual({ repeated: 1, empty: 2, tooLong: 1, beyondLimit: 1 });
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
