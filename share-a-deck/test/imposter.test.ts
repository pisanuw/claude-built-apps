/** AC-34, AC-35 and AC-37's clue: the imposter game's rules in `src/core/imposter.ts`. The page is in test/m3-page.test.ts. */
import { describe, expect, it } from 'vitest';
import { Dealer, IMPOSTER, checkSetup, imposterClue, maxImposters, parseCount, playerName } from '../src/core/imposter';
import { seeded } from '../src/core/random';

describe('AC-34 players and imposters', () => {
  it('takes 3 to 12 players and 1 to floor((players - 1) / 2) imposters', () => {
    const most: Record<number, number> = { 3: 1, 4: 1, 5: 2, 6: 2, 7: 3, 8: 3, 9: 4, 10: 4, 11: 5, 12: 5 };
    for (let p = 3; p <= 12; p++) {
      expect(maxImposters(p), `${p}`).toBe(most[p]);
      for (let k = 1; k <= most[p]; k++) expect(checkSetup(p, k), `${p}/${k}`).toEqual({ ok: true });
      expect(checkSetup(p, most[p] + 1)).toMatchObject({ ok: false, field: 'imposters' });
      expect(checkSetup(p, 0)).toMatchObject({ ok: false, field: 'imposters' });
    }
  });

  it('refuses anything outside with a message in words', () => {
    for (const p of [0, 1, 2, 13, 100, -3, 3.5, Number.NaN]) expect(checkSetup(p, 1), String(p)).toEqual({ ok: false, field: 'players', message: 'Choose from 3 to 12 players.' });
    expect(checkSetup(4, 2)).toEqual({ ok: false, field: 'imposters', message: 'With 4 players, choose 1 imposter.' });
    expect(checkSetup(12, 6)).toEqual({ ok: false, field: 'imposters', message: 'With 12 players, choose from 1 to 5 imposters.' });
    expect(checkSetup(6, Number.NaN)).toEqual({ ok: false, field: 'imposters', message: 'With 6 players, choose from 1 to 2 imposters.' });
    expect(checkSetup(6, 1.5)).toMatchObject({ ok: false, field: 'imposters' });
  });

  it('reads a typed count as a whole number, and anything else as no number', () => {
    expect(parseCount('4')).toBe(4);
    expect(parseCount(' 12 ')).toBe(12);
    for (const t of ['', ' ', '3.5', 'four', '1e1', '-3', '0x4', '1234']) expect(parseCount(t), t).toBeNaN();
  });

  it('names a player as typed, trimmed and cut to 20 characters, or "Player <n>"', () => {
    expect(playerName('  Ann ', 0)).toBe('Ann');
    expect(playerName('', 2)).toBe('Player 3');
    expect(playerName('   ', 11)).toBe('Player 12');
    expect(playerName('A'.repeat(25), 0)).toBe('A'.repeat(20));
    expect(playerName('🦊'.repeat(25), 0)).toBe('🦊'.repeat(20));
    expect(playerName('<b>x</b>', 0)).toBe('<b>x</b>');
  });
});

describe('AC-35 dealing', () => {
  it('in 10,000 seeded deals for 3, 6 and 12 players, the chosen number are imposters, the rest share a card, and each seat is an imposter as often as chance says (within 5 standard deviations)', () => {
    const N = 10_000;
    const cards = 37;
    for (const players of [3, 6, 12]) {
      for (let k = 1; k <= maxImposters(players); k++) {
        const dealer = new Dealer(cards, seeded(players * 100 + k));
        const counts = new Array<number>(players).fill(0);
        const firsts = new Array<number>(players).fill(0);
        const bad: string[] = [];
        for (let d = 0; d < N; d++) {
          const deal = dealer.deal(players, k);
          const seats = deal.imposters;
          const sorted = seats.every((v, i) => i === 0 || seats[i - 1] < v);
          if (seats.length !== k || !sorted || seats.some((i) => !(Number.isInteger(i) && i >= 0 && i < players))) bad.push(`deal ${d}: ${JSON.stringify(seats)}`);
          if (!(Number.isInteger(deal.card) && deal.card >= 0 && deal.card < cards)) bad.push(`deal ${d}: card ${deal.card}`);
          for (const i of seats) counts[i]++;
          firsts[deal.first]++;
        }
        expect(bad).toEqual([]);
        const p = k / players;
        const sd = Math.sqrt(N * p * (1 - p));
        for (let i = 0; i < players; i++) expect(Math.abs(counts[i] - N * p), `${players} players, ${k} imposters, seat ${i}`).toBeLessThanOrEqual(5 * sd);
        // The player who starts is any seat, as often as any other.
        const q = 1 / players;
        const sdq = Math.sqrt(N * q * (1 - q));
        for (let i = 0; i < players; i++) expect(Math.abs(firsts[i] - N * q)).toBeLessThanOrEqual(5 * sdq);
      }
    }
  });

  it('every player who is not an imposter gets the same word: one card a deal', () => {
    const d = new Dealer(10, seeded(3)).deal(6, 2);
    expect(typeof d.card).toBe('number');
    expect(d.imposters.length).toBe(2);
  });

  it('never deals a card twice until the deck is used up, then says so and shuffles again', () => {
    for (const n of [1, 2, 5, 41]) {
      const dealer = new Dealer(n, seeded(n));
      for (let lap = 0; lap < 4; lap++) {
        const seen = new Set<number>();
        for (let i = 0; i < n; i++) {
          // Used up, it says so (0 left) until the next deal shuffles again.
          expect(dealer.remaining()).toBe(lap > 0 && i === 0 ? 0 : n - i);
          const d = dealer.deal(4, 1);
          expect(d.reshuffled, `${n} cards, lap ${lap}, deal ${i}`).toBe(lap > 0 && i === 0);
          expect(seen.has(d.card)).toBe(false);
          seen.add(d.card);
        }
        expect(seen.size).toBe(n);
        expect(dealer.remaining()).toBe(0);
      }
    }
  });

  it('a new shuffle does not start with the word just played', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const dealer = new Dealer(3, seeded(seed));
      let last = -1;
      for (let i = 0; i < 12; i++) {
        const d = dealer.deal(3, 1);
        if (d.reshuffled) expect(d.card, `seed ${seed}`).not.toBe(last);
        last = d.card;
      }
    }
  });

  it('refuses a deal outside the rules, or from an empty deck', () => {
    expect(() => new Dealer(5, seeded(1)).deal(2, 1)).toThrow(RangeError);
    expect(() => new Dealer(5, seeded(1)).deal(4, 2)).toThrow('With 4 players, choose 1 imposter.');
    expect(() => new Dealer(0, seeded(1)).deal(4, 1)).toThrow('The deck has no cards.');
  });

  it('uses the random source it is given: the same seed deals the same games', () => {
    const a = new Dealer(20, seeded(9));
    const b = new Dealer(20, seeded(9));
    for (let i = 0; i < 30; i++) expect(a.deal(8, 3)).toEqual(b.deal(8, 3));
  });
});

describe('AC-37 what the imposter sees', () => {
  it('nothing, the deck title (the default), or the card’s clue with the title when it has none', () => {
    expect(IMPOSTER.defaultClue).toBe('title');
    expect(imposterClue('none', 'Animals', { t: 'Dog', h: 'Barks' })).toBeNull();
    expect(imposterClue('title', 'Animals', { t: 'Dog', h: 'Barks' })).toEqual({ label: 'The deck', text: 'Animals' });
    expect(imposterClue('hint', 'Animals', { t: 'Dog', h: 'Barks' })).toEqual({ label: 'Clue', text: 'Barks' });
    expect(imposterClue('hint', 'Animals', { t: 'Dog' })).toEqual({ label: 'The deck', text: 'Animals' });
    expect(imposterClue('hint', 'Animals', { t: 'Dog', h: '   ' })).toEqual({ label: 'The deck', text: 'Animals' });
  });

  it('the discussion timer is off or 1 to 15 minutes, 5 by default', () => {
    expect(IMPOSTER.minutes).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(IMPOSTER.defaultMinutes).toBe(5);
    expect(IMPOSTER.autoHideMs).toBe(15_000);
  });
});
