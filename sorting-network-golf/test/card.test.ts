// The card link (AC-29, AC-32): its encoding, and its reading as input from anyone.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_ROUTE, MAX_CARD_LENGTH, cardLink, encodeCard, readCard, type CardRefusal } from '../src/core/card';
import { HOLES, MAX_COMPARATORS } from '../src/core/course';
import { sorts, type Comparator, type Network } from '../src/core/network';
import { parseRoute } from '../src/ui/route';
import { FIXTURES, bubble, pairs, seeded } from './helpers';

afterEach(() => vi.restoreAllMocks());

const bests = (byHole: Record<number, string>) => (hole: number): Network | null => (byHole[hole] ? pairs(byHole[hole]) : null);
const refusal = (data: string): CardRefusal | 'ok' => {
  const r = readCard(data);
  return r.kind === 'ok' ? 'ok' : r.reason;
};

describe('the card link (AC-29)', () => {
  it('bests on hole 1 (12) and hole 3 (12 34 13 24 23) give #/card/v1/2-12~4-1234132423 after the app\'s address', () => {
    const data = encodeCard(bests({ 1: '12', 3: '12 34 13 24 23' }));
    expect(data).toBe('v1/2-12~4-1234132423');
    expect(cardLink('https://sorting-network-golf.hintwise.org/', data as string)).toBe(
      'https://sorting-network-golf.hintwise.org/#/card/v1/2-12~4-1234132423',
    );
    const r = readCard(data as string);
    if (r.kind !== 'ok') throw new Error(r.reason);
    expect(r.card.holes.map((x) => [x.hole.number, x.network])).toEqual([
      [1, pairs('12')],
      [3, pairs('12 34 13 24 23')],
    ]);
    expect(r.card).toMatchObject({ solved: 2, over: 0 });
    // The route hands the data over as it is.
    expect(parseRoute(`${CARD_ROUTE}${data}`)).toEqual({ kind: 'card', data });
  });

  it('no best: no card', () => {
    expect(encodeCard(() => null)).toBeNull();
    expect(encodeCard(() => [])).toBeNull();
  });

  it('reading it back gives the same networks: a round trip over 300 random sorting networks on random holes', () => {
    const random = seeded(29);
    const pick = (k: number) => Math.floor(random() * k);
    for (let run = 0; run < 300; run++) {
      const chosen: Record<number, Comparator[]> = {};
      for (const hole of HOLES) {
        if (random() < 0.5) continue;
        // Any comparators before a sorting network leave it a sorting network.
        const base = random() < 0.5 ? pairs(FIXTURES[hole.wires]) : bubble(hole.wires);
        const extra = pick(MAX_COMPARATORS - base.length + 1);
        const prefix: Comparator[] = [];
        for (let i = 0; i < extra; i++) {
          const a = pick(hole.wires - 1);
          prefix.push([a, a + 1 + pick(hole.wires - a - 1)]);
        }
        chosen[hole.number] = [...prefix, ...base];
        expect(sorts(chosen[hole.number], hole.wires)).toBe(true);
      }
      const data = encodeCard((h) => chosen[h] ?? null);
      if (Object.keys(chosen).length === 0) {
        expect(data).toBeNull();
        continue;
      }
      const r = readCard(data as string);
      if (r.kind !== 'ok') throw new Error(`${data}: ${r.reason}`);
      expect(Object.fromEntries(r.card.holes.map((x) => [x.hole.number, x.network]))).toEqual(chosen);
      // Strokes and over par are counted from the networks.
      for (const x of r.card.holes) expect([x.strokes, x.over]).toEqual([x.network.length, x.network.length - x.hole.par]);
    }
  });

  it('a hole of 40 comparators, the most a hole takes, is read; the longest card of all seven holes is read', () => {
    expect(refusal(`v1/2-${'12'.repeat(MAX_COMPARATORS)}`)).toBe('ok');
    const all = encodeCard((h) => {
      const hole = HOLES[h - 1];
      const base = bubble(hole.wires);
      return [...Array.from({ length: MAX_COMPARATORS - base.length }, () => [0, 1] as Comparator), ...base];
    }) as string;
    expect(refusal(all)).toBe('ok');
    // With every `~` written as `%7E` it is still under the cap.
    const escaped = all.replaceAll('~', '%7E');
    expect(escaped.length).toBeLessThan(MAX_CARD_LENGTH);
    expect(refusal(escaped)).toBe('ok');
  });
});

describe('a link that is not a valid card (AC-32)', () => {
  // The list of AC-32, each with the reason the reader gives (the page says one sentence for all of them).
  const cases: [string, string, CardRefusal][] = [
    ['a network that does not sort', 'v1/4-12', 'unsorted'],
    ['9 wires', 'v1/9-12', 'wires'],
    ['a hole of 1 wire', 'v1/1-', 'wires'],
    ['the pair 01 (wire 0)', 'v1/4-011234132423', 'pair'],
    ['the pair 21', 'v1/2-21', 'pair'],
    ['the pair 11 (a wire joined to itself)', 'v1/2-11', 'pair'],
    ['the pair 15 on 4 wires', 'v1/4-1234132415', 'pair'],
    ['an odd number of digits', 'v1/4-123413242', 'form'],
    ['41 comparators', `v1/2-${'12'.repeat(MAX_COMPARATORS + 1)}`, 'limit'],
    ['a wire count given twice', 'v1/2-12~2-12', 'twice'],
    ['version v2', 'v2/2-12', 'version'],
    ['markup', '<img src=x onerror=alert(1)>', 'version'],
    ['markup, as the browser escapes it in the address', '%3Cimg%20src=x%20onerror=alert(1)%3E', 'version'],
    ['markup after the version', 'v1/<img src=x onerror=alert(1)>', 'form'],
    ['S3-3 (c): nothing after the version', 'v1/', 'empty'],
    ['nothing at all', '', 'version'],
  ];
  for (const [name, data, reason] of cases) {
    it(`${name}: ${JSON.stringify(data.length > 40 ? `${data.slice(0, 40)}...` : data)}`, () => {
      expect(refusal(data)).toBe(reason);
    });
  }

  it('other forms of the same faults', () => {
    const more: [string, CardRefusal][] = [
      ['v1/4-', 'unsorted'], // no comparator on 4 wires
      ['v1/2-', 'unsorted'],
      ['v1/0-12', 'wires'],
      ['v1/10-12', 'form'],
      ['v1/04-1234132423', 'form'],
      ['v1/4', 'form'],
      ['v1/-12', 'form'],
      ['v1/x-12', 'form'],
      ['v1/2-1a', 'form'],
      ['v1/2-12~', 'form'], // a `~` at the end
      ['v1/2-12~~4-1234132423', 'form'],
      ['v1/~2-12', 'form'],
      ['v1/2-12%7E2-12', 'twice'], // the same hole, the `~` escaped
      ['v1/4-1234132423~2-12~4-1234132423', 'twice'],
      ['v1/2-12 ', 'form'],
      ['V1/2-12', 'version'],
      ['v1//2-12', 'form'],
      ['v12-12', 'version'],
      ['v1/2-12%', 'escape'],
      ['v1/2-%E0%A4%A', 'escape'],
      ['v1/4-1234132459', 'pair'], // wires past 4
      ['v1/8-12345678135724681526374823456767', 'unsorted'],
      ['v1/2-12/4-1234132423', 'form'],
    ];
    for (const [data, reason] of more) expect(refusal(data), data).toBe(reason);
  });

  it('accepted forms: holes in any order, the `~` escaped by a messenger', () => {
    expect(refusal('v1/4-1234132423~2-12')).toBe('ok');
    expect(refusal('v1/2-12%7E4-1234132423')).toBe('ok');
    expect(refusal('v1/2-12%7e4-1234132423')).toBe('ok');
    const r = readCard('v1/4-1234132423~2-12');
    expect(r.kind === 'ok' && r.card.holes.map((x) => x.hole.number)).toEqual([1, 3]);
  });

  it('every score comes from the checker: strokes are counted, over par is computed from the course\'s par', () => {
    const r = readCard(`v1/5-${'12 34 13 24 23 15 35 23 45 12'.replaceAll(' ', '')}`);
    if (r.kind !== 'ok') throw new Error(r.reason);
    expect(r.card.holes[0]).toMatchObject({ strokes: 10, over: 1 });
    expect(r.card).toMatchObject({ solved: 1, over: 1 });
  });
});

describe('the cap before any reading (AC-32; the role card: a size cap, then a linear reading, a test at the cap)', () => {
  it('at the cap the data is read; one past the cap it is refused before it is decoded or split', () => {
    const at = `v1/2-${'1'.repeat(MAX_CARD_LENGTH - 5)}`;
    expect(at.length).toBe(MAX_CARD_LENGTH);
    expect(refusal(at)).not.toBe('length');
    expect(refusal(`${at}2`)).toBe('length');
    const decode = vi.spyOn(globalThis, 'decodeURIComponent');
    expect(refusal('v1/'.padEnd(5_000_000, '~'))).toBe('length');
    expect(refusal(`v1/2-12${'%7E'.repeat(2_000_000)}`)).toBe('length');
    expect(decode).not.toHaveBeenCalled();
  });

  it('within the cap, a card of many short holes or of long runs is read in one pass', () => {
    // 340 holes' worth of `~`, each refused at the first part that breaks the form.
    expect(refusal(`v1/2-12${'~2-12'.repeat(200)}`.slice(0, MAX_CARD_LENGTH))).toBe('twice');
    expect(refusal(`v1/${'~'.repeat(MAX_CARD_LENGTH - 3)}`)).toBe('form');
    expect(refusal(`v1/8-${'78'.repeat((MAX_CARD_LENGTH - 5) / 2)}`.slice(0, MAX_CARD_LENGTH))).toBe('limit');
  });
});
