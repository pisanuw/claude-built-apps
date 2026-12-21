/** AC-2: the starter decks' data file. */
import { describe, expect, it } from 'vitest';
import data from '../src/data/starters.json';
import trademarks from '../src/data/trademarks.json';
import { checkDeck, plainText } from '../src/core/kidsafe';
import { LIMITS } from '../src/core/limits';
import { starterById, STARTERS } from '../src/core/starters';

/** Case and accents ignored, as AC-2 asks. */
const fold = (s: string) => plainText(s.trim());

describe('AC-2 the starter decks', () => {
  it('has at least 8 decks of 30 to 60 cards, each card 1 to 40 characters after trimming, none repeated', () => {
    expect(data.decks.length).toBeGreaterThanOrEqual(8);
    expect(new Set(data.decks.map((d) => d.id)).size).toBe(data.decks.length);
    for (const d of data.decks) {
      expect(d.cards.length, d.id).toBeGreaterThanOrEqual(30);
      expect(d.cards.length, d.id).toBeLessThanOrEqual(60);
      expect(d.id).toMatch(/^[a-z0-9-]{1,40}$/);
      expect(d.title.length).toBeLessThanOrEqual(LIMITS.deckTitle);
      expect(d.topic.length).toBeLessThanOrEqual(LIMITS.topicNote);
      for (const c of d.cards as { t: string; h?: string }[]) {
        expect(c.t.trim().length, c.t).toBeGreaterThanOrEqual(1);
        expect(c.t.trim().length, c.t).toBeLessThanOrEqual(LIMITS.cardText);
        if (c.h !== undefined) expect(c.h.length).toBeLessThanOrEqual(LIMITS.hintText);
      }
      const folded = d.cards.map((c) => fold(c.t));
      expect(new Set(folded).size, `${d.id} repeats a card`).toBe(folded.length);
    }
  });

  it('every card, title, topic and clue passes the kid-safe check', () => {
    for (const d of STARTERS) expect(checkDeck(d.title, d.topic, d.cards), d.id).toEqual({ ok: true, flags: [] });
  });

  it('no card, title or hint holds a name of the trademark list', () => {
    expect(trademarks.names.length).toBeGreaterThan(3);
    const text = JSON.stringify(data).toLowerCase();
    for (const name of trademarks.names) expect(text.includes(name.toLowerCase()), name).toBe(false);
  });

  it('finds a deck by id', () => {
    expect(starterById('animals')?.title).toBe('Animals');
    expect(starterById('nope')).toBeNull();
    expect(starterById('animals')!.cards.some((c) => c.t === 'Elephant')).toBe(true);
  });
});
