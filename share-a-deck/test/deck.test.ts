/** The draft deck's read side (`src/core/deck.ts`), the round's "Back" (AC-40) and the analytics wrapper (AC-45). */
import { describe, expect, it, vi } from 'vitest';
import { DRAFT_KEY, DRAFT_MAX_CHARS, parseDraft, readDraft } from '../src/core/deck';
import { seeded } from '../src/core/random';
import { answer, currentCard, currentIndex, newRound, timeUp, undo } from '../src/core/round';
import { pageTrack } from '../src/lib/analytics';

describe('the draft deck (read side, a build without Supabase env in milestone 3)', () => {
  const ok = { title: ' Fish ', topic: 'Fins', cards: [{ t: ' Shark ', h: ' Big ' }, { t: 'Cod' }, { t: 'Eel', h: '' }, { t: 'Ray', h: null }] };

  it('reads a deck within the limits of section 4, trimmed', () => {
    expect(parseDraft(JSON.stringify(ok))).toEqual({ title: 'Fish', topic: 'Fins', cards: [{ t: 'Shark', h: 'Big' }, { t: 'Cod' }, { t: 'Eel' }, { t: 'Ray' }], source: 'typed' });
    expect(parseDraft(JSON.stringify({ title: 'T', cards: [{ t: 'a' }] }))).toEqual({ title: 'T', topic: '', cards: [{ t: 'a' }], source: 'typed' });
    // Milestone 4: the editor's draft may have no title and no card yet, and says where it came from.
    expect(parseDraft(JSON.stringify({ title: '   ', cards: [], source: 'pasted' }))).toEqual({ title: '', topic: '', cards: [], source: 'pasted' });
    expect(parseDraft(JSON.stringify({ title: '', cards: [], source: 'generated' }))?.source).toBe('generated');
    expect(parseDraft(JSON.stringify({ title: '', cards: [], source: 'copied' }))?.source).toBe('copied');
    expect(parseDraft(JSON.stringify({ title: '', cards: [], source: 'nonsense' }))?.source).toBe('typed');
    expect(parseDraft(JSON.stringify({ title: 'T'.repeat(60), topic: 'x'.repeat(120), cards: Array.from({ length: 200 }, () => ({ t: '🦊'.repeat(40), h: 'h'.repeat(60) })) }))).not.toBeNull();
  });

  it('reads anything else as no draft', () => {
    const bad: unknown[] = [
      null,
      '',
      'not json',
      '[]',
      '3',
      'null',
      JSON.stringify({ cards: [{ t: 'a' }] }),
      JSON.stringify({ title: 'T'.repeat(61), cards: [{ t: 'a' }] }),
      JSON.stringify({ title: 'T', topic: 'x'.repeat(121), cards: [{ t: 'a' }] }),
      JSON.stringify({ title: 'T', topic: 5, cards: [{ t: 'a' }] }),
      JSON.stringify({ title: 'T', cards: [{ t: '\u202E' }] }),
      JSON.stringify({ title: 'T', cards: [{ t: '   ' }] }),
      JSON.stringify({ title: 'T', cards: {} }),
      JSON.stringify({ title: 'T', cards: Array.from({ length: 201 }, () => ({ t: 'a' })) }),
      JSON.stringify({ title: 'T', cards: [{ t: '' }] }),
      JSON.stringify({ title: 'T', cards: [{ t: 'a'.repeat(41) }] }),
      JSON.stringify({ title: 'T', cards: [{ t: 'a', h: 'h'.repeat(61) }] }),
      JSON.stringify({ title: 'T', cards: [{ t: 'a', h: 7 }] }),
      JSON.stringify({ title: 'T', cards: ['a'] }),
      JSON.stringify({ title: 'T', cards: [null] }),
      JSON.stringify({ title: 'T', cards: [[1]] }),
      JSON.stringify({ title: 7, cards: [{ t: 'a' }] }),
    ];
    for (const b of bad) expect(parseDraft(b as string), String(b)).toBeNull();
  });

  it('does not parse a stored value over the cap: one at the cap is read, one past it is not', () => {
    const pad = (n: number) => {
      const base = JSON.stringify({ title: 'T', cards: [{ t: 'a' }], pad: '' });
      return JSON.stringify({ title: 'T', cards: [{ t: 'a' }], pad: 'x'.repeat(n - base.length) });
    };
    expect(pad(DRAFT_MAX_CHARS).length).toBe(DRAFT_MAX_CHARS);
    expect(parseDraft(pad(DRAFT_MAX_CHARS))).not.toBeNull();
    const parse = vi.spyOn(JSON, 'parse');
    expect(parseDraft(pad(DRAFT_MAX_CHARS + 1))).toBeNull();
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  it('reads the tab’s storage under share-a-deck.draft, and a storage that throws as none', () => {
    const store = new Map([[DRAFT_KEY, JSON.stringify(ok)]]);
    expect(readDraft(() => ({ getItem: (k: string) => store.get(k) ?? null }))?.title).toBe('Fish');
    expect(readDraft(() => null)).toBeNull();
    expect(
      readDraft(() => {
        throw new Error('blocked');
      }),
    ).toBeNull();
    expect(
      readDraft(() => ({
        getItem: () => {
          throw new Error('denied');
        },
      })),
    ).toBeNull();
  });
});

describe('AC-40 "Back" takes the last answer back', () => {
  it('brings the card back on screen and out of its list, in the order the answers came', () => {
    let r = newRound(['a', 'b', 'c', 'd'], seeded(4));
    expect(undo(r)).toBe(r);
    const first = currentCard(r);
    const firstIndex = currentIndex(r);
    r = answer(r, 'correct');
    const second = currentCard(r);
    r = answer(r, 'pass');
    expect(r.log).toEqual(['correct', 'pass']);
    r = undo(r);
    expect(currentCard(r)).toBe(second);
    expect(r.passed).toEqual([]);
    expect(r.correct).toEqual([first]);
    r = undo(r);
    expect(currentCard(r)).toBe(first);
    expect(currentIndex(r)).toBe(firstIndex);
    expect(r.correct).toEqual([]);
    expect(r.log).toEqual([]);
    // Answered again after Back, the card counts once.
    r = answer(r, 'pass');
    expect(r.passed).toEqual([first]);
  });

  it('works with the same text twice in a deck, and does nothing after the end', () => {
    let r = newRound(['x', 'x', 'y'], seeded(1));
    r = answer(r, 'correct');
    r = answer(r, 'pass');
    r = undo(r);
    expect(r.correct.length + r.passed.length).toBe(1);
    expect(r.correct.length).toBe(1);
    const ended = timeUp(r);
    expect(undo(ended)).toBe(ended);
    expect(currentIndex(ended)).toBeNull();
  });
});

describe('AC-45 the app events go through hw-events.js', () => {
  it('sends through window.hintwise.track when it is there, and nothing (no error) otherwise', () => {
    const track = vi.fn();
    pageTrack({ hintwise: { track } } as unknown as Window)('print_opened', { format: 'cards' });
    expect(track).toHaveBeenCalledWith('print_opened', { format: 'cards' });
    expect(() => pageTrack({} as Window)('print_opened', { format: 'list' })).not.toThrow();
    const throwing = {
      hintwise: {
        track: () => {
          throw new Error('x');
        },
      },
    } as unknown as Window;
    expect(() => pageTrack(throwing)('print_opened')).not.toThrow();
  });
});
